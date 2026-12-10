import type { ItemEmissao } from '@sisdoc/contratos';
import { useEffect, useId, useRef, useState, type JSX, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ExclusaoDocumento } from '../exclusao-documento';
import { rotuloTipo } from '../../revisao/comum';
import { ResumoExclusaoEmitido } from './resumos-emitidos';

/**
 * Abre o diálogo como modal ao montar e o fecha ao desmontar, com o foco de volta à origem; se a origem sumiu, o foco
 * vai a `focoSemOrigem` (a versão mais recente dela).
 */
function useDialogoModal(dialogo: RefObject<HTMLDialogElement | null>, focoSemOrigem: () => void): void {
  const semOrigem = useRef(focoSemOrigem);
  useEffect(() => {
    semOrigem.current = focoSemOrigem;
  }, [focoSemOrigem]);
  useEffect(() => {
    const elemento = dialogo.current;
    if (!elemento) return undefined;
    const origem = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    elemento.showModal();
    return () => {
      elemento.close();
      if (origem?.isConnected) origem.focus();
      else semOrigem.current();
    };
  }, [dialogo]);
}

type Props = {
  item: ItemEmissao;
  csrf: string;
  onErro: (erro: unknown) => void;
  confirmarSaida: () => boolean;
  onConcluido: (estado: 'pendente' | 'concluido') => void;
  onFechar: () => void;
  onPendente: (valor: boolean) => void;
  focoSemOrigem: () => void;
};

/**
 * Diálogo da exclusão física: o operador digita o número; Esc ou "Fechar" pedem confirmação se houver texto. Ao fechar,
 * o foco volta a "Mais ações"; se o botão sumiu (linha removida ou "Exclusão em andamento"), vai a `focoSemOrigem`.
 */
export function DialogoExclusaoEmitido(props: Props): JSX.Element {
  const { item, csrf, onErro, onConcluido, onFechar, onPendente, confirmarSaida, focoSemOrigem } = props;
  const dialogo = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();
  const [pendente, setPendente] = useState(false);
  const fechar = (): void => {
    if (!pendente || confirmarSaida()) onFechar();
  };
  useDialogoModal(dialogo, focoSemOrigem);
  return createPortal(
    <dialog
      ref={dialogo}
      className="painel dialogo-usuario"
      aria-labelledby={idTitulo}
      onCancel={(evento) => {
        evento.preventDefault();
        fechar();
      }}
    >
      <h2 id={idTitulo}>Excluir documento</h2>
      <ResumoExclusaoEmitido item={item} />
      <ExclusaoDocumento
        emDialogo
        csrf={csrf}
        documentoId={item.documentoId}
        revisao={item.revisao}
        numeroConfirmacao={item.numero}
        descricao={`${rotuloTipo(item.tipo)} ${item.numero}`}
        onErro={onErro}
        onPendente={(valor) => {
          setPendente(valor);
          onPendente(valor);
        }}
        onConcluido={(resultado) => onConcluido(resultado.estado)}
      />
      <div className="acoes">
        <button type="button" className="secundario" onClick={fechar}>
          Fechar
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
