// Normalizações da etapa (a) da importação da base (spec 003, T057; FR-024, FR-025, FR-065; R8): G6, G8, G10,
// G11a, K1, K2 e K8a geram ocorrência `normalizada` com o original e o novo e o valor normalizado; o vizinho que
// não se converte com segurança é rejeitado (G7, G9, G11b, K3). No banco: a ocorrência de campo sensível só nas
// colunas cifradas, a de campo comum em claro, e o preparo com o normalizado (CPF cifrado e em HMAC).
// Banco descartável e dados fictícios.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import { CPF_VALIDO } from './apoio/base18-linhas-validas';
import {
  arquivoDaPlanilha,
  escreverZipSintetico,
  pastaTemporariaZip,
  planilhasBase18,
  type PastaTemporaria,
  type PlanilhaSintetica,
} from './apoio/base18-sintetica';
import { cpfSintetico } from './apoio/dados-sinteticos';
import { dispara, naoDispara, normaliza, semRegra } from './apoio/regras-linha';

type Alteracoes = Readonly<Record<string, (valor: string) => string>>;

const mascarar = (cpf: string): string => `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
const emDataBrasileira = (iso: string): string => iso.split('-').reverse().join('/');
const CPF_COM_ZEROS = cpfSintetico(12345);
const CPF_SEM_ZEROS = CPF_COM_ZEROS.replace(/^0+/, '');
const CPF_CURTO_DV_ERRADO = `${CPF_SEM_ZEROS.slice(0, -1)}${(Number(CPF_SEM_ZEROS.slice(-1)) + 1) % 10}`;

/** A linha de dados `ordem` (1 = primeira depois do cabeçalho) com as colunas alteradas. */
function alterarLinha(planilha: PlanilhaSintetica, ordem: number, alteracoes: Alteracoes): PlanilhaSintetica {
  return {
    ...planilha,
    linhas: function* () {
      let atual = 0;
      for (const linha of planilha.linhas()) {
        atual += 1;
        yield atual !== ordem
          ? linha
          : linha.map((valor, posicao) => alteracoes[planilha.colunas[posicao]]?.(valor) ?? valor);
      }
    },
  };
}

function valorNaLinha(planilha: PlanilhaSintetica, ordem: number, coluna: string): string {
  let atual = 0;
  for (const linha of planilha.linhas()) {
    atual += 1;
    if (atual === ordem) return linha[planilha.colunas.indexOf(coluna)];
  }
  throw new Error(`Linha ${ordem} ausente de ${planilha.arquivo}.`);
}

describe('Normalizações da etapa (a) da importação da base', () => {
  it('G6 dispara: data dd/mm/aaaa válida vira aaaa-mm-dd, em obrigatório, opcional e sensível', () => {
    normaliza('vinculo', 'G6', 'data_admissao', '15/03/2010', '2010-03-15');
    normaliza('pessoa', 'G6', 'rg_data_emissao', '29/02/2000', '2000-02-29');
    normaliza('pessoa', 'G6', 'data_nascimento', '10/05/1980', '1980-05-10');
  });

  it('G6 não dispara: data já em aaaa-mm-dd; a dd/mm/aaaa impossível é rejeitada como G7', () => {
    naoDispara('vinculo', { data_admissao: '2010-03-15' }, 'G6');
    expect(semRegra('vinculo', { data_admissao: '30/02/2010' }, 'G6').rejeitada).toBe(true);
  });

  it('G7 dispara: data impossível ou fora dos dois formatos não é convertida', () => {
    for (const valor of ['30/02/2010', '31/04/2010', '15/13/2010', '00/03/2010', '15/3/2010'])
      dispara('vinculo', { data_admissao: valor }, 'G7', 'data_admissao', 'rejeitada');
  });

  it('G7 não dispara: 29/02 de ano bissexto em dd/mm/aaaa é normalizada', () => {
    semRegra('vinculo', { data_admissao: '29/02/2012' }, 'G7');
  });

  it('G8 dispara: vírgula decimal nos padrões 123,45 e 1.234,56', () => {
    normaliza('lancamento_financeiro', 'G8', 'valor', '3500,25', '3500.25');
    normaliza('vinculo', 'G8', 'valor_salario', '1.234,56', '1234.56');
    normaliza('avaliacao', 'G8', 'nota_final', '77,5', '77.5');
  });

  it('G8 não dispara: decimal com ponto passa sem ocorrência', () => {
    naoDispara('vinculo', { valor_salario: '1234.56' }, 'G8');
  });

  it('G9 dispara: vírgula fora do padrão não é convertida', () => {
    for (const valor of ['1,234.56', '12,345', '1.23,45', '1 234,56'])
      dispara('vinculo', { valor_salario: valor }, 'G9', 'valor_salario', 'rejeitada');
  });

  it('G9 não dispara: vírgula no padrão é normalizada', () => {
    semRegra('vinculo', { valor_salario: '12.345,67' }, 'G9');
  });

  it('G10 dispara: espaço nas pontas de texto, inteiro e data, com o original e o aparado', () => {
    normaliza('pessoa', 'G10', 'naturalidade', '  CIDADE FICTICIA ', 'CIDADE FICTICIA');
    normaliza('pessoa', 'G10', 'nome', ' PESSOA FICTICIA ', 'PESSOA FICTICIA');
    normaliza('vinculo', 'G10', 'cod_unidade', ' 11 ', '11');
    normaliza('vinculo', 'G10', 'data_admissao', '2010-03-15 ', '2010-03-15');
  });

  it('G10 não dispara: espaço só no meio fica como veio', () => {
    const avaliada = naoDispara('pessoa', { naturalidade: 'CIDADE  FICTICIA' }, 'G10');
    expect(avaliada.valores.naturalidade).toBe('CIDADE  FICTICIA');
  });

  it('G11a dispara: codificação quebrada que a releitura estrita limpa', () => {
    normaliza('pessoa', 'G11a', 'naturalidade', 'NÃ\u0083O INFORMADA', 'NÃO INFORMADA');
    normaliza('pessoa', 'G11a', 'escolaridade', 'MÃ\u0089DIO COMPLETO', 'MÉDIO COMPLETO');
  });

  it('G11a não dispara: texto UTF-8 correto com acento', () => {
    naoDispara('pessoa', { naturalidade: 'SÃO PAULO' }, 'G11a');
  });

  it('G11b dispara: mojibake que não volta, controle que sobra e dupla codificação', () => {
    for (const valor of ['CIDADE â€” FICTICIA', 'SÃ\u0083\u0083O PAULO', 'SÃ\u0083Â\u0083O PAULO'])
      expect(dispara('pessoa', { naturalidade: valor }, 'G11b', 'naturalidade', 'rejeitada').valorOriginal).toBe(valor);
  });

  it('G11b não dispara: a codificação recuperável vira G11a', () => {
    semRegra('pessoa', { naturalidade: 'SÃ\u0083O PAULO' }, 'G11b');
  });

  it('K1 dispara: CPF com máscara na pessoa e no vínculo', () => {
    for (const nome of ['pessoa', 'vinculo'] as const) normaliza(nome, 'K1', 'cpf', mascarar(CPF_VALIDO), CPF_VALIDO);
  });

  it('K1 não dispara: CPF só com os 11 dígitos', () => {
    naoDispara('pessoa', { cpf: CPF_VALIDO }, 'K1');
  });

  it('K2 dispara: CPF sem os zeros à esquerda com DV que confere depois de completar', () => {
    for (const nome of ['pessoa', 'vinculo'] as const) normaliza(nome, 'K2', 'cpf', CPF_SEM_ZEROS, CPF_COM_ZEROS);
  });

  it('K2 não dispara: CPF com os zeros à esquerda', () => {
    naoDispara('pessoa', { cpf: CPF_COM_ZEROS }, 'K2');
  });

  it('K3 dispara: DV errado (completo, com máscara ou curto), 11 dígitos iguais ou texto', () => {
    for (const valor of ['12345678900', '123.456.789-00', CPF_CURTO_DV_ERRADO, '11111111111', 'CPF'])
      expect(dispara('pessoa', { cpf: valor }, 'K3', 'cpf', 'rejeitada').valorOriginal).toBe(valor);
  });

  it('K3 não dispara: CPF com DV válido', () => {
    naoDispara('vinculo', { cpf: CPF_VALIDO }, 'K3');
  });

  it('K8a dispara: cod_pessoa do vínculo com zero à esquerda', () => {
    normaliza('vinculo', 'K8a', 'cod_pessoa', '0500001', '500001');
  });

  it('K8a não dispara: cod_pessoa sem zero no vínculo, e zero à esquerda na pessoa vira inteiro sem ocorrência', () => {
    naoDispara('vinculo', { cod_pessoa: '500001' }, 'K8a');
    expect(naoDispara('pessoa', { cod_pessoa: '0500001' }, 'K8a').valores.cod_pessoa).toBe('500001');
    dispara('vinculo', { cod_pessoa: '05OO001' }, 'G9', 'cod_pessoa', 'rejeitada');
  });

  describe('no banco, depois da conferência', () => {
    const amb = prepararAmbienteImportacaoBase({ prefixo: 'impnorm' });
    let pasta: PastaTemporaria;
    let cargaId = '';
    let situacao = '';
    const original = { cpf: cpfSintetico(2), nome: '', logradouro: '', admissao: '' };

    beforeAll(async () => {
      const planilhas = planilhasBase18({ servidores: 5 });
      const pessoa = planilhas.find((item) => item.arquivo === 'pessoa.csv') as PlanilhaSintetica;
      const vinculo = planilhas.find((item) => item.arquivo === 'vinculo.csv') as PlanilhaSintetica;
      original.nome = valorNaLinha(pessoa, 2, 'nome');
      original.logradouro = valorNaLinha(pessoa, 2, 'endereco_logradouro');
      original.admissao = valorNaLinha(vinculo, 3, 'data_admissao');
      const casos: Readonly<Record<string, [number, Alteracoes]>> = {
        'pessoa.csv': [
          2,
          { cpf: mascarar, nome: (valor) => `  ${valor} `, endereco_logradouro: (valor) => ` ${valor}  ` },
        ],
        'vinculo.csv': [3, { data_admissao: emDataBrasileira }],
      };
      const alteradas = planilhas.map((item) =>
        casos[item.arquivo] ? alterarLinha(item, ...casos[item.arquivo]) : item,
      );
      pasta = await pastaTemporariaZip();
      const arquivos = alteradas.map((item) => arquivoDaPlanilha(item));
      const zip = await escreverZipSintetico(pasta.caminho('normalizacao.zip'), arquivos, { metodo: 8 });
      const resposta = await amb.enviarPacote(zip, { dataCorte: '2025-12-31' });
      expect(resposta.status, resposta.corpo).toBe(202);
      cargaId = String(resposta.json?.id);
      situacao = (await amb.esperarSituacao(cargaId, ['conferida', 'recusada', 'descartada'], 300_000)).situacao;
    }, 300_000);

    afterAll(async () => {
      await pasta?.remover();
    });

    const decifrar = (valor: Buffer, tabela: string, campo: string): string =>
      amb
        .servico()
        .protetor.decifrar(valor, { schema: 'importacao', tabela, registroId: cargaId, campo })
        .toString('utf8');

    it('a carga é conferida e as únicas ocorrências são as quatro normalizações injetadas', async () => {
      expect(situacao).toBe('conferida');
      const { rows } = await amb.servico().banco.query(
        `SELECT tabela, posicao, tipo, arquivo, regra, campo FROM importacao.carga_ocorrencia
          WHERE carga_id = $1 ORDER BY tabela, posicao, campo`,
        [cargaId],
      );
      const pessoa = { tabela: 'pessoa', posicao: 3, tipo: 'normalizada', arquivo: 'pessoa.csv' };
      expect(rows).toEqual([
        { ...pessoa, regra: 'K1', campo: 'cpf' },
        { ...pessoa, regra: 'G10', campo: 'endereco_logradouro' },
        { ...pessoa, regra: 'G10', campo: 'nome' },
        {
          tabela: 'vinculo',
          posicao: 4,
          tipo: 'normalizada',
          arquivo: 'vinculo.csv',
          regra: 'G6',
          campo: 'data_admissao',
        },
      ]);
    });

    it('campo sensível: o original e o normalizado só nas colunas cifradas, e as em claro vazias', async () => {
      const { rows } = await amb.servico().banco.query(
        `SELECT campo, valor_original, valor_novo, valor_original_cifrado, valor_novo_cifrado
           FROM importacao.carga_ocorrencia WHERE carga_id = $1 AND tabela = 'pessoa' ORDER BY campo`,
        [cargaId],
      );
      const esperado: Record<string, [string, string]> = {
        cpf: [mascarar(original.cpf), original.cpf],
        endereco_logradouro: [` ${original.logradouro}  `, original.logradouro],
        nome: [`  ${original.nome} `, original.nome],
      };
      expect(rows.map((linha) => linha.campo)).toEqual(Object.keys(esperado));
      for (const linha of rows) {
        expect(linha, linha.campo).toMatchObject({ valor_original: null, valor_novo: null });
        const decifrados = [
          decifrar(linha.valor_original_cifrado, 'carga_ocorrencia', 'valor_original'),
          decifrar(linha.valor_novo_cifrado, 'carga_ocorrencia', 'valor_novo'),
        ];
        expect(decifrados, linha.campo).toEqual(esperado[linha.campo]);
      }
    });

    it('campo comum: o original e o normalizado em claro, sem colunas cifradas', async () => {
      const { rows } = await amb.servico().banco.query(
        `SELECT valor_original, valor_novo, valor_original_cifrado, valor_novo_cifrado
           FROM importacao.carga_ocorrencia WHERE carga_id = $1 AND tabela = 'vinculo'`,
        [cargaId],
      );
      expect(rows).toEqual([
        {
          valor_original: emDataBrasileira(original.admissao),
          valor_novo: original.admissao,
          valor_original_cifrado: null,
          valor_novo_cifrado: null,
        },
      ]);
    });

    it('o preparo guarda o normalizado: CPF cifrado e em HMAC, texto aparado e data como date', async () => {
      const banco = amb.servico().banco;
      const pessoa = await banco.query(
        `SELECT estado, nome, cpf_cifrado, cpf_hash, endereco_logradouro_cifrado FROM preparo.pessoa WHERE linha = 3`,
      );
      expect(pessoa.rows).toHaveLength(1);
      const linha = pessoa.rows[0];
      expect(linha).toMatchObject({ estado: 'formato_ok', nome: original.nome });
      expect(linha.cpf_hash).toEqual(amb.servico().protetor.hashCpf(original.cpf));
      expect(decifrar(linha.cpf_cifrado, 'preparo_pessoa', 'cpf_cifrado')).toBe(original.cpf);
      const logradouro = decifrar(linha.endereco_logradouro_cifrado, 'preparo_pessoa', 'endereco_logradouro_cifrado');
      expect(logradouro).toBe(original.logradouro);
      const vinculo = await banco.query(
        `SELECT estado, data_admissao, to_char(data_admissao, 'YYYY-MM-DD') AS admissao FROM preparo.vinculo WHERE linha = 4`,
      );
      expect(vinculo.rows[0]).toMatchObject({ estado: 'formato_ok', admissao: original.admissao });
      expect(vinculo.rows[0].data_admissao).toBeInstanceOf(Date);
    });
  });
});
