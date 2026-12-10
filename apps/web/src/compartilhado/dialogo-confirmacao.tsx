import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode,
} from 'react';
import { JanelaConfirmacao } from './janela-confirmacao';
import type {
  Confirmar,
  Contexto,
  OpcoesComMotivo,
  OpcoesConfirmacao,
  Pedido,
  RespostaConfirmacao,
} from './tipos-confirmacao';

export type { Confirmar, ItemResumo, OpcoesComMotivo, OpcoesConfirmacao } from './tipos-confirmacao';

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
export function ProvedorConfirmacao({ children }: { children: ReactNode }): JSX.Element {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const atual = useRef<Pedido | null>(null);
  const contador = useRef(0);
  const pedir = useCallback((opcoes: OpcoesConfirmacao | OpcoesComMotivo) => {
    // Um pedido novo encerra o anterior como recusado: nunca há duas confirmações abertas.
    atual.current?.resolver('motivo' in atual.current.opcoes ? null : false);
    const origem = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    contador.current += 1;
    const id = contador.current;
    const resposta = new Promise<RespostaConfirmacao>((resolver) => {
      const novo: Pedido = { opcoes, resolver, origem, id };
      atual.current = novo;
      setPedido(novo);
    });
    return { id, resposta };
  }, []);
  const encerrar = useCallback((resposta: RespostaConfirmacao) => {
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
    const recusar = (): void => {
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
      {pedido && <JanelaConfirmacao key={pedido.id} pedido={pedido} onEncerrar={encerrar} />}
    </ContextoConfirmacao.Provider>
  );
}
