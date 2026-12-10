import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { MotivoBloqueio } from './motivo-bloqueio';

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

type Pedido = {
  opcoes: OpcoesConfirmacao | OpcoesComMotivo;
  resolver: (resposta: boolean | string | null) => void;
  origem: HTMLElement | null;
  /** Identifica o pedido: cada confirmação monta um diálogo novo. */
  id: number;
};

type Contexto = {
  pedir: (opcoes: OpcoesConfirmacao | OpcoesComMotivo) => { id: number; resposta: Promise<boolean | string | null> };
  /** Recusa o pedido, se ainda for o aberto. */
  cancelar: (id: number) => void;
};
const ContextoConfirmacao = createContext<Contexto | null>(null);

/**
 * Diálogo único de confirmação das ações irreversíveis (spec 002 R12, FR-031, FR-034). Se a tela que pediu a
 * confirmação sair (troca de tela, sessão expirada), o pedido aberto é recusado: a ação nunca roda sobre uma tela
 * que já não está à vista.
 */
export function useConfirmacao(): Confirmar {
  const contexto = useContext(ContextoConfirmacao);
  if (!contexto) throw new Error('useConfirmacao exige o ProvedorConfirmacao montado na aplicação.');
  const abertos = useRef(new Set<number>());
  useEffect(() => {
    const meus = abertos.current;
    return () => {
      for (const id of meus) contexto.cancelar(id);
    };
  }, [contexto]);
  return useCallback(
    (opcoes: OpcoesConfirmacao | OpcoesComMotivo) => {
      const { id, resposta } = contexto.pedir(opcoes);
      abertos.current.add(id);
      return resposta.finally(() => abertos.current.delete(id));
    },
    [contexto],
  ) as Confirmar;
}

/**
 * Provedor do diálogo único, sobre <dialog>/showModal, no padrão do diálogo de novo usuário. Ao abrir, o foco
 * vai para "Cancelar", nunca para a ação irreversível: nenhuma tecla única a dispara (FR-034). Esc fecha sem
 * executar; ao fechar, o foco volta ao controle de origem, se ainda estiver na tela. A confirmação de saída
 * (alterações não salvas) continua nativa e síncrona (R12).
 */
export function ProvedorConfirmacao({ children }: { children: ReactNode }) {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const atual = useRef<Pedido | null>(null);
  const contador = useRef(0);
  const pedir = useCallback((opcoes: OpcoesConfirmacao | OpcoesComMotivo) => {
    // Um pedido novo encerra o anterior como recusado: nunca há duas confirmações abertas.
    atual.current?.resolver('motivo' in atual.current.opcoes ? null : false);
    const origem = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    contador.current += 1;
    const id = contador.current;
    const resposta = new Promise<boolean | string | null>((resolver) => {
      const novo: Pedido = { opcoes, resolver, origem, id };
      atual.current = novo;
      setPedido(novo);
    });
    return { id, resposta };
  }, []);
  const encerrar = useCallback((resposta: boolean | string | null) => {
    const corrente = atual.current;
    if (!corrente) return;
    atual.current = null;
    setPedido(null);
    corrente.resolver(resposta);
  }, []);
  const cancelar = useCallback(
    (id: number) => {
      const corrente = atual.current;
      if (corrente?.id === id) encerrar('motivo' in corrente.opcoes ? null : false);
    },
    [encerrar],
  );
  // Voltar/Avançar do navegador troca a tela por trás do diálogo modal: o pedido aberto é recusado.
  useEffect(() => {
    const recusar = () => {
      const corrente = atual.current;
      if (corrente) cancelar(corrente.id);
    };
    window.addEventListener('hashchange', recusar);
    return () => window.removeEventListener('hashchange', recusar);
  }, [cancelar]);
  const valor = useMemo(() => ({ pedir, cancelar }), [pedir, cancelar]);
  return (
    <ContextoConfirmacao.Provider value={valor}>
      {children}
      {pedido && <DialogoConfirmacao key={pedido.id} pedido={pedido} onEncerrar={encerrar} />}
    </ContextoConfirmacao.Provider>
  );
}

function DialogoConfirmacao({
  pedido,
  onEncerrar,
}: {
  pedido: Pedido;
  onEncerrar: (resposta: boolean | string | null) => void;
}) {
  const { opcoes, origem } = pedido;
  const comMotivo = 'motivo' in opcoes ? opcoes.motivo : null;
  const dialogo = useRef<HTMLDialogElement>(null);
  const cancelar = useRef<HTMLButtonElement>(null);
  const titulo = useId();
  const descricao = useId();
  const idMotivo = useId();
  const [motivo, setMotivo] = useState(comMotivo?.inicial ?? '');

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
  }, [origem]);

  const recusar = () => onEncerrar(comMotivo ? null : false);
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
      <div id={descricao}>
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
      {comMotivo && (
        <label>
          {comMotivo.rotulo}
          <textarea
            value={motivo}
            maxLength={comMotivo.maximo ?? 2000}
            required
            onChange={(evento) => setMotivo(evento.target.value)}
          />
        </label>
      )}
      <div className="acoes">
        <button
          type="button"
          className={opcoes.perigo ? 'perigo' : undefined}
          disabled={motivoFaltando}
          aria-describedby={motivoFaltando ? idMotivo : undefined}
          onClick={() => onEncerrar(comMotivo ? motivo.trim() : true)}
        >
          {opcoes.rotuloAcao}
        </button>
        {comMotivo && (
          <MotivoBloqueio
            id={idMotivo}
            motivo={motivoFaltando ? `Informe: ${comMotivo.rotulo.toLocaleLowerCase('pt-BR')}.` : null}
          />
        )}
        <button type="button" ref={cancelar} className="secundario" onClick={recusar}>
          Cancelar
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
