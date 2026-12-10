import { Component, type ReactNode } from 'react';

type Props = { children: ReactNode; confirmarSaida: () => boolean };

/** Falha ao montar a tela (chunk que não carregou, erro de render): oferece recarregar sem perder a confirmação. */
export class ProtecaoTela extends Component<Props, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError(): { falhou: boolean } {
    return { falhou: true };
  }
  render(): ReactNode {
    if (!this.state.falhou) return this.props.children;
    return (
      <section className="aviso erro" role="alert">
        <h2>Não foi possível abrir esta tela.</h2>
        <p>Verifique a conexão e recarregue a aplicação. Alterações não salvas não serão recuperadas.</p>
        <button
          type="button"
          onClick={() => {
            if (this.props.confirmarSaida()) window.location.reload();
          }}
        >
          Recarregar aplicação
        </button>
      </section>
    );
  }
}
