import { useEffect, useId, useRef, type JSX, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Diálogo modal no padrão do novo usuário: Esc ou "Cancelar" pedem a mesma confirmação de descarte. */
export function DialogoUsuario({
  titulo,
  descricao,
  aoFechar,
  children,
}: {
  titulo: string;
  descricao: string;
  aoFechar: () => void;
  children: ReactNode;
}): JSX.Element {
  const dialogo = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();
  const idDescricao = useId();
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  useEffect(() => {
    const elemento = dialogo.current;
    if (!elemento) return undefined;
    const origem = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    elemento.showModal();
    return () => {
      elemento.close();
      if (origem?.isConnected) origem.focus();
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialogo}
      className="painel dialogo-usuario"
      aria-labelledby={idTitulo}
      aria-describedby={idDescricao}
      onCancel={(evento) => {
        evento.preventDefault();
        fechar.current();
      }}
    >
      <h2 id={idTitulo}>{titulo}</h2>
      <p id={idDescricao}>{descricao}</p>
      {children}
    </dialog>,
    document.body,
  );
}

/** Enviar e "Cancelar" do diálogo; o rótulo do envio muda enquanto a gravação está em curso. */
export function BotoesDialogo({
  rotulo,
  rotuloOcupado,
  ocupado,
  onCancelar,
}: {
  rotulo: string;
  rotuloOcupado: string;
  ocupado: boolean;
  onCancelar: () => void;
}): JSX.Element {
  return (
    <div className="acoes">
      <button type="submit" disabled={ocupado}>
        {ocupado ? rotuloOcupado : rotulo}
      </button>
      <button type="button" className="secundario" disabled={ocupado} onClick={onCancelar}>
        Cancelar
      </button>
    </div>
  );
}

export function ErroDialogo({ mensagem }: { mensagem: string }): JSX.Element | null {
  if (!mensagem) return null;
  return (
    <p className="aviso erro" role="alert">
      {mensagem}
    </p>
  );
}
