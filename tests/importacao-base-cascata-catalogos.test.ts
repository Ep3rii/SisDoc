// Cascata da importação da base de 18 tabelas a partir dos catálogos (spec 003, fatia 3, T060; R9): o evento
// rejeitado (tipo_evento fora do domínio, N33) leva os lançamentos dele, por arquivo do ano, e o fator rejeitado
// (peso não numérico, G9) leva as notas; o evento e o fator sem problema não levam nada. Uma conferência só;
// banco descartável e dados fictícios.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import {
  cascataGravada,
  causasDaCascata,
  conferirPlanilhas,
  injetar,
  linhaDoPreparo,
  linhasDoPreparo,
  nomeArquivo,
  ocorrenciaNaLinha,
  ocorrenciasDaRegra,
  rejeicoesProprias,
  resumoEsperado,
  type Injecao,
  type LinhaCascata,
  type LinhaPreparo,
} from './apoio/base18-injecao';
import { pastaTemporariaZip, planilhasBase18, type PastaTemporaria } from './apoio/base18-sintetica';

const SERVIDORES = 30;
const ANOS = [2023, 2024];

/** O financeiro sintético usa só os eventos 1000 e 1001; a avaliação usa os fatores 1 a 5. */
const INJECOES: readonly Injecao[] = [
  { arquivo: 'evento.csv', onde: { cod_evento: '1001' }, trocar: { tipo_evento: 'OUTRO' } },
  { arquivo: 'fator_avaliacao.csv', onde: { cod_fator: '3' }, trocar: { peso: 'abc' } },
];

describe('Cascata dos catálogos de evento e fator na base de 18 tabelas', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'impcat' });
  let pasta: PastaTemporaria;
  let carga = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    const planilhas = injetar(planilhasBase18({ servidores: SERVIDORES, anos: ANOS }), INJECOES);
    carga = await conferirPlanilhas(amb, pasta.caminho('catalogos.zip'), planilhas);
  }, 600_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  const banco = () => amb.servico().banco;

  /** Ocorrência da regra na linha do catálogo; a linha do catálogo aponta a própria ocorrência. */
  async function causaDoCatalogo(regra: string, tabela: string, linha: LinhaPreparo): Promise<string> {
    const causa = ocorrenciaNaLinha(await ocorrenciasDaRegra(banco(), carga, regra), tabela, linha.linha)?.id;
    expect(causa, `${regra} em ${tabela}`).toBeDefined();
    expect(linha).toMatchObject({ estado: 'rejeitada', causa });
    return causa ?? '';
  }

  function comoLevadas(planilha: string, linhas: readonly LinhaPreparo[]): LinhaCascata[] {
    return linhas.map((item) => ({ planilha, arquivo: nomeArquivo(planilha, item.arquivo), linha: item.linha }));
  }

  it('evento rejeitado leva os lançamentos dele, com o vetor de linhas por arquivo do ano', async () => {
    const evento = await linhaDoPreparo(banco(), 'evento', { cod_evento: '1001' });
    const causa = await causaDoCatalogo('N33', 'evento', evento);
    const lancamentos = await linhasDoPreparo(banco(), 'lancamento_financeiro', { cod_evento: '1001' });
    expect(lancamentos).toHaveLength(ANOS.length * SERVIDORES * 12);
    for (const lancamento of lancamentos) expect(lancamento).toMatchObject({ estado: 'rejeitada', causa });

    const levadas = comoLevadas('lancamento_financeiro', lancamentos);
    const gravada = await cascataGravada(banco(), carga, causa);
    expect(gravada).toEqual(resumoEsperado(levadas));
    expect(Object.keys(gravada).sort()).toEqual(
      ANOS.map((ano) => `lancamento_financeiro|lancamento_financeiro_${ano}.csv`),
    );
    expect(await rejeicoesProprias(banco(), carga, levadas)).toBe(0);
  });

  it('fator rejeitado leva as notas dele', async () => {
    const fator = await linhaDoPreparo(banco(), 'fator_avaliacao', { cod_fator: '3' });
    const causa = await causaDoCatalogo('G9', 'fator_avaliacao', fator);
    const notas = await linhasDoPreparo(banco(), 'avaliacao_fator', { fator: '3' });
    expect(notas).toHaveLength(SERVIDORES * 2);
    for (const nota of notas) expect(nota).toMatchObject({ estado: 'rejeitada', causa });

    const levadas = comoLevadas('avaliacao_fator', notas);
    expect(await cascataGravada(banco(), carga, causa)).toEqual(resumoEsperado(levadas));
    expect(await rejeicoesProprias(banco(), carga, levadas)).toBe(0);
  });

  it('linha sem relação com a causa não entra na cascata', async () => {
    expect(await causasDaCascata(banco(), carga)).toHaveLength(2);
    expect((await linhaDoPreparo(banco(), 'evento', { cod_evento: '1000' })).estado).toBe('formato_ok');
    const outrosLancamentos = await linhasDoPreparo(banco(), 'lancamento_financeiro', { cod_evento: '1000' });
    expect(outrosLancamentos).toHaveLength(ANOS.length * SERVIDORES * 12);
    expect(outrosLancamentos.filter((item) => item.estado !== 'formato_ok')).toEqual([]);
    const outrasNotas = await linhasDoPreparo(banco(), 'avaliacao_fator', { fator: '2' });
    expect(outrasNotas.filter((item) => item.estado !== 'formato_ok')).toEqual([]);
    const avaliacoes = await linhasDoPreparo(banco(), 'avaliacao', { tipo: 'DESEMPENHO ANUAL' });
    expect(avaliacoes.filter((item) => item.estado !== 'formato_ok')).toEqual([]);
  });
});
