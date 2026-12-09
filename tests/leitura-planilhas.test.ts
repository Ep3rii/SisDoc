// Leitura das planilhas da carga, sem banco (spec 001): a posição da ocorrência é a linha real da
// planilha (contando o cabeçalho e as linhas em branco), e o motivo da recusa é uma frase em português,
// com o rótulo legível da coluna e nunca com o valor recebido (LGPD).
import { createRequire } from 'node:module';
import {
  COLUNAS_CARGA,
  descreverProblemas,
  linhaCargaSchemas,
  mapaErrosValidacao,
  ROTULOS_COLUNAS_CARGA,
  rotuloColunaCarga,
  TABELAS_CARGA,
  type TabelaCarga,
} from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { escreverXlsx } from '../apps/api/dist/importacao/planilhas.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { gerarPacoteSintetico } from './apoio/modelo-sintetico';
import { csvDaTabela, zipDe } from './apoio/pacote-arquivos';

// O build da API é CommonJS; um único loader mantém a identidade das classes de erro.
const carregar = createRequire(import.meta.url);
const { lerPacote, validarRegistro } = carregar(
  '../apps/api/dist/importacao/pacote.js',
) as typeof import('../apps/api/dist/importacao/pacote.js');

/** Restos das mensagens padrão do Zod (inglês ou técnicas) que não podem chegar ao relatório. */
const TECNICO = /invalid|expected|received|too (big|small)|unrecognized|pattern|\bnull\b|\bundefined\b|\bNaN\b|>=|<=/i;

const pacoteBase = () => gerarPacoteSintetico({ pessoas: 3, historicosPorVinculo: 1 });

function linhasCsv(tabela: TabelaCarga, registros: readonly Record<string, unknown>[]): string[] {
  return csvDaTabela(tabela, registros).toString('utf8').replace(/\n$/, '').split('\n');
}

function motivoDe(tabela: TabelaCarga, bruto: Record<string, unknown>): string {
  const validado = validarRegistro(tabela, 1, bruto);
  if (!('ocorrencia' in validado)) throw new Error('A linha deveria ter sido recusada.');
  return validado.ocorrencia.motivo;
}

