export type Props = { onErro: (erro: unknown) => void; onLimpar: () => void };

export type ProtecaoEdicao = { onPendente: (valor: boolean) => void; confirmarSaida: () => boolean };

/** Troca de contexto que descarta a edição pendente só se o operador confirmar a saída. */
export function trocaProtegida({ confirmarSaida, onPendente }: ProtecaoEdicao): (acao: () => void) => void {
  return (acao) => {
    if (!confirmarSaida()) return;
    onPendente(false);
    acao();
  };
}
