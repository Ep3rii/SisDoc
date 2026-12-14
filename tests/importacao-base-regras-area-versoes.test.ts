// Versões das correspondências X3 a X6 na importação da base (spec 003, T061; US7; FR-014, FR-059, FR-064;
// contracts/correspondencias-e-marcacoes.md, seção 1): sem nenhuma versão registrada de um tipo, toda linha do
// tipo é rejeitada (P5) e a carga grava null; registradas as correspondências, a mesma base passa e a carga grava
// o número da versão de cada tipo; uma versão nova vale para a carga seguinte. Banco descartável e dados fictícios.
import type { NomePlanilha } from '@sisdoc/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CORRESPONDENCIAS_SINTETICAS,
  prepararAmbienteImportacaoBase,
  type TipoCorrespondencia,
} from './apoio/ambiente-importacao-base';
import {
  conferirPelaApi,
  estadosNoPreparo,
  linhasFisicas,
  ocorrenciasDaCarga,
  pendenciasPorCodigo,
  planilhaDe,
  versoesDaCarga,
  zipDasPlanilhas,
  type PendenciaCodigo,
} from './apoio/base18-consultas';
import { pastaTemporariaZip, planilhasBase18, type PastaTemporaria } from './apoio/base18-sintetica';

type TipoArea = { tipo: TipoCorrespondencia; regra: string; planilha: NomePlanilha; campo: string };

const TIPOS: readonly TipoArea[] = [
  { tipo: 'afastamento', regra: 'X3', planilha: 'afastamento_licenca', campo: 'tipo_afastamento' },
  { tipo: 'ferias_status', regra: 'X4', planilha: 'ferias', campo: 'status' },
  { tipo: 'cod_vinculo', regra: 'X5', planilha: 'vinculo', campo: 'cod_vinculo' },
  { tipo: 'tipo_mudanca', regra: 'X6', planilha: 'historico_vinculo', campo: 'tipo_mudanca' },
];

const SEM_VERSAO = { afastamento: null, ferias_status: null, cod_vinculo: null, tipo_mudanca: null };
const SAIU_DA_VERSAO = 'PROMOÇÃO';
const porPosicao = (a: number, b: number): number => a - b;
const porCodigo = (a: PendenciaCodigo, b: PendenciaCodigo): number =>
  (a.valor_original ?? '') < (b.valor_original ?? '') ? -1 : 1;

describe('Versões das correspondências X3 a X6', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'impcorr', correspondencias: false });
  const planilhas = planilhasBase18({ servidores: 6, anos: [2024] });
  let pasta: PastaTemporaria;
  let pacote = '';
  let semVersao = '';
  const registradas: Record<string, number> = {};

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    pacote = await zipDasPlanilhas(pasta.caminho('correspondencias.zip'), planilhas);
    semVersao = await conferirPelaApi(amb, pacote);
  }, 300_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  /** Pendências esperadas: cada código da planilha com o número de linhas em que aparece. */
  function pendenciasDaPlanilha(item: TipoArea, filtro: (codigo: string) => boolean): PendenciaCodigo[] {
    const contagem = new Map<string, number>();
    const planilha = planilhaDe(planilhas, `${item.planilha}.csv`);
    for (const linha of planilha.linhas()) {
      const codigo = linha[planilha.colunas.indexOf(item.campo)];
      if (filtro(codigo)) contagem.set(codigo, (contagem.get(codigo) ?? 0) + 1);
    }
    return [...contagem.entries()]
      .map(([codigo, total]) => ({ regra: item.regra, valor_original: codigo, total }))
      .sort(porCodigo);
  }

  it('X3 dispara, como X4, X5 e X6, em toda linha do tipo sem nenhuma versão registrada', async () => {
    const banco = amb.servico().banco;
    const ocorrencias = await ocorrenciasDaCarga(banco, semVersao);
    const pendencias = await pendenciasPorCodigo(banco, semVersao);
    for (const item of TIPOS) {
      const linhas = linhasFisicas(planilhaDe(planilhas, `${item.planilha}.csv`), () => true);
      const daRegra = ocorrencias.filter((ocorrencia) => ocorrencia.regra === item.regra);
      expect(daRegra.map((ocorrencia) => ocorrencia.posicao ?? 0).sort(porPosicao), item.regra).toEqual(linhas);
      expect(daRegra.every((ocorrencia) => ocorrencia.campo === item.campo && ocorrencia.tipo === 'rejeitada')).toBe(
        true,
      );
      const estados = await estadosNoPreparo(banco, item.planilha, linhas);
      expect(
        estados.map((estado) => estado.estado),
        item.planilha,
      ).toEqual(linhas.map(() => 'rejeitada'));
      const esperadas = pendenciasDaPlanilha(item, () => true);
      const daPendencia = pendencias.filter((pendencia) => pendencia.regra === item.regra).sort(porCodigo);
      expect(daPendencia, item.regra).toEqual(esperadas);
    }
    expect(await versoesDaCarga(banco, semVersao)).toEqual(SEM_VERSAO);
  });

  it('X3 a X6 não disparam com as correspondências registradas, e a carga grava o número de cada versão', async () => {
    for (const item of TIPOS) {
      const versao = await amb.registrarCorrespondencia(item.tipo, CORRESPONDENCIAS_SINTETICAS[item.tipo]);
      registradas[item.tipo] = versao.versao;
    }
    const banco = amb.servico().banco;
    const carga = await conferirPelaApi(amb, pacote);
    expect(await pendenciasPorCodigo(banco, carga)).toEqual([]);
    for (const item of TIPOS) {
      const linhas = linhasFisicas(planilhaDe(planilhas, `${item.planilha}.csv`), () => true);
      const estados = await estadosNoPreparo(banco, item.planilha, linhas);
      expect(
        estados.map((estado) => estado.estado),
        item.planilha,
      ).toEqual(linhas.map(() => 'formato_ok'));
    }
    expect(await versoesDaCarga(banco, carga)).toEqual(registradas);
  });

  it('X6 dispara na carga seguinte a uma versão nova sem o código; os outros tipos ficam com a versão anterior', async () => {
    const tipoMudanca = TIPOS[3];
    const itens = Object.entries(CORRESPONDENCIAS_SINTETICAS.tipo_mudanca).filter(
      ([codigo]) => codigo !== SAIU_DA_VERSAO,
    );
    const nova = await amb.registrarCorrespondencia('tipo_mudanca', Object.fromEntries(itens));
    expect(Number(nova.id)).not.toBe(registradas.tipo_mudanca);
    const banco = amb.servico().banco;
    const carga = await conferirPelaApi(amb, pacote);
    const esperadas = pendenciasDaPlanilha(tipoMudanca, (codigo) => codigo === SAIU_DA_VERSAO);
    expect(esperadas).toHaveLength(1);
    expect(await pendenciasPorCodigo(banco, carga)).toEqual(esperadas);
    const linhas = linhasFisicas(
      planilhaDe(planilhas, 'historico_vinculo.csv'),
      (valores) => valores.tipo_mudanca === SAIU_DA_VERSAO,
    );
    const daRegra = (await ocorrenciasDaCarga(banco, carga)).filter((ocorrencia) => ocorrencia.regra === 'X6');
    expect(daRegra.map((ocorrencia) => ocorrencia.posicao ?? 0).sort(porPosicao)).toEqual(linhas);
    expect(await versoesDaCarga(banco, carga)).toEqual({ ...registradas, tipo_mudanca: nova.versao });
  });
});
