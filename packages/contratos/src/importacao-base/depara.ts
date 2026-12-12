// De-para versionado da base do SIARH para o núcleo (spec 003, FR-008, FR-032; research.md R16;
// contracts/depara-e-catalogo.md). Mudou o conteúdo, muda a versão: o teste de versões guarda o SHA-256.
import {
  DEPARA_AVALIACAO,
  DEPARA_AVALIACAO_FATOR,
  DEPARA_CAPACITACAO_TITULACAO,
  DEPARA_COMISSAO_DESENVOLVIMENTO,
  DEPARA_ESTAGIO_PROBATORIO,
  DEPARA_EVENTO,
  DEPARA_FATOR_AVALIACAO,
  DEPARA_LANCAMENTO_FINANCEIRO,
  DEPARA_PROGRESSAO,
  DEPARA_PROMOCAO,
} from './depara-carreira';
import { DEPARA_PESSOA, DEPARA_VINCULO } from './depara-cadastro';
import type { DeparaPlanilha } from './depara-destinos';
import {
  DEPARA_AFASTAMENTO_LICENCA,
  DEPARA_ATO_FUNCIONAL,
  DEPARA_DOCUMENTO_DIGITALIZADO,
  DEPARA_FERIAS,
  DEPARA_HISTORICO_CARGO,
  DEPARA_HISTORICO_VINCULO,
} from './depara-historico';
import type { PlanilhaBase } from './planilhas';

export type {
  DeparaPlanilha,
  DestinoCampo,
  DestinoColuna,
  DestinoCorrespondencia,
  DestinoSoCruzamento,
  MapeamentoCampo,
  Resolucao,
  TipoCorrespondencia,
} from './depara-destinos';

export const VERSAO_DEPARA = 1;

/** De-para da versão 1, na ordem das planilhas do pacote. */
export const DEPARA_BASE: readonly DeparaPlanilha[] = [
  DEPARA_PESSOA,
  DEPARA_VINCULO,
  DEPARA_HISTORICO_VINCULO,
  DEPARA_HISTORICO_CARGO,
  DEPARA_FERIAS,
  DEPARA_AFASTAMENTO_LICENCA,
  DEPARA_ATO_FUNCIONAL,
  DEPARA_DOCUMENTO_DIGITALIZADO,
  DEPARA_EVENTO,
  DEPARA_LANCAMENTO_FINANCEIRO,
  DEPARA_ESTAGIO_PROBATORIO,
  DEPARA_AVALIACAO,
  DEPARA_AVALIACAO_FATOR,
  DEPARA_FATOR_AVALIACAO,
  DEPARA_PROGRESSAO,
  DEPARA_PROMOCAO,
  DEPARA_CAPACITACAO_TITULACAO,
  DEPARA_COMISSAO_DESENVOLVIMENTO,
];

export interface ContagensDepara {
  /** Gravados em coluna que já existia no núcleo. */
  nucleoAtual: number;
  /** Gravados em coluna ou tabela nova (núcleo ampliado). */
  nucleoAmpliado: number;
  /** Gravados como vieram e traduzidos por uma correspondência aprovada pela área. */
  porCorrespondencia: number;
  /** Lidos e conferidos, não gravados. */
  soCruzamento: number;
}

/** Contagens por tipo de destino (docs/DADOS_SISDOC.md, seção 1.1). */
export function contarDestinos(depara: readonly DeparaPlanilha[]): ContagensDepara {
  const contagens: ContagensDepara = { nucleoAtual: 0, nucleoAmpliado: 0, porCorrespondencia: 0, soCruzamento: 0 };
  for (const { destino } of depara.flatMap((item) => item.campos)) {
    if (destino.tipo === 'so_cruzamento') contagens.soCruzamento += 1;
    else if (destino.tipo === 'por_correspondencia') contagens.porCorrespondencia += 1;
    else if (destino.nucleo === 'atual') contagens.nucleoAtual += 1;
    else contagens.nucleoAmpliado += 1;
  }
  return contagens;
}

function problemasDaPlanilha(planilha: PlanilhaBase, mapeados: readonly string[]): string[] {
  const esperados = planilha.campos.map((campo) => campo.nome);
  const vezes = (campo: string) => mapeados.filter((nome) => nome === campo).length;
  const semUmDestino = esperados
    .filter((campo) => vezes(campo) !== 1)
    .map((campo) => `${planilha.nome}.${campo}: ${vezes(campo)} destinos`);
  const foraDoDicionario = [...new Set(mapeados)]
    .filter((campo) => !esperados.includes(campo))
    .map((campo) => `${planilha.nome}.${campo}: campo fora do dicionário`);
  return [...semUmDestino, ...foraDoDicionario];
}

/**
 * Campos sem destino, com mais de um destino ou fora das planilhas, e planilhas fora do pacote. Lista vazia
 * quando cada campo de cada planilha tem exatamente um destino (FR-008).
 */
export function problemasDoDepara(planilhas: readonly PlanilhaBase[], depara: readonly DeparaPlanilha[]): string[] {
  const foraDoPacote = depara
    .filter((item) => !planilhas.some((planilha) => planilha.nome === item.planilha))
    .map((item) => `planilha fora do pacote: ${item.planilha}`);
  const daPlanilha = (nome: string) =>
    depara.filter((item) => item.planilha === nome).flatMap((item) => item.campos.map((campo) => campo.campo));
  return [
    ...foraDoPacote,
    ...planilhas.flatMap((planilha) => problemasDaPlanilha(planilha, daPlanilha(planilha.nome))),
  ];
}
