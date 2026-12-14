// Regras de integridade entre tabelas da importação da base de 18 tabelas, etapa (c) (spec 003, fatia 3,
// T059): K8, K9, N15, K10 a K16, K18, K22 e K23, um caso que dispara e um vizinho limpo que não dispara, numa
// conferência só. Órfãos rejeitados; K11, K16 e K22 só avisam, sem cascata, e o valor recebido fica no preparo;
// `ferias.movi_id` e `ato_funcional.id_ato` iguais não colidem na chave. Banco descartável e dados fictícios.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import {
  conferirPlanilhas,
  injetar,
  linhaDoPreparo,
  linhasDoPreparo,
  matriculaDe,
  nomeArquivo,
  ocorrenciaNaLinha,
  ocorrenciasDaRegra,
  posicoes,
  type Injecao,
  type LinhaPreparo,
} from './apoio/base18-injecao';
import { pastaTemporariaZip, planilhasBase18, type PastaTemporaria } from './apoio/base18-sintetica';
import { servidorSintetico } from './apoio/base18-valores';
import { cpfSintetico } from './apoio/dados-sinteticos';

const servidor = servidorSintetico;
const m = matriculaDe;
const DOCUMENTO_INEXISTENTE = '799999';

/** Um caso por servidor; as referências quebradas apontam valores fictícios que não existem no pacote. */
const INJECOES: readonly Injecao[] = [
  { arquivo: 'vinculo.csv', onde: { matricula: m(3) }, trocar: { cod_pessoa: '599999' } },
  { arquivo: 'vinculo.csv', onde: { matricula: m(6) }, trocar: { cpf: cpfSintetico(8006) } },
  { arquivo: 'pessoa.csv', onde: { cod_pessoa: servidor(9).codPessoa }, trocar: { data_nascimento: '2012-05-10' } },
  { arquivo: 'vinculo.csv', onde: { matricula: m(9) }, trocar: { data_admissao: '2020-06-01' } },
  { arquivo: 'historico_cargo.csv', onde: { matricula: m(11) }, trocar: { matricula: '1999999' } },
  { arquivo: 'avaliacao.csv', onde: { matricula: m(13) }, trocar: { avaliador_matricula: '1999998' } },
  {
    arquivo: 'comissao_desenvolvimento.csv',
    onde: { matricula_membro: m(21) },
    trocar: { matricula_membro: '1999997' },
  },
  { arquivo: 'avaliacao_fator.csv', onde: { id_avaliacao: '151', fator: '1' }, trocar: { id_avaliacao: '999991' } },
  { arquivo: 'avaliacao_fator.csv', onde: { id_avaliacao: '171', fator: '2' }, trocar: { fator: '99' } },
  {
    arquivo: 'lancamento_financeiro_2024.csv',
    onde: { matricula: m(19), mes: '1', cod_evento: '1000' },
    trocar: { cod_evento: '1999' },
  },
  { arquivo: 'ato_funcional.csv', onde: { matricula: m(23) }, trocar: { id_documento: DOCUMENTO_INEXISTENTE } },
  { arquivo: 'capacitacao_titulacao.csv', onde: { matricula: m(23) }, trocar: { id_documento: '799998' } },
  {
    arquivo: 'pessoa.csv',
    onde: { cod_pessoa: servidor(25).codPessoa },
    copia: { cod_pessoa: '599025', cpf: cpfSintetico(9025) },
  },
  {
    arquivo: 'documento_digitalizado.csv',
    onde: { matricula: m(27) },
    trocar: { conferido_por: '1999996', data_conferencia: '2020-01-01' },
  },
  {
    arquivo: 'documento_digitalizado.csv',
    onde: { matricula: m(28) },
    trocar: { conferido_por: m(29), data_conferencia: '2020-01-01' },
  },
  { arquivo: 'vinculo.csv', onde: { matricula: m(29) }, trocar: { cargo_atual: 'CARGO DIVERGENTE' } },
];

