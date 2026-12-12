// Forma de uma regra do catálogo do cruzamento interno (spec 003, FR-022 a FR-032; contracts/depara-e-catalogo.md).
// O texto da condição segue a fonte detalhada (docs/DADOS_E_IMPORTACAO.md, "Cruzamento interno").
import { NOMES_PLANILHAS, type NomePlanilha } from './planilhas';

/** `pacote`: regras P e G1, avaliadas antes de ler as linhas; `a` a `f`: etapas do cruzamento interno. */
export type EtapaRegra = 'pacote' | 'a' | 'b' | 'c' | 'd' | 'e' | 'f';

export type EfeitoRegra = 'normaliza' | 'rejeita' | 'aviso' | 'divergente' | 'recusa';

/** `proposta`: fórmula pendente (P7); `condicionada`: só roda com a marcação `base_ipam` aprovada (FR-031). */
export type SituacaoRegra = 'ativa' | 'proposta' | 'condicionada';

export interface RegraCatalogo {
  codigo: string;
  etapa: EtapaRegra;
  /** Planilhas em que a regra marca a linha; `pacote` quando a regra olha o ZIP inteiro. */
  planilhas: readonly (NomePlanilha | 'pacote')[];
  campo: string;
  condicao: string;
  efeito: EfeitoRegra;
  /** Orientação mostrada no relatório para quem corrige a origem ou decide pela área. */
  oQueFazer: string;
  situacao: SituacaoRegra;
}

/** Orientações repetidas em várias regras. */
export const CORRIGIR_E_REENVIAR = 'Corrigir o valor na origem e enviar o pacote de novo.';
export const CONFERIR_NA_ORIGEM = 'Conferir o valor na origem; a linha entra e o aviso fica para conferência.';

export const TODAS_AS_PLANILHAS: readonly NomePlanilha[] = NOMES_PLANILHAS;

export function regra(dados: Omit<RegraCatalogo, 'situacao'> & { situacao?: SituacaoRegra }): RegraCatalogo {
  return { ...dados, situacao: dados.situacao ?? 'ativa' };
}
