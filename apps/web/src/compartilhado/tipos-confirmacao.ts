import type { ReactNode } from 'react';

/** Linha do resumo do objeto da ação (FR-031): rótulo e valor. */
export type ItemResumo = readonly [rotulo: string, valor: ReactNode];

export type OpcoesConfirmacao = {
  titulo: string;
  /** Resumo do objeto da ação (tipo, servidor, número, totais...), sempre visível antes da confirmação. */
  resumo: ReadonlyArray<ItemResumo>;
  /** Rótulo do botão que executa a ação; nunca recebe o foco inicial (FR-034). */
  rotuloAcao: string;
  /** Ação destrutiva (desfazer, desativar): o botão da ação usa a variante de perigo. */
  perigo?: boolean;
  /** Efeito da ação, em frase afirmativa, antes do resumo. */
  descricao?: ReactNode;
};
/** `inicial`: o motivo digitado numa tentativa anterior que falhou, para não ser digitado de novo. */
export type OpcoesComMotivo = OpcoesConfirmacao & { motivo: { rotulo: string; maximo?: number; inicial?: string } };

/**
 * `confirmar(opcoes)` resolve `true` só pelo botão da ação; Esc, "Cancelar" ou outro pedido resolvem `false`.
 * Com `motivo`, resolve o texto digitado (obrigatório) ou `null`.
 */
export type Confirmar = {
  (opcoes: OpcoesComMotivo): Promise<string | null>;
  (opcoes: OpcoesConfirmacao): Promise<boolean>;
};

export type RespostaConfirmacao = boolean | string | null;

export type Pedido = {
  opcoes: OpcoesConfirmacao | OpcoesComMotivo;
  resolver: (resposta: RespostaConfirmacao) => void;
  origem: HTMLElement | null;
  /** Identifica o pedido: cada confirmação monta um diálogo novo. */
  id: number;
};

export type Contexto = {
  pedir: (opcoes: OpcoesConfirmacao | OpcoesComMotivo) => { id: number; resposta: Promise<RespostaConfirmacao> };
  /** Recusa o pedido, se ainda for o aberto. */
  cancelar: (id: number) => void;
};
