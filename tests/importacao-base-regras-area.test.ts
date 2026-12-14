// Regras da área X3 a X6 da importação da base (spec 003, T061; US7 cena 3; FR-014, FR-064;
// contracts/correspondencias-e-marcacoes.md): o código sem correspondência na versão vigente rejeita a linha e
// entra nas pendências da área com o código e a contagem; com correspondência, a linha passa; o vínculo rejeitado
// pela X5 leva a cascata, com a causa raiz; a carga grava a versão usada de cada tipo. Uma conferência só, com os
// casos em servidores diferentes. Banco descartável e dados fictícios.
import type { NomePlanilha } from '@sisdoc/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CORRESPONDENCIAS_SINTETICAS, prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import {
  cascataDaCarga,
  comValores,
  conferirPelaApi,
  estadosNoPreparo,
  linhasFisicas,
  ocorrenciasDaCarga,
  pendenciasPorCodigo,
  planilhaDe,
  trocarPlanilha,
  versoesDaCarga,
  versoesVigentes,
  zipDasPlanilhas,
  type OcorrenciaGravada,
  type PendenciaCodigo,
  type Seletor,
  type ValoresLinha,
} from './apoio/base18-consultas';
import {
  pastaTemporariaZip,
  planilhasBase18,
  type PastaTemporaria,
  type PlanilhaSintetica,
} from './apoio/base18-sintetica';
import { servidorSintetico } from './apoio/base18-valores';

type CasoArea = {
  regra: 'X3' | 'X4' | 'X5' | 'X6';
  planilha: NomePlanilha;
  campo: string;
  /** Código sem correspondência na versão vigente, como sai em `valor_original`. */
  codigo: string;
  /** Linhas que recebem o código (ou que já o têm). */
  seletor: Seletor;
  novos: ValoresLinha;
  /** Linhas de um servidor sem caso injetado, com código que tem correspondência. */
  passa: Seletor;
};

const matricula = (indice: number): string => servidorSintetico(indice).matricula;
const daMatricula =
  (indice: number): Seletor =>
  (valores) =>
    valores.matricula === matricula(indice);

const X3: CasoArea = {
  regra: 'X3',
  planilha: 'afastamento_licenca',
  campo: 'tipo_afastamento',
  codigo: 'LICENÇA FICTÍCIA',
  seletor: daMatricula(2),
  novos: { tipo_afastamento: 'LICENÇA FICTÍCIA' },
  passa: daMatricula(6),
};
/** `status` tem lista fechada (N33): o código fica na lista, mas sai da versão vigente registrada pelo teste. */
const X4: CasoArea = {
  regra: 'X4',
  planilha: 'ferias',
  campo: 'status',
  codigo: 'RETIFICADA',
  seletor: (valores) => valores.status === 'RETIFICADA',
  novos: {},
  passa: daMatricula(6),
};
const X5: CasoArea = {
  regra: 'X5',
  planilha: 'vinculo',
  campo: 'cod_vinculo',
  codigo: '97',
  seletor: daMatricula(4),
  novos: { cod_vinculo: '97', vinculo: 'VINCULO 97' },
  passa: daMatricula(6),
};
const X6: CasoArea = {
  regra: 'X6',
  planilha: 'historico_vinculo',
  campo: 'tipo_mudanca',
  codigo: 'TRANSFERÊNCIA FICTÍCIA',
  seletor: (valores) => valores.matricula === matricula(5) && valores.data_movimento === '2005-03-01',
  novos: { tipo_mudanca: 'TRANSFERÊNCIA FICTÍCIA' },
  passa: daMatricula(6),
};

/** Filhas do vínculo do servidor 4 que a X5 leva pela matrícula. */
const FILHAS_X5: readonly NomePlanilha[] = ['historico_vinculo', 'historico_cargo', 'ferias', 'afastamento_licenca'];

function planilhasComCasos(): PlanilhaSintetica[] {
  let planilhas = planilhasBase18({ servidores: 12, anos: [2024] });
  for (const caso of [X3, X5, X6])
    planilhas = trocarPlanilha(planilhas, `${caso.planilha}.csv`, (planilha) =>
      comValores(planilha, caso.seletor, caso.novos),
    );
  return planilhas;
}

const porPosicao = (a: number, b: number): number => a - b;

