import { useCallback, useRef, useState } from 'react';
import { gravarNoHistorico, rotaDoEndereco } from '../historico';
import { hashRota, type Rota } from '../rotas';
import { chaveDaTela, entidadeDaTela, type UltimasListas } from '../telas-rota';
import type { EstadoHistorico, EstadoRota, ModoRota, NavegacaoAplicacao } from '../tipos-aplicacao';

function useEstadoRota(): EstadoRota {
  const [rota, setRota] = useState<Rota>(rotaDoEndereco);
  const [rotaMontada, setRotaMontada] = useState<Rota>(rotaDoEndereco);
  const [chave, setChave] = useState('');
  const chaveAtual = useRef('');
  const [geracao, setGeracao] = useState(0);
  const hashAplicado = useRef('');
  const indiceAplicado = useRef(0);
  const entidadeAtual = useRef('');
  const [trocaFoco, setTrocaFoco] = useState(0);
  const ultimaLista = useRef<UltimasListas>({ DOF: null, DTC: null });
  const [menuAberto, setMenuAberto] = useState(false);
  return {
    rota,
    setRota,
    rotaMontada,
    setRotaMontada,
    chave,
    setChave,
    geracao,
    setGeracao,
    trocaFoco,
    setTrocaFoco,
    menuAberto,
    setMenuAberto,
    chaveAtual,
    hashAplicado,
    indiceAplicado,
    entidadeAtual,
    ultimaLista,
  };
}

/**
 * Aplica a rota. `push` e `externa` (hashchange, popstate, login) trocam a tela quando a chave muda; `replace` só
 * troca o endereço da mesma tela, sem remontar (aba da ficha, vínculo, etapa, documento recém-salvo).
 */
function useAplicarRota(
  estado: EstadoRota,
  registrarPendencia: (valor: boolean) => void,
  limparMensagens: () => void,
): NavegacaoAplicacao['aplicar'] {
  const { setRota, setMenuAberto, setTrocaFoco, setRotaMontada, setChave } = estado;
  const { hashAplicado, indiceAplicado, ultimaLista, entidadeAtual, chaveAtual } = estado;
  return useCallback(
    (destino: Rota, modo: ModoRota, historico?: EstadoHistorico) => {
      const hash = hashRota(destino);
      gravarNoHistorico(hash, modo, historico, indiceAplicado);
      hashAplicado.current = hash;
      if (destino.tela === 'lista')
        ultimaLista.current[destino.grupo] = { aba: destino.aba, ...(destino.tipo ? { tipo: destino.tipo } : {}) };
      setRota(destino);
      if (modo === 'replace') return;
      // Troca de tela já confirmada (ou sem alteração não salva): a pendência da tela anterior não vale mais.
      registrarPendencia(false);
      setMenuAberto(false);
      const novaChave = chaveDaTela(destino, ultimaLista.current);
      // Tela ou entidade nova (também dentro da mesma chave: Início → Resultados → Ficha, lista → documento): foco no título.
      const novaEntidade = entidadeDaTela(destino, ultimaLista.current);
      if (entidadeAtual.current !== novaEntidade) {
        entidadeAtual.current = novaEntidade;
        setTrocaFoco((atual) => atual + 1);
      }
      if (chaveAtual.current === novaChave) return;
      chaveAtual.current = novaChave;
      limparMensagens();
      setRotaMontada(destino);
      setChave(novaChave);
    },
    [
      registrarPendencia,
      limparMensagens,
      setRota,
      setMenuAberto,
      setTrocaFoco,
      setRotaMontada,
      setChave,
      hashAplicado,
      indiceAplicado,
      ultimaLista,
      entidadeAtual,
      chaveAtual,
    ],
  );
}

/**
 * Rota, tela montada e pilha do histórico. O hash é a fonte da verdade (fatia 6; contracts/rotas-web.md; R11): troca
 * de tela ou de entidade usa pushState com confirmação de saída; troca de sub-rota usa replaceState sem remontar.
 */
export function useNavegacao(
  registrarPendencia: (valor: boolean) => void,
  limparMensagens: () => void,
  confirmarSaida: () => boolean,
): NavegacaoAplicacao {
  const estado = useEstadoRota();
  const { setMenuAberto, setGeracao, setChave, setTrocaFoco, chaveAtual } = estado;
  const aplicar = useAplicarRota(estado, registrarPendencia, limparMensagens);
  /** Troca de tela ou de entidade: pede confirmação quando há alteração não salva (contracts/rotas-web.md §1). */
  const ir = useCallback(
    (destino: Rota, historico?: EstadoHistorico): boolean => {
      if (!confirmarSaida()) return false;
      if (hashRota(destino) !== window.location.hash || historico) {
        aplicar(destino, 'push', historico);
        return true;
      }
      // Mesmo endereço (clique no item do menu atual): recarrega a tela, como antes.
      registrarPendencia(false);
      limparMensagens();
      setMenuAberto(false);
      setGeracao((atual) => atual + 1);
      return true;
    },
    [aplicar, confirmarSaida, registrarPendencia, limparMensagens, setMenuAberto, setGeracao],
  );
  /** Endereço pedido por uma tela: sub-rota por replaceState; troca de tela ou de entidade por pushState. */
  const aoRota = useCallback(
    (destino: Rota, modo: 'push' | 'replace', historico?: EstadoHistorico) => {
      if (modo === 'replace') aplicar(destino, 'replace', historico);
      else ir(destino, historico);
    },
    [aplicar, ir],
  );
  const esquecerTela = (): void => {
    chaveAtual.current = '';
    setChave('');
  };
  const pedirFocoNoTitulo = (): void => setTrocaFoco((atual) => atual + 1);
  return { ...estado, aplicar, ir, aoRota, esquecerTela, pedirFocoNoTitulo };
}