/** Servidores com o mesmo `cod_cargo_atual` do servidor 29 (100 + índice % 7), base do caso K23. */
const MESMO_CARGO_DO_29 = [1, 8, 15, 22, 29];

describe('Regras de integridade entre tabelas da base de 18 tabelas', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'impint' });
  let pasta: PastaTemporaria;
  let carga = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    const planilhas = injetar(planilhasBase18({ servidores: 30 }), INJECOES);
    carga = await conferirPlanilhas(amb, pasta.caminho('integridade.zip'), planilhas);
  }, 600_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  const banco = () => amb.servico().banco;

  /** A linha é rejeitada pela regra, no campo informado, e aponta a própria ocorrência. */
  async function rejeitadaPor(
    regra: string,
    tabela: string,
    linha: LinhaPreparo,
    campo: string | RegExp,
  ): Promise<string> {
    const ocorrencias = await ocorrenciasDaRegra(banco(), carga, regra);
    const propria = ocorrenciaNaLinha(ocorrencias, tabela, linha.linha, nomeArquivo(tabela, linha.arquivo));
    expect(propria, `${regra} em ${tabela} linha ${linha.linha}`).toMatchObject({
      tipo: 'rejeitada',
      campo: campo instanceof RegExp ? expect.stringMatching(campo) : campo,
    });
    expect(linha).toMatchObject({ estado: 'rejeitada', causa: propria?.id });
    return propria?.id ?? '';
  }

  /** A linha entra (`formato_ok`, sem causa) com um aviso da regra no campo informado. */
  async function avisadaPor(regra: string, tabela: string, linha: LinhaPreparo, campo: string): Promise<void> {
    const ocorrencias = await ocorrenciasDaRegra(banco(), carga, regra);
    const propria = ocorrenciaNaLinha(ocorrencias, tabela, linha.linha, nomeArquivo(tabela, linha.arquivo));
    expect(propria, `${regra} em ${tabela} linha ${linha.linha}`).toMatchObject({ tipo: 'aviso', campo });
    expect(linha).toMatchObject({ estado: 'formato_ok', causa: null });
  }

  /** O vizinho limpo entra (`formato_ok`) e não tem ocorrência da regra. */
  async function semOcorrencia(regra: string, tabela: string, onde: Record<string, string>): Promise<void> {
    const linhas = await linhasDoPreparo(banco(), tabela, onde);
    expect(linhas.length).toBeGreaterThan(0);
    const ocorrencias = await ocorrenciasDaRegra(banco(), carga, regra);
    for (const linha of linhas) {
      expect(linha.estado).toBe('formato_ok');
      expect(ocorrenciaNaLinha(ocorrencias, tabela, linha.linha, nomeArquivo(tabela, linha.arquivo))).toBeUndefined();
    }
  }

  async function valorNoPreparo(tabela: string, coluna: string, onde: string): Promise<unknown> {
    const resultado = await banco().query(`SELECT ${coluna}::text AS valor FROM preparo.${tabela} WHERE ${onde}`);
    return resultado.rows[0]?.valor;
  }

  it('K8 dispara: cod_pessoa inexistente rejeita o vínculo e os filhos dele', async () => {
    const vinculo = await linhaDoPreparo(banco(), 'vinculo', { matricula: m(3) });
    const causa = await rejeitadaPor('K8', 'vinculo', vinculo, 'cod_pessoa');
    for (const filho of await linhasDoPreparo(banco(), 'historico_vinculo', { matricula: m(3) }))
      expect(filho).toMatchObject({ estado: 'rejeitada', causa });
  });

  it('K8 não dispara', async () => {
    await semOcorrencia('K8', 'vinculo', { matricula: m(4) });
  });

  it('K9 dispara: cod_pessoa que discorda do CPF deixa o vínculo rejeitado', async () => {
    const vinculo = await linhaDoPreparo(banco(), 'vinculo', { matricula: m(6) });
    await rejeitadaPor('K9', 'vinculo', vinculo, /cod_pessoa|cpf/);
    for (const ocorrencia of await ocorrenciasDaRegra(banco(), carga, 'K9'))
      expect(ocorrencia.valor_original).not.toBe(cpfSintetico(8006));
  });

  it('K9 não dispara', async () => {
    await semOcorrencia('K9', 'vinculo', { matricula: m(7) });
  });

  it('N15 dispara: idade na admissão fora de 16 a 75 anos é aviso', async () => {
    await avisadaPor('N15', 'vinculo', await linhaDoPreparo(banco(), 'vinculo', { matricula: m(9) }), 'data_admissao');
  });

  it('N15 não dispara', async () => {
    await semOcorrencia('N15', 'vinculo', { matricula: m(10) });
  });

  it('K10 dispara: filho com matrícula inexistente no vínculo é rejeitado', async () => {
    const orfao = await linhaDoPreparo(banco(), 'historico_cargo', { matricula: '1999999' });
    await rejeitadaPor('K10', 'historico_cargo', orfao, 'matricula');
  });

  it('K10 não dispara', async () => {
    await semOcorrencia('K10', 'historico_cargo', { matricula: m(12) });
  });

  it('K11 dispara: avaliador inexistente só avisa, sem cascata, e o valor fica no preparo', async () => {
    const avaliacao = await linhaDoPreparo(banco(), 'avaliacao', { avaliador_matricula: '1999998' });
    await avisadaPor('K11', 'avaliacao', avaliacao, 'avaliador_matricula');
    const k11 = await ocorrenciasDaRegra(banco(), carga, 'K11');
    expect(ocorrenciaNaLinha(k11, 'avaliacao', avaliacao.linha)?.valor_original).toBe('1999998');
    const idAvaliacao = String(servidor(13).indice * 10 + 1);
    for (const fator of await linhasDoPreparo(banco(), 'avaliacao_fator', { id_avaliacao: idAvaliacao }))
      expect(fator).toMatchObject({ estado: 'formato_ok', causa: null });
  });

  it('K11 não dispara', async () => {
    await semOcorrencia('K11', 'avaliacao', { matricula: m(16) });
  });

  it('K12 dispara: membro da comissão sem vínculo é rejeitado', async () => {
    const membro = await linhaDoPreparo(banco(), 'comissao_desenvolvimento', { matricula_membro: '1999997' });
    await rejeitadaPor('K12', 'comissao_desenvolvimento', membro, 'matricula_membro');
  });

  it('K12 não dispara', async () => {
    await semOcorrencia('K12', 'comissao_desenvolvimento', { matricula_membro: m(1) });
  });

  it('K13 dispara: fator sem avaliação é rejeitado', async () => {
    const fator = await linhaDoPreparo(banco(), 'avaliacao_fator', { id_avaliacao: '999991' });
    await rejeitadaPor('K13', 'avaliacao_fator', fator, 'id_avaliacao');
  });

  it('K13 não dispara', async () => {
    await semOcorrencia('K13', 'avaliacao_fator', { id_avaliacao: '161' });
  });

  it('K14 dispara: fator fora do catálogo é rejeitado', async () => {
    const fator = await linhaDoPreparo(banco(), 'avaliacao_fator', { id_avaliacao: '171', fator: '99' });
    await rejeitadaPor('K14', 'avaliacao_fator', fator, 'fator');
  });

  it('K14 não dispara', async () => {
    await semOcorrencia('K14', 'avaliacao_fator', { id_avaliacao: '171', fator: '1' });
  });

  it('K15 dispara: lançamento sem evento é rejeitado, no arquivo do ano', async () => {
    const lancamento = await linhaDoPreparo(banco(), 'lancamento_financeiro', { matricula: m(19), cod_evento: '1999' });
    expect(lancamento.arquivo).toBe(2024);
    await rejeitadaPor('K15', 'lancamento_financeiro', lancamento, 'cod_evento');
    const [ocorrencia] = await ocorrenciasDaRegra(banco(), carga, 'K15');
    expect(ocorrencia.arquivo).toBe('lancamento_financeiro_2024.csv');
  });

  it('K15 não dispara', async () => {
    await semOcorrencia('K15', 'lancamento_financeiro', { matricula: m(19), mes: '2', cod_evento: '1000' });
  });

  it('K16 dispara: documento inexistente só avisa e o id_documento recebido fica no preparo', async () => {
    const ato = await linhaDoPreparo(banco(), 'ato_funcional', { id_documento: DOCUMENTO_INEXISTENTE });
    await avisadaPor('K16', 'ato_funcional', ato, 'id_documento');
    const capacitacao = await linhaDoPreparo(banco(), 'capacitacao_titulacao', { id_documento: '799998' });
    await avisadaPor('K16', 'capacitacao_titulacao', capacitacao, 'id_documento');
  });

  it('K16 não dispara', async () => {
    await semOcorrencia('K16', 'ato_funcional', { matricula: m(24) });
    await semOcorrencia('K16', 'capacitacao_titulacao', { matricula: m(24) });
  });

  it('K18 dispara: pessoa sem nenhum vínculo é aviso', async () => {
    await avisadaPor('K18', 'pessoa', await linhaDoPreparo(banco(), 'pessoa', { cod_pessoa: '599025' }), 'cpf');
  });

  it('K18 não dispara', async () => {
    await semOcorrencia('K18', 'pessoa', { cod_pessoa: servidor(24).codPessoa });
  });

  it('K22 dispara: conferente inexistente só avisa e o conferido_por recebido fica no preparo', async () => {
    const documento = await linhaDoPreparo(banco(), 'documento_digitalizado', { matricula: m(27) });
    await avisadaPor('K22', 'documento_digitalizado', documento, 'conferido_por');
    const conferente = await valorNoPreparo('documento_digitalizado', 'conferido_por', `linha = ${documento.linha}`);
    expect(conferente).toBe('1999996');
  });

  it('K22 não dispara', async () => {
    await semOcorrencia('K22', 'documento_digitalizado', { matricula: m(28) });
  });

  it('K23 dispara: o mesmo código de cargo com outra descrição é aviso e o vínculo entra', async () => {
    const mesmoCargo = await linhasDoPreparo(banco(), 'vinculo', { cod_cargo_atual: String(100 + (29 % 7)) });
    expect(mesmoCargo).toHaveLength(MESMO_CARGO_DO_29.length);
    const k23 = await ocorrenciasDaRegra(banco(), carga, 'K23');
    expect(k23.length).toBeGreaterThan(0);
    expect(k23.every((ocorrencia) => ocorrencia.tipo === 'aviso' && ocorrencia.tabela === 'vinculo')).toBe(true);
    const permitidas = mesmoCargo.map((linha) => linha.linha);
    for (const linha of posicoes(k23, 'vinculo')) expect(permitidas).toContain(linha);
    expect((await linhaDoPreparo(banco(), 'vinculo', { matricula: m(29) })).estado).toBe('formato_ok');
  });

  it('K23 não dispara', async () => {
    await semOcorrencia('K23', 'vinculo', { matricula: m(30) });
  });

  it('ferias.movi_id e ato_funcional.id_ato iguais geram chave_bruta distintas', async () => {
    const ferias = await linhaDoPreparo(banco(), 'ferias', { movi_id: '11' });
    const ato = await linhaDoPreparo(banco(), 'ato_funcional', { id_ato: '11' });
    expect(ferias.estado).toBe('formato_ok');
    expect(ato.estado).toBe('formato_ok');
    expect(ferias.chave_bruta).toMatch(/^ferias\|/);
    expect(ato.chave_bruta).toMatch(/^ato_funcional\|/);
    expect(ferias.chave_bruta).not.toBe(ato.chave_bruta);
  });
});
