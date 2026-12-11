import type { ConteudoDtc, TipoDtc } from '@sisdoc/contratos';
import type { Ref } from 'react';
import { DEDUCOES_ANUAIS, INCORPORACOES_ANUAIS, type CampoAnual } from '../../compartilhado/glossario';

export type { CampoAnual };
/** Campos anuais da grade, na grafia única de siglas (glossário): deduções e incorporações. */
export const DEDUCOES: ReadonlyArray<readonly [CampoAnual, string]> = DEDUCOES_ANUAIS;
export const INCORPORACOES: ReadonlyArray<readonly [CampoAnual, string]> = INCORPORACOES_ANUAIS;
const LIMITE_DEDUCAO = 366;

/** Deduções limitadas a 366 dias por ano; as incorporações provisórias têm limite próprio. */
export function limiteDoCampo(campo: CampoAnual): number {
  return INCORPORACOES.some(([codigo]) => codigo === campo) ? Number.MAX_SAFE_INTEGER : LIMITE_DEDUCAO;
}

/** Ordinal do período ou do cargo nos rótulos ("1º período"). */
export const ordinal = (indice: number): string => `${indice + 1}º`;

export type BaseEtapaDtc = {
  /** Prefixo dos ids da tela (abas, campos e alvos de "Corrigir"). */
  id: string;
  numero: number;
  titulo: Ref<HTMLHeadingElement>;
  tipo: TipoDtc;
  conteudo: ConteudoDtc;
  /** Somente leitura (admin, encaminhada ou gravação em andamento): os campos ficam bloqueados. */
  bloqueado: boolean;
  alterar: (novo: ConteudoDtc) => void;
};
