// Motivo da recusa de uma linha da carga: frase em português, com o rótulo legível da coluna e sem o
// valor recebido (LGPD).
import { COLUNAS_CARGA, type TabelaCarga } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { lerPacote, linhasCsv, motivoDe, pacoteBase, TECNICO } from './apoio/leitura-carga.js';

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
