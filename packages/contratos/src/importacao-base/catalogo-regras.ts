// Catálogo versionado das regras do cruzamento interno (spec 003, FR-022 a FR-032; research.md R16;
// contracts/depara-e-catalogo.md). Mudou o conteúdo, muda a versão: o teste de versões guarda o SHA-256.
// Regras ligadas a pendências sem decisão (art. 39 da P12; DIV-17 da P7) ficam fora até a decisão.
import type { RegraCatalogo } from './regra-catalogo';
import { REGRAS_CHAVES } from './regras-chaves';
import { REGRAS_COERENCIA } from './regras-coerencia';
import { REGRAS_DOMINIO_CADASTRO } from './regras-dominio-cadastro';
import { REGRAS_DOMINIO_CARREIRA } from './regras-dominio-carreira';
import { REGRAS_INTEGRIDADE } from './regras-integridade';
import { REGRAS_PACOTE, REGRAS_FORMATO } from './regras-pacote-formato';
import { REGRAS_AREA, REGRAS_RECALCULO } from './regras-recalculo-area';

export type { EfeitoRegra, EtapaRegra, RegraCatalogo, SituacaoRegra } from './regra-catalogo';

export const VERSAO_CATALOGO = 1;

export interface ErroInjetado {
  tipo: string;
  regras: readonly string[];
}

/** Quadro "tipo de erro injetado → regra" do critério de aceite com a base fictícia (fonte detalhada). */
export const ERROS_INJETADOS: readonly ErroInjetado[] = [
  ['LINHA_DUPLICADA', 'G4'],
  ['OBRIGATORIO_VAZIO', 'G5', 'G5a'],
  ['MATRICULA_INEXISTENTE', 'K10'],
  ['EVENTO_INEXISTENTE', 'K15'],
  ['MES_INVALIDO', 'N34'],
  ['ESPACOS_EXTRAS', 'G10'],
  ['VALOR_COM_VIRGULA_DECIMAL', 'G8'],
  ['VALOR_NEGATIVO', 'N36'],
  ['DATA_IMPOSSIVEL', 'G7'],
  ['DATA_FORMATO_BRASILEIRO', 'G6'],
  ['ENCODING_QUEBRADO', 'G11a'],
  ['NOTA_FORA_DE_0_A_100', 'N21', 'N22'],
  ['AVALIACAO_INEXISTENTE', 'K13'],
  ['COD_PESSOA_REPETIDO', 'K4'],
  ['MATRICULA_DUPLICADA', 'K6'],
  ['SALARIO_COM_VIRGULA_DECIMAL', 'G8'],
  ['DEMITIDO_SEM_DATA_DEMISSAO', 'N7'],
  ['CPF_SEM_ZEROS_A_ESQUERDA', 'K2'],
  ['FIM_ANTES_DO_INICIO', 'N16'],
  ['QTD_DIAS_INCOERENTE', 'N20'],
  ['FLAG_DIVERGENCIA_INCOERENTE', 'N23'],
  ['LETRA_PADRAO_INVALIDA', 'N11'],
  ['CONCEDIDA_COM_MEDIA_ABAIXO_DE_70', 'N27', 'N28'],
  ['INTERSTICIO_MENOR_QUE_3_ANOS', 'N30'],
  ['PADRAO_PULADO', 'N25'],
  ['CEP_INVALIDO', 'N3'],
  ['UF_INVALIDA', 'N2'],
  ['NASCIMENTO_NO_FUTURO', 'N1'],
  ['PESSOA_INEXISTENTE', 'K8a'],
  ['CPF_DV_INVALIDO', 'K3'],
  ['SALARIO_NEGATIVO', 'N13'],
  ['CPF_COM_MASCARA', 'K1'],
  ['CPF_DIVERGENTE_DA_PESSOA', 'K9'],
  ['HORAS_SEMANAIS_INVALIDAS', 'N12'],
  ['DEMISSAO_ANTES_DA_ADMISSAO', 'N6'],
  ['COMISSIONADO_SEM_CARGO_CC', 'N10'],
].map(([tipo, ...regras]) => ({ tipo, regras }));

/** Catálogo da versão 1, na ordem das etapas: pacote, (a), (b), (c), (d), (e) e (f). */
export const CATALOGO_REGRAS: readonly RegraCatalogo[] = [
  ...REGRAS_PACOTE,
  ...REGRAS_FORMATO,
  ...REGRAS_DOMINIO_CADASTRO,
  ...REGRAS_DOMINIO_CARREIRA,
  ...REGRAS_CHAVES,
  ...REGRAS_INTEGRIDADE,
  ...REGRAS_COERENCIA,
  ...REGRAS_RECALCULO,
  ...REGRAS_AREA,
];

/** Conteúdo versionado do catálogo: as regras e o quadro de erros injetados. */
export const CONTEUDO_CATALOGO = { regras: CATALOGO_REGRAS, errosInjetados: ERROS_INJETADOS };
