import { useEffect, useId, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/** Resumo do documento mostrado antes de "Emitir agora" (FR-031): tipo, servidor, matrícula e vínculo, situação. */
export type ResumoEmissao = {
  tipo: string;
  servidor: string;
  matricula: string;
  vinculo: number | null;
  situacao: string;
};

type Props = {
  aberto: boolean;
  resumo: ResumoEmissao;
  ocupado: boolean;
  /** Botão que abriu o diálogo: recebe o foco de volta ao fechar, se ainda estiver na tela. */
  acionador: RefObject<HTMLButtonElement | null>;
  onConfirmar: () => void;
  onFechar: () => void;
};

/**
 * Confirmação própria de "Emitir agora" (emissão direta), sobre <dialog>/showModal, no padrão do diálogo de
 * novo usuário (administracao/usuarios.tsx). Esc ou "Cancelar" fecham sem emitir; nenhuma tecla única
 * dispara a emissão: ao abrir, o foco vai para "Cancelar", nunca para a ação irreversível. Depois de emitir,
 * o acionador sai da tela e a tela de sucesso leva o foco ao próprio título. A fatia 4 troca este diálogo pelo <DialogoConfirmacao> único (T083).
 */
export function DialogoEmitirAgora({ aberto, resumo, ocupado, acionador, onConfirmar, onFechar }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const cancelar = useRef<HTMLButtonElement>(null);
  const titulo = useId();
  const descricao = useId();

  useEffect(() => {
    if (!aberto) return undefined;
    const elemento = dialogo.current;
    if (!elemento) return undefined;
    elemento.showModal();
    // showModal() focaria o primeiro botão, "Emitir agora"; o foco inicial fica em "Cancelar".
    cancelar.current?.focus();
    const origem = acionador.current;
    return () => {
      elemento.close();
      if (origem?.isConnected) origem.focus();
    };
  }, [aberto, acionador]);

  if (!aberto) return null;
  return createPortal(
    <dialog ref={dialogo} className="painel dialogo-usuario" aria-labelledby={titulo} aria-describedby={descricao}
      onCancel={(evento) => {
        evento.preventDefault();
        if (!ocupado) onFechar();
      }}>
      <h2 id={titulo}>Emitir agora</h2>
      <p id={descricao}>A emissão reserva o número oficial, grava o registro imutável e gera o PDF. A conferência fica
        registrada em seu nome, no mesmo ato da emissão, e a emissão aparece como &quot;Emitida sem conferência&quot;
        quando o documento é seu.</p>
      <dl className="dados-servidor">
        <div><dt>Documento</dt><dd>{resumo.tipo}</dd></div>
        <div><dt>Servidor</dt><dd>{resumo.servidor}</dd></div>
        <div><dt>Matrícula e vínculo</dt>
          <dd><span className="nowrap">{resumo.matricula}</span>{resumo.vinculo !== null ? ` · vínculo ${resumo.vinculo}` : ''}</dd></div>
        <div><dt>Situação</dt><dd>{resumo.situacao}</dd></div>
      </dl>
      <div className="acoes">
        <button type="button" disabled={ocupado} onClick={onConfirmar}>{ocupado ? 'Emitindo...' : 'Emitir agora'}</button>
        <button type="button" ref={cancelar} className="secundario" disabled={ocupado} onClick={onFechar}>Cancelar</button>
      </div>
    </dialog>,
    document.body,
  );
}
