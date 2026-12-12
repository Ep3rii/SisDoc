// As 18 planilhas da base do SIARH (spec 003, FR-001, FR-056, FR-065; contracts/pacote-zip.md, seção 1).
// Fonte única da API, da web e dos modelos para baixar: nome do arquivo, grupo da tela e campos na ordem
// do dicionário de docs/DADOS_SISDOC.md, seção 5.
import type { CampoPlanilha } from './campos';
import { CAMPOS_PESSOA, CAMPOS_VINCULO } from './planilhas-cadastro';
import {
  CAMPOS_AVALIACAO,
  CAMPOS_AVALIACAO_FATOR,
  CAMPOS_CAPACITACAO_TITULACAO,
  CAMPOS_COMISSAO_DESENVOLVIMENTO,
  CAMPOS_ESTAGIO_PROBATORIO,
  CAMPOS_EVENTO,
  CAMPOS_FATOR_AVALIACAO,
  CAMPOS_LANCAMENTO_FINANCEIRO,
  CAMPOS_PROGRESSAO,
  CAMPOS_PROMOCAO,
} from './planilhas-carreira';
import {
  CAMPOS_AFASTAMENTO_LICENCA,
  CAMPOS_ATO_FUNCIONAL,
  CAMPOS_DOCUMENTO_DIGITALIZADO,
  CAMPOS_FERIAS,
  CAMPOS_HISTORICO_CARGO,
  CAMPOS_HISTORICO_VINCULO,
} from './planilhas-historico';

export type { CampoPlanilha, Obrigatoriedade, ProtecaoCampo, TipoCampo } from './campos';

export const NOMES_PLANILHAS = [
  'pessoa',
  'vinculo',
  'historico_vinculo',
  'historico_cargo',
  'ferias',
  'afastamento_licenca',
  'ato_funcional',
  'documento_digitalizado',
  'evento',
  'lancamento_financeiro',
  'estagio_probatorio',
  'avaliacao',
  'avaliacao_fator',
  'fator_avaliacao',
  'progressao',
  'promocao',
  'capacitacao_titulacao',
  'comissao_desenvolvimento',
] as const;

export type NomePlanilha = (typeof NOMES_PLANILHAS)[number];

/** Cartões da tela Importar planilhas (FR-056); organizam a tela e o relatório, o pacote é um só. */
export type GrupoPlanilha = 'cadastro_vinculo' | 'historico_dossie' | 'ficha_financeira' | 'avaliacao_carreira';

export interface PlanilhaBase {
  nome: NomePlanilha;
  /** Nome do arquivo no ZIP; no financeiro, um por ano, com o ano no lugar de `<aaaa>`. */
  arquivo: string;
  porAno: boolean;
  grupo: GrupoPlanilha;
  campos: readonly CampoPlanilha[];
}

function planilha(nome: NomePlanilha, grupo: GrupoPlanilha, campos: readonly CampoPlanilha[]): PlanilhaBase {
  const porAno = nome === 'lancamento_financeiro';
  return { nome, arquivo: porAno ? `${nome}_<aaaa>.csv` : `${nome}.csv`, porAno, grupo, campos };
}

export const PLANILHAS_BASE: readonly PlanilhaBase[] = [
  planilha('pessoa', 'cadastro_vinculo', CAMPOS_PESSOA),
  planilha('vinculo', 'cadastro_vinculo', CAMPOS_VINCULO),
  planilha('historico_vinculo', 'historico_dossie', CAMPOS_HISTORICO_VINCULO),
  planilha('historico_cargo', 'historico_dossie', CAMPOS_HISTORICO_CARGO),
  planilha('ferias', 'historico_dossie', CAMPOS_FERIAS),
  planilha('afastamento_licenca', 'historico_dossie', CAMPOS_AFASTAMENTO_LICENCA),
  planilha('ato_funcional', 'historico_dossie', CAMPOS_ATO_FUNCIONAL),
  planilha('documento_digitalizado', 'historico_dossie', CAMPOS_DOCUMENTO_DIGITALIZADO),
  planilha('evento', 'ficha_financeira', CAMPOS_EVENTO),
  planilha('lancamento_financeiro', 'ficha_financeira', CAMPOS_LANCAMENTO_FINANCEIRO),
  planilha('estagio_probatorio', 'avaliacao_carreira', CAMPOS_ESTAGIO_PROBATORIO),
  planilha('avaliacao', 'avaliacao_carreira', CAMPOS_AVALIACAO),
  planilha('avaliacao_fator', 'avaliacao_carreira', CAMPOS_AVALIACAO_FATOR),
  planilha('fator_avaliacao', 'avaliacao_carreira', CAMPOS_FATOR_AVALIACAO),
  planilha('progressao', 'avaliacao_carreira', CAMPOS_PROGRESSAO),
  planilha('promocao', 'avaliacao_carreira', CAMPOS_PROMOCAO),
  planilha('capacitacao_titulacao', 'avaliacao_carreira', CAMPOS_CAPACITACAO_TITULACAO),
  planilha('comissao_desenvolvimento', 'avaliacao_carreira', CAMPOS_COMISSAO_DESENVOLVIMENTO),
];

/** Campos sensíveis da FR-065, como `planilha.campo`: "valor omitido" em toda ocorrência, tela, CSV e log. */
export const CAMPOS_SENSIVEIS: readonly string[] = PLANILHAS_BASE.flatMap((item) =>
  item.campos.filter((campo) => campo.protecao !== 'nenhuma').map((campo) => `${item.nome}.${campo.nome}`),
);

/** Campos guardados cifrados no preparo e no núcleo (R8): subconjunto de `CAMPOS_SENSIVEIS`. */
export const CAMPOS_CIFRADOS: readonly string[] = PLANILHAS_BASE.flatMap((item) =>
  item.campos.filter((campo) => campo.protecao === 'cifrado').map((campo) => `${item.nome}.${campo.nome}`),
);
