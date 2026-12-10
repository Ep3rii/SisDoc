import { useEffect, useId, useRef, useState, type JSX, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { MotivoBloqueio } from './motivo-bloqueio';
import type { OpcoesComMotivo, OpcoesConfirmacao, Pedido, RespostaConfirmacao } from './tipos-confirmacao';

type MotivoPedido = OpcoesComMotivo['motivo'];

/**
 * Abre o <dialog> como modal e põe o foco em "Cancelar"; ao desmontar, fecha e devolve o foco à origem, se ela
 * ainda estiver na tela.
 */
function useModalConfirmacao(
  dialogo: RefObject<HTMLDialogElement | null>,
  cancelar: RefObject<HTMLButtonElement | null>,
  origem: HTMLElement | null,
): void {
  useEffect(() => {
    const elemento = dialogo.current;
    if (!elemento) return undefined;
    elemento.showModal();
    // showModal() focaria o primeiro controle (a ação); o foco inicial fica em "Cancelar".
    cancelar.current?.focus();
    return () => {
      elemento.close();
      if (origem?.isConnected) origem.focus();
    };
    // `dialogo` e `cancelar` são refs da própria janela (mesmo objeto a vida toda): só a origem dispara o efeito.
  }, [dialogo, cancelar, origem]);
}

function ResumoConfirmacao({ id, opcoes }: { id: string; opcoes: OpcoesConfirmacao }): JSX.Element {
  return (
    <div id={id}>
      {opcoes.descricao && <p>{opcoes.descricao}</p>}
      <dl className="dados-servidor resumo-confirmacao">
        {opcoes.resumo.map(([rotulo, valor]) => (
          <div key={rotulo}>
            <dt>{rotulo}</dt>
            <dd>{valor}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function CampoMotivoConfirmacao({
  comMotivo,
  motivo,
  onAlterar,
}: {
  comMotivo: MotivoPedido;
  motivo: string;
  onAlterar: (valor: string) => void;
}): JSX.Element {
  return (
    <label>
      {comMotivo.rotulo}
      <textarea
        value={motivo}
        maxLength={comMotivo.maximo ?? 2000}
        required
        onChange={(evento) => onAlterar(evento.target.value)}
      />
    </label>
  );
}

type PropsAcoesConfirmacao = {
  opcoes: OpcoesConfirmacao;
  comMotivo: MotivoPedido | null;
  motivoFaltando: boolean;
  idMotivo: string;
  refCancelar: RefObject<HTMLButtonElement | null>;
  onConfirmar: () => void;
  onRecusar: () => void;
};

function AcoesConfirmacao({
  opcoes,
  comMotivo,
  motivoFaltando,
  idMotivo,
  refCancelar,
  onConfirmar,
  onRecusar,
}: PropsAcoesConfirmacao): JSX.Element {
  return (
    <div className="acoes">
      <button
        type="button"
        className={opcoes.perigo ? 'perigo' : undefined}
        disabled={motivoFaltando}
        aria-describedby={motivoFaltando ? idMotivo : undefined}
        onClick={onConfirmar}
      >
        {opcoes.rotuloAcao}
      </button>
      {comMotivo && (
        <MotivoBloqueio
          id={idMotivo}
          motivo={motivoFaltando ? `Informe: ${comMotivo.rotulo.toLocaleLowerCase('pt-BR')}.` : null}
        />
      )}
      <button type="button" ref={refCancelar} className="secundario" onClick={onRecusar}>
        Cancelar
      </button>
    </div>
  );
}

/** O <dialog> de um pedido de confirmação, em portal no <body>; cada pedido monta uma janela nova. */
export function JanelaConfirmacao({
  pedido,
  onEncerrar,
}: {
  pedido: Pedido;
  onEncerrar: (resposta: RespostaConfirmacao) => void;
}): JSX.Element {
  const { opcoes, origem } = pedido;
  const comMotivo = 'motivo' in opcoes ? opcoes.motivo : null;
  const dialogo = useRef<HTMLDialogElement>(null);
  const cancelar = useRef<HTMLButtonElement>(null);
  const titulo = useId();
  const descricao = useId();
  const idMotivo = useId();
  const [motivo, setMotivo] = useState(comMotivo?.inicial ?? '');
  useModalConfirmacao(dialogo, cancelar, origem);

  const recusar = (): void => onEncerrar(comMotivo ? null : false);
  const motivoFaltando = comMotivo !== null && !motivo.trim();
  return createPortal(
    <dialog
      ref={dialogo}
      data-dialogo="confirmacao"
      className="painel dialogo-usuario dialogo-confirmacao"
      aria-labelledby={titulo}
      aria-describedby={descricao}
      onCancel={(evento) => {
        evento.preventDefault();
        recusar();
      }}
    >
      <h2 id={titulo}>{opcoes.titulo}</h2>
      <ResumoConfirmacao id={descricao} opcoes={opcoes} />
      {comMotivo && <CampoMotivoConfirmacao comMotivo={comMotivo} motivo={motivo} onAlterar={setMotivo} />}
      <AcoesConfirmacao
        opcoes={opcoes}
        comMotivo={comMotivo}
        motivoFaltando={motivoFaltando}
        idMotivo={idMotivo}
        refCancelar={cancelar}
        onConfirmar={() => onEncerrar(comMotivo ? motivo.trim() : true)}
        onRecusar={recusar}
      />
    </dialog>,
    document.body,
  );
}