/** XLSX mínimo com o XML da planilha informado (linhas com ou sem `r`, linhas ausentes). */
function xlsxComFolha(sheetData: string): Buffer {
  const texto = (valor: string) => Buffer.from(valor, 'utf8');
  return zipDe({
    '[Content_Types].xml': texto(
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    ),
    'xl/workbook.xml': texto(
      '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="pessoa" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': texto(
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/worksheets/sheet1.xml': texto(
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetData}</sheetData></worksheet>`,
    ),
  });
}

const celulas = (valores: readonly string[]) =>
  valores.map((valor) => `<c t="inlineStr"><is><t>${valor}</t></is></c>`).join('');

describe('posição da ocorrência = linha real da planilha', () => {
  it('CSV sem linhas em branco: a primeira linha de dados é a 2', () => {
    const { pessoa } = pacoteBase();
    const invalida = { ...pessoa[1], data_nascimento: null };
    const lido = lerPacote(csvDaTabela('pessoa', [pessoa[0], invalida]), 'pessoa');
    expect(lido.pacote.pessoa.map((r) => r.posicao)).toEqual([2]);
    expect(lido.ocorrencias.map((o) => o.posicao)).toEqual([3]);
  });

  it('CSV com linhas em branco intermediárias conta as linhas em branco', () => {
    const { pessoa } = pacoteBase();
    const [cabecalho, valida, invalida, outra] = linhasCsv('pessoa', [
      pessoa[0],
      { ...pessoa[1], data_nascimento: null },
      pessoa[2],
    ]);
    // 1 cabeçalho, 2 válida, 3 e 4 em branco, 5 só separadores (vazia), 6 inválida, 7 em branco (CRLF), 8 válida.
    const csv = [cabecalho, valida, '', '', ';;;', invalida, '\r', outra].join('\n');
    const lido = lerPacote(Buffer.from(`${csv}\n\n`, 'utf8'), 'pessoa');
    expect(lido.ocorrencias).toHaveLength(1);
    expect(lido.ocorrencias[0]).toMatchObject({ tabela: 'pessoa', posicao: 6, tipo: 'rejeitada' });
    expect(lido.pacote.pessoa.map((r) => r.posicao)).toEqual([2, 8]);
  });

  it('CSV com linhas em branco antes do cabeçalho e com quebra de linha dentro de campo entre aspas', () => {
    const { pessoa } = pacoteBase();
    const comQuebra = { ...pessoa[0], end_logradouro: 'RUA FICTICIA\nBLOCO B' };
    const [cabecalho, primeira, segunda, terceira] = linhasCsv('pessoa', [
      comQuebra,
      { ...pessoa[1], end_uf: 'xx' },
      pessoa[2],
    ])
      .join('\n')
      .split(/\n(?=\d{11};)/);
    // O registro com a quebra dentro das aspas é UMA linha da planilha (como o Excel o mostra); a
    // quebra é caractere de controle e recusa a linha, como sempre.
    const csv = ['', '', cabecalho, primeira, segunda, terceira].join('\r\n');
    const lido = lerPacote(Buffer.from(csv, 'utf8'), 'pessoa');
    expect(lido.ocorrencias.map((o) => [o.posicao, o.motivo])).toEqual([
      [4, 'Logradouro: remova caracteres de controle.'],
      [5, 'UF do endereço: informe a UF com duas letras maiúsculas.'],
    ]);
    expect(lido.pacote.pessoa.map((r) => r.posicao)).toEqual([6]);
  });

  it('XLSX com linha em branco intermediária (gravada como células vazias)', () => {
    const { pessoa } = pacoteBase();
    const colunas = COLUNAS_CARGA.pessoa;
    const linha = (registro: Record<string, unknown>) =>
      colunas.map((coluna) => (registro[coluna] === null ? '' : String(registro[coluna])));
    const xlsx = escreverXlsx([
      [...colunas],
      linha(pessoa[0]),
      colunas.map(() => ''),
      colunas.map(() => ' '),
      linha({ ...pessoa[1], nome: null }),
      linha(pessoa[2]),
    ]);
    const lido = lerPacote(xlsx, 'pessoa');
    expect(lido.ocorrencias.map((o) => o.posicao)).toEqual([5]);
    expect(lido.pacote.pessoa.map((r) => r.posicao)).toEqual([2, 6]);
  });

  it('XLSX com linhas ausentes no XML usa o número da linha (atributo r), e segue a contagem sem ele', () => {
    const cpfs = [cpfSintetico(41), cpfSintetico(42), cpfSintetico(43), cpfSintetico(44)];
    const xlsx = xlsxComFolha(
      [
        `<row r="2">${celulas(['cpf', 'nome', 'data_nascimento'])}</row>`,
        `<row r="3">${celulas([cpfs[0], 'PESSOA FICTICIA A', '1980-01-01'])}</row>`,
        `<row r="7">${celulas([cpfs[1], 'PESSOA FICTICIA B', '1980-13-01'])}</row>`,
        `<row r="8"/>`,
        `<row r="10" spans="1:3"><c r="A10" t="inlineStr"><is><t>${cpfs[2]}</t></is></c><c r="C10" t="inlineStr"><is><t>1980-01-01</t></is></c></row>`,
        `<row>${celulas([cpfs[3], 'PESSOA FICTICIA D', '1980-01-01'])}</row>`,
      ].join(''),
    );
    const lido = lerPacote(xlsx, 'pessoa');
    expect(lido.ocorrencias.map((o) => o.posicao)).toEqual([7, 10]);
    expect(lido.pacote.pessoa.map((r) => r.posicao)).toEqual([3, 11]);
  });

  it('XLSX com linhas em branco seguidas, em mais de uma tabela', () => {
    const { pessoa, matricula } = pacoteBase();
    const tabela = (nome: TabelaCarga, registros: readonly Record<string, unknown>[]) => [
      [...COLUNAS_CARGA[nome]],
      ...registros.map((r) => COLUNAS_CARGA[nome].map((c) => (r[c] === null ? '' : String(r[c])))),
    ];
    const aba = (nome: TabelaCarga, linhas: string[][]) => escreverXlsx(linhas, nome);
    const linhasPessoa = tabela('pessoa', [pessoa[0], pessoa[1]]);
    linhasPessoa.splice(
      2,
      0,
      linhasPessoa[0].map(() => ''),
    );
    linhasPessoa[3][COLUNAS_CARGA.pessoa.indexOf('sexo')] = 'X';
    expect(lerPacote(aba('pessoa', linhasPessoa), 'pessoa').ocorrencias.map((o) => o.posicao)).toEqual([4]);
    const linhasMatricula = tabela('matricula', [matricula[0]]);
    linhasMatricula.splice(
      1,
      0,
      linhasMatricula[0].map(() => ''),
      linhasMatricula[0].map(() => ''),
    );
    expect(lerPacote(aba('matricula', linhasMatricula), 'matricula').pacote.matricula[0].posicao).toBe(4);
  });
});

describe('dicionário de rótulos das colunas da carga', () => {
  it('toda coluna de toda tabela tem rótulo legível, diferente do nome técnico', () => {
    for (const tabela of TABELAS_CARGA) {
      expect(Object.keys(ROTULOS_COLUNAS_CARGA[tabela]).sort()).toEqual([...COLUNAS_CARGA[tabela]].sort());
      for (const coluna of COLUNAS_CARGA[tabela]) {
        const rotulo = rotuloColunaCarga(tabela, coluna);
        expect(rotulo).not.toBe(coluna);
        expect(rotulo).not.toMatch(/_/);
        expect(rotulo).toMatch(/^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/);
      }
    }
    expect(rotuloColunaCarga('vinculo', 'data_admissao')).toBe('Data de admissão');
    expect(rotuloColunaCarga('pessoa', 'coluna_inexistente')).toBe('coluna_inexistente');
  });
});

describe('motivo da recusa em português, com rótulo e sem o valor recebido', () => {
  const base = pacoteBase();
  const pessoa = base.pessoa[0] as Record<string, unknown>;
  const vinculo = base.vinculo[0] as Record<string, unknown>;
  const funcional = base.historico_funcional[0] as Record<string, unknown>;
  const financeiro = base.historico_financeiro[0] as Record<string, unknown>;
  const dependente = {
    cpf_titular: base.pessoa[0].cpf,
    seq: 1,
    nome: 'DEPENDENTE FICTICIO',
    cpf_dependente: null,
    parentesco: 'FILHO',
    data_nascimento: '2010-05-05',
  };

  const casos: Array<{
    nome: string;
    tabela: TabelaCarga;
    bruto: Record<string, unknown>;
    esperado: string;
    valores: unknown[];
  }> = [
    {
      nome: 'obrigatório ausente (vazio)',
      tabela: 'vinculo',
      bruto: { ...vinculo, data_admissao: null },
      esperado: 'Data de admissão: campo obrigatório não preenchido.',
      valores: [],
    },
    {
      nome: 'obrigatório ausente (campo faltando no pull)',
      tabela: 'vinculo',
      bruto: Object.fromEntries(Object.entries(vinculo).filter(([c]) => c !== 'cargo_codigo')),
      esperado: 'Código do cargo: campo obrigatório não preenchido.',
      valores: [],
    },
    {
      nome: 'obrigatório só com espaços',
      tabela: 'pessoa',
      bruto: { ...pessoa, nome: '    ' },
      esperado: 'Nome: campo obrigatório não preenchido.',
      valores: [],
    },
    {
      nome: 'tipo errado: texto em coluna numérica',
      tabela: 'vinculo',
      bruto: { ...vinculo, numero_vinculo: 'PRIMEIRO' },
      esperado: 'Número do vínculo: informe um número, só com algarismos.',
      valores: ['PRIMEIRO'],
    },
    {
      nome: 'tipo errado: número com casas decimais em coluna de inteiro',
      tabela: 'vinculo',
      bruto: { ...vinculo, jornada_semanal: 20.5 },
      esperado: 'Jornada semanal (horas): informe um número inteiro, sem casas decimais.',
      valores: ['20.5', '20,5'],
    },
    {
      nome: 'tipo errado: número em coluna de texto',
      tabela: 'pessoa',
      bruto: { ...pessoa, nome: 98765 },
      esperado: 'Nome: informe um texto.',
      valores: ['98765'],
    },
    {
      nome: 'tipo errado: lista em coluna de texto',
      tabela: 'pessoa',
      bruto: { ...pessoa, estado_civil: ['CASADO'] },
      esperado: 'Estado civil: informe um texto.',
      valores: ['CASADO'],
    },
    {
      nome: 'enum',
      tabela: 'historico_funcional',
      bruto: { ...funcional, situacao: 'ADIADA' },
      esperado: 'Situação das férias: valor não aceito (use um destes: GOZADAS, PARCIAL, PROGRAMADA).',
      valores: ['ADIADA'],
    },
    {
      nome: 'enum de uma letra',
      tabela: 'pessoa',
      bruto: { ...pessoa, sexo: 'X' },
      esperado: 'Sexo: valor não aceito (use um destes: F, M).',
      valores: [],
    },
    {
      nome: 'data em formato errado',
      tabela: 'pessoa',
      bruto: { ...pessoa, data_nascimento: '05/03/1971' },
      esperado: 'Data de nascimento: informe a data no formato AAAA-MM-DD.',
      valores: ['05/03/1971'],
    },
    {
      nome: 'data inexistente',
      tabela: 'vinculo',
      bruto: { ...vinculo, data_posse: '1999-02-30' },
      esperado: 'Data de posse: informe uma data válida.',
      valores: ['1999-02-30'],
    },
    {
      nome: 'tamanho máximo',
      tabela: 'pessoa',
      bruto: { ...pessoa, nome_mae: 'MAE FICTICIA '.repeat(10) },
      esperado: 'Nome da mãe: tamanho máximo de 120 caracteres.',
      valores: ['MAE FICTICIA'],
    },
    {
      nome: 'formato (regex com mensagem própria)',
      tabela: 'pessoa',
      bruto: { ...pessoa, end_cep: '65000-000' },
      esperado: 'CEP: informe o CEP com 8 dígitos.',
      valores: ['65000-000', '65000000'],
    },
    {
      nome: 'caractere de controle',
      tabela: 'vinculo',
      bruto: { ...vinculo, orgao: 'ORGAO\u0007FICTICIO' },
      esperado: 'Órgão: remova caracteres de controle.',
      valores: ['ORGAO', 'FICTICIO'],
    },
    {
      nome: 'CPF com pontuação',
      tabela: 'dependente',
      bruto: { ...dependente, cpf_dependente: '529.982.247-25' },
      esperado: 'CPF do dependente: informe o CPF com 11 dígitos, sem pontuação.',
      valores: ['529.982.247-25', '52998224725'],
    },
    {
      nome: 'CPF com dígito verificador errado',
      tabela: 'matricula',
      bruto: { matricula: 'M0001', cpf: '52998224724', matricula_2: null },
      esperado: 'CPF: informe um CPF com dígitos verificadores válidos.',
      valores: ['52998224724'],
    },
    {
      nome: 'hora',
      tabela: 'vinculo',
      bruto: { ...vinculo, horario_fim: '25:00' },
      esperado: 'Horário de término: informe a hora no formato HH:MM.',
      valores: ['25:00'],
    },
    {
      nome: 'valor monetário',
      tabela: 'historico_financeiro',
      bruto: { ...financeiro, valor: '1.234,56' },
      esperado: 'Valor: use ponto decimal e duas casas (ex.: 1234.50).',
      valores: ['1.234,56'],
    },
    {
      nome: 'número acima do máximo',
      tabela: 'vinculo',
      bruto: { ...vinculo, jornada_semanal: 169 },
      esperado: 'Jornada semanal (horas): deve ser no máximo 168.',
      valores: ['169'],
    },
    {
      nome: 'número abaixo do mínimo',
      tabela: 'vinculo',
      bruto: { ...vinculo, numero_vinculo: 0 },
      esperado: 'Número do vínculo: deve ser no mínimo 1.',
      valores: [],
    },
    {
      nome: 'número negativo',
      tabela: 'historico_funcional',
      bruto: { ...funcional, dias: -3 },
      esperado: 'Dias: deve ser no mínimo 0.',
      valores: ['-3'],
    },
    {
      nome: 'número muito grande',
      tabela: 'historico_funcional',
      bruto: { ...funcional, id: 2 ** 60 },
      esperado: 'Código do registro: deve ser no máximo 9.007.199.254.740.991.',
      valores: [String(2 ** 60)],
    },
    {
      nome: 'regra entre colunas (mensagem própria)',
      tabela: 'vinculo',
      bruto: { ...vinculo, data_admissao: '2000-01-10', data_desligamento: '2000-01-09' },
      esperado: 'Data de desligamento: o desligamento não pode ser anterior à admissão.',
      valores: ['2000-01-09', '2000-01-10'],
    },
    {
      nome: 'regra entre colunas com CPF',
      tabela: 'dependente',
      bruto: { ...dependente, cpf_dependente: base.pessoa[0].cpf },
      esperado: 'CPF do dependente: o CPF do dependente não pode ser o CPF do titular.',
      valores: [base.pessoa[0].cpf],
    },
    {
      nome: 'regra de tipo do histórico (mensagem própria)',
      tabela: 'historico_funcional',
      bruto: {
        ...funcional,
        tipo: 'FALTA',
        situacao: 'GOZADAS',
        aquisitivo_inicio: null,
        aquisitivo_fim: null,
        terco_constitucional: null,
      },
      esperado: 'Tipo de registro: período aquisitivo, situação e terço só valem para FERIAS.',
      valores: [],
    },
    {
      nome: 'campo não reconhecido (pull)',
      tabela: 'pessoa',
      bruto: { ...pessoa, apelido: 'APELIDO FICTICIO' },
      esperado: 'Campo não reconhecido: apelido.',
      valores: ['APELIDO FICTICIO'],
    },
  ];

  for (const caso of casos) {
    it(caso.nome, () => {
      const motivo = motivoDe(caso.tabela, caso.bruto);
      expect(motivo).toBe(caso.esperado);
      expect(motivo).not.toMatch(TECNICO);
      for (const valor of caso.valores) expect(motivo).not.toContain(String(valor));
    });
  }

  it('vários problemas na linha: um por coluna, na ordem das colunas, sem valores', () => {
    const motivo = motivoDe('pessoa', { ...pessoa, cpf: '11111111111', nome: null, end_uf: 'maranhão', sexo: 'Z' });
    expect(motivo).toBe(
      'CPF: informe um CPF com dígitos verificadores válidos. Nome: campo obrigatório não preenchido. ' +
        'Sexo: valor não aceito (use um destes: F, M). UF do endereço: informe a UF com duas letras maiúsculas.',
    );
    expect(motivo).not.toContain('11111111111');
    expect(motivo).not.toContain('maranhão');
  });

  it('linha com muitos problemas cabe em 500 caracteres e diz quantos ficaram de fora', () => {
    const vazia = Object.fromEntries(COLUNAS_CARGA.vinculo.map((coluna) => [coluna, 'X'.repeat(200)]));
    const motivo = motivoDe('vinculo', vazia);
    expect(motivo.length).toBeLessThanOrEqual(500);
    expect(motivo).toMatch(/\(e mais \d+ problemas? nesta linha\)\.$/);
    expect(motivo).not.toContain('XXXX');
  });

  it('o leitor de arquivo usa o mesmo motivo, com a linha real', () => {
    const { vinculo: vinculos } = pacoteBase();
    const [cabecalho, primeira] = linhasCsv('vinculo', [{ ...vinculos[0], data_admissao: null }]);
    const lido = lerPacote(Buffer.from([cabecalho, '', primeira].join('\n'), 'utf8'), 'vinculo');
    expect(lido.ocorrencias).toEqual([
      {
        tabela: 'vinculo',
        posicao: 3,
        tipo: 'rejeitada',
        motivo: 'Data de admissão: campo obrigatório não preenchido.',
      },
    ]);
  });
});

describe('mapa de mensagens do Zod reaproveitável (ficha e futuras planilhas)', () => {
  const motivo = (schema: z.ZodType, valor: unknown) => {
    const resultado = schema.safeParse(valor, { error: mapaErrosValidacao });
    if (resultado.success) throw new Error('Deveria falhar.');
    return descreverProblemas(resultado.error.issues, (campo) => ({ campo: 'Campo de teste' })[campo] ?? campo);
  };
  const objeto = (schema: z.ZodType) => z.strictObject({ campo: schema });

  it('cobre cada tipo de problema do Zod com frase em português, sem o valor', () => {
    const casos: Array<[z.ZodType, unknown, string]> = [
      [objeto(z.string()), { campo: undefined }, 'Campo de teste: campo obrigatório não preenchido.'],
      [objeto(z.string()), { campo: 7 }, 'Campo de teste: informe um texto.'],
      [objeto(z.number()), { campo: 'sete' }, 'Campo de teste: informe um número, só com algarismos.'],
      [
        objeto(z.number()),
        { campo: Number.POSITIVE_INFINITY },
        'Campo de teste: informe um número, só com algarismos.',
      ],
      [objeto(z.number().int()), { campo: 7.25 }, 'Campo de teste: informe um número inteiro, sem casas decimais.'],
      [objeto(z.boolean()), { campo: 'sim' }, 'Campo de teste: informe verdadeiro ou falso.'],
      [objeto(z.enum(['A', 'B'])), { campo: 'C' }, 'Campo de teste: valor não aceito (use um destes: A, B).'],
      [objeto(z.literal('A')), { campo: 'C' }, 'Campo de teste: valor não aceito (use um destes: A).'],
      [objeto(z.string().regex(/^\d+$/)), { campo: 'abc' }, 'Campo de teste: formato não aceito.'],
      [objeto(z.email()), { campo: 'nao-e-email' }, 'Campo de teste: informe um e-mail válido.'],
      [objeto(z.uuid()), { campo: 'abc' }, 'Campo de teste: formato não aceito.'],
      [objeto(z.iso.date()), { campo: '01/02/2020' }, 'Campo de teste: informe a data no formato AAAA-MM-DD.'],
      [objeto(z.string().max(3)), { campo: 'abcdef' }, 'Campo de teste: tamanho máximo de 3 caracteres.'],
      [objeto(z.string().min(4)), { campo: 'abc' }, 'Campo de teste: tamanho mínimo de 4 caracteres.'],
      [objeto(z.string().length(2)), { campo: 'abc' }, 'Campo de teste: deve ter exatamente 2 caracteres.'],
      [objeto(z.number().max(10)), { campo: 12000 }, 'Campo de teste: deve ser no máximo 10.'],
      [objeto(z.number().lt(10)), { campo: 12 }, 'Campo de teste: deve ser menor que 10.'],
      [objeto(z.number().gt(10)), { campo: 9 }, 'Campo de teste: deve ser maior que 10.'],
      [objeto(z.number().multipleOf(5)), { campo: 12 }, 'Campo de teste: deve ser múltiplo de 5.'],
      [objeto(z.array(z.string()).max(1)), { campo: ['a', 'b'] }, 'Campo de teste: no máximo 1 item.'],
      [objeto(z.array(z.string()).min(2)), { campo: ['a'] }, 'Campo de teste: no mínimo 2 itens.'],
      [objeto(z.union([z.string(), z.number()])), { campo: true }, 'Campo de teste: valor não aceito.'],
      [objeto(z.string().refine(() => false)), { campo: 'abc' }, 'Campo de teste: valor não aceito.'],
      [
        objeto(z.string().refine(() => false, 'Mensagem própria do contrato.')),
        { campo: 'abc' },
        'Campo de teste: mensagem própria do contrato.',
      ],
      [objeto(z.string()), { campo: 'a', outro: 1, mais: 2 }, 'Campos não reconhecidos: outro, mais.'],
      [z.string(), 12345, 'Informe um texto.'],
    ];
    for (const [schema, valor, esperado] of casos) {
      const texto = motivo(schema, valor);
      expect(texto, JSON.stringify(valor)).toBe(esperado);
      expect(texto).not.toMatch(TECNICO);
    }
  });

  it('nenhuma mensagem gerada contém o valor recebido, em nenhuma tabela', () => {
    const marcador = 'VALORSECRETO';
    for (const tabela of TABELAS_CARGA) {
      const forma = linhaCargaSchemas[tabela].shape as Record<string, z.ZodType>;
      for (const coluna of Object.keys(forma)) {
        for (const valor of [
          marcador.repeat(30),
          `${marcador}\u0001`,
          { [marcador]: 1 },
          [marcador],
          4242424242424242,
        ]) {
          const resultado = forma[coluna].safeParse(valor, { error: mapaErrosValidacao });
          if (resultado.success) continue;
          const texto = descreverProblemas(resultado.error.issues, () => rotuloColunaCarga(tabela, coluna));
          expect(texto).not.toContain(marcador);
          expect(texto).not.toContain('4242424242');
          expect(texto).not.toMatch(TECNICO);
        }
      }
    }
  });
});

describe('contagem e limite do motivo', () => {
  const rotulo = (campo: string) => `Campo ${campo}`;
  const problema = (campo: string, message: string) =>
    ({ code: 'custom', path: [campo], message, input: undefined }) as z.core.$ZodIssue;

  it('respeita o limite pedido sem cortar o aviso de problemas omitidos', () => {
    const problemas = Array.from({ length: 30 }, (_, indice) =>
      problema(`c${indice}`, 'campo obrigatório não preenchido'),
    );
    const prefixo = 'Item 12345 do pull: ';
    const texto = `${prefixo}${descreverProblemas(problemas, rotulo, 500 - prefixo.length)}`;
    expect(texto.length).toBeLessThanOrEqual(500);
    expect(texto).toMatch(/\(e mais \d+ problemas nesta linha\)\.$/);
  });
});