describe('Regras da área X3 a X6 da base de 18 tabelas', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'imparea' });
  const planilhas = planilhasComCasos();
  let pasta: PastaTemporaria;
  let cargaId = '';
  let ocorrencias: OcorrenciaGravada[] = [];
  let pendencias: PendenciaCodigo[] = [];

  beforeAll(async () => {
    const semRetificada = Object.entries(CORRESPONDENCIAS_SINTETICAS.ferias_status).filter(
      ([codigo]) => codigo !== X4.codigo,
    );
    await amb.registrarCorrespondencia('ferias_status', Object.fromEntries(semRetificada));
    pasta = await pastaTemporariaZip();
    cargaId = await conferirPelaApi(amb, await zipDasPlanilhas(pasta.caminho('area.zip'), planilhas));
    ocorrencias = await ocorrenciasDaCarga(amb.servico().banco, cargaId);
    pendencias = await pendenciasPorCodigo(amb.servico().banco, cargaId);
  }, 300_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  const linhasDo = (caso: CasoArea, seletor: Seletor): number[] =>
    linhasFisicas(planilhaDe(planilhas, `${caso.planilha}.csv`), seletor);

  /** A linha é rejeitada com a regra, o campo e o código; a pendência traz o código e a contagem. */
  async function conferirDisparo(caso: CasoArea): Promise<OcorrenciaGravada[]> {
    const linhas = linhasDo(caso, caso.seletor);
    expect(linhas.length).toBeGreaterThan(0);
    const daRegra = ocorrencias.filter((ocorrencia) => ocorrencia.regra === caso.regra);
    expect(daRegra.map((ocorrencia) => ocorrencia.posicao ?? 0).sort(porPosicao)).toEqual(linhas);
    for (const ocorrencia of daRegra)
      expect(ocorrencia).toMatchObject({
        tabela: caso.planilha,
        arquivo: `${caso.planilha}.csv`,
        tipo: 'rejeitada',
        campo: caso.campo,
        valor_original: caso.codigo,
        causa_ocorrencia_id: null,
      });
    expect(pendencias.filter((pendencia) => pendencia.regra === caso.regra)).toEqual([
      { regra: caso.regra, valor_original: caso.codigo, total: linhas.length },
    ]);
    const idPorLinha = new Map(daRegra.map((ocorrencia) => [ocorrencia.posicao, ocorrencia.id]));
    const estados = await estadosNoPreparo(amb.servico().banco, caso.planilha, linhas);
    expect(estados).toEqual(linhas.map((linha) => ({ linha, estado: 'rejeitada', causa: idPorLinha.get(linha) })));
    return daRegra;
  }

  /** O código com correspondência na versão vigente passa: nenhuma ocorrência e a linha segue no preparo. */
  async function conferirNaoDisparo(caso: CasoArea): Promise<void> {
    const linhas = linhasDo(caso, caso.passa);
    expect(linhas.length).toBeGreaterThan(0);
    const arquivo = `${caso.planilha}.csv`;
    const daLinha = ocorrencias.filter(
      (ocorrencia) => ocorrencia.arquivo === arquivo && linhas.includes(ocorrencia.posicao ?? 0),
    );
    expect(daLinha).toEqual([]);
    const estados = await estadosNoPreparo(amb.servico().banco, caso.planilha, linhas);
    expect(estados.map((estado) => [estado.linha, estado.estado])).toEqual(
      linhas.map((linha) => [linha, 'formato_ok']),
    );
    const codigos = pendencias.filter((pendencia) => pendencia.regra === caso.regra);
    expect(codigos.map((pendencia) => pendencia.valor_original)).toEqual([caso.codigo]);
  }

  it('X3 dispara: tipo_afastamento sem correspondência rejeita a linha e entra nas pendências', async () => {
    await conferirDisparo(X3);
  });

  it('X3 não dispara: tipo_afastamento com correspondência passa', async () => {
    await conferirNaoDisparo(X3);
  });

  it('X4 dispara: status fora da versão vigente (a anterior o tinha) rejeita cada linha, com a contagem', async () => {
    const daRegra = await conferirDisparo(X4);
    expect(daRegra.length).toBeGreaterThan(1);
  });

  it('X4 não dispara: status com correspondência na versão vigente passa', async () => {
    await conferirNaoDisparo(X4);
  });

  it('X5 dispara: cod_vinculo sem correspondência rejeita o vínculo e leva as filhas com a causa raiz', async () => {
    const [causa] = await conferirDisparo(X5);
    const cascata = (await cascataDaCarga(amb.servico().banco, cargaId)).filter(
      (item) => item.causa_ocorrencia_id === causa.id,
    );
    for (const filha of FILHAS_X5) {
      const linhas = linhasFisicas(planilhaDe(planilhas, `${filha}.csv`), daMatricula(4));
      const daFilha = cascata.find((item) => item.planilha === filha);
      expect(daFilha, filha).toMatchObject({ arquivo: `${filha}.csv`, total: linhas.length });
      expect([...(daFilha?.linhas ?? [])].sort(porPosicao), filha).toEqual(linhas);
      const estados = await estadosNoPreparo(amb.servico().banco, filha, linhas);
      expect(estados, filha).toEqual(linhas.map((linha) => ({ linha, estado: 'rejeitada', causa: causa.id })));
      expect(ocorrencias.filter((item) => item.tabela === filha && linhas.includes(item.posicao ?? 0))).toEqual([]);
    }
    const financeiro = linhasFisicas(planilhaDe(planilhas, 'lancamento_financeiro_2024.csv'), daMatricula(4));
    expect(cascata.find((item) => item.planilha === 'lancamento_financeiro')).toMatchObject({
      arquivo: 'lancamento_financeiro_2024.csv',
      total: financeiro.length,
    });
  });

  it('X5 não dispara: cod_vinculo com correspondência passa e não leva as filhas', async () => {
    await conferirNaoDisparo(X5);
    const linhas = linhasFisicas(planilhaDe(planilhas, 'ferias.csv'), daMatricula(6));
    const estados = await estadosNoPreparo(amb.servico().banco, 'ferias', linhas);
    expect(estados.map((estado) => estado.causa)).toEqual(linhas.map(() => null));
  });

  it('X6 dispara: tipo_mudanca sem correspondência rejeita só a linha do código', async () => {
    await conferirDisparo(X6);
    const outra = linhasFisicas(
      planilhaDe(planilhas, 'historico_vinculo.csv'),
      (valores) => valores.matricula === matricula(5) && valores.data_movimento !== '2005-03-01',
    );
    const estados = await estadosNoPreparo(amb.servico().banco, 'historico_vinculo', outra);
    expect(estados.map((estado) => estado.estado)).toEqual(outra.map(() => 'formato_ok'));
  });

  it('X6 não dispara: tipo_mudanca com correspondência passa', async () => {
    await conferirNaoDisparo(X6);
  });

  it('a carga grava em versoes_correspondencia o número da versão vigente de cada tipo', async () => {
    const vigentes = await versoesVigentes(amb.servico().banco);
    expect(Object.values(vigentes).every((id) => typeof id === 'number')).toBe(true);
    expect(await versoesDaCarga(amb.servico().banco, cargaId)).toEqual(vigentes);
  });
});
