import type { RefObject } from 'react';
import { hashRota, lerRota, UUID, type Rota } from './rotas';
import type { EstadoHistorico, ModoRota } from './tipos-aplicacao';

/** Chave do history.state com a posição da entrada na pilha desta aba (só um número). */
const CHAVE_INDICE = 'indiceSisdoc';

/** O history.state (ou o estado dado) como registro; nulo quando não é objeto. */
export function estadoDoHistorico(estado: unknown = window.history.state): EstadoHistorico | null {
  return estado && typeof estado === 'object' ? (estado as EstadoHistorico) : null;
}

/** UUID guardado no history.state da entrada atual (pessoa da DOF ou DTC nova); nada além de identificadores. */
export function uuidDoHistorico(chave: string): string | undefined {
  const valor = estadoDoHistorico()?.[chave];
  return typeof valor === 'string' && UUID.test(valor) ? valor : undefined;
}

/** Seleção da fila de emissão (fatia 11) guardada no history.state da entrada: só UUIDs, no máximo 200. */
export function filaDoHistorico(): string[] {
  const valor = estadoDoHistorico()?.filaEmissao;
  if (!Array.isArray(valor)) return [];
  return valor.filter((id): id is string => typeof id === 'string' && UUID.test(id)).slice(0, 200);
}

/** Posição da entrada atual na pilha, gravada por `aplicar`; ausente numa entrada criada por hash digitado. */
export function indiceDoHistorico(): number | undefined {
  const valor = estadoDoHistorico()?.[CHAVE_INDICE];
  return typeof valor === 'number' && Number.isInteger(valor) ? valor : undefined;
}

/**
 * Estado da entrada com a posição na pilha, preservando o resto (pessoaNova, cursoresBusca). Sem estado, só o índice:
 * o `?? null` impede o padrão de `estadoDoHistorico` de copiar as chaves da entrada atual para a nova.
 */
export function comIndice(estado: unknown, indice: number): EstadoHistorico {
  return { ...(estadoDoHistorico(estado ?? null) ?? {}), [CHAVE_INDICE]: indice };
}

/** Rota do endereço atual; o caminho antigo sem hash (`/rascunhos`) também vale. */
export function rotaDoEndereco(): Rota {
  return lerRota(window.location.hash || `#${window.location.pathname}`);
}

/** Lê o endereço atual (início, login, hashchange): forma canônica por replaceState, sem parâmetro desconhecido. */
export function lerEndereco(): Rota {
  const destino = rotaDoEndereco();
  const canonico = hashRota(destino);
  if (window.location.pathname !== '/' || window.location.hash !== canonico) {
    window.history.replaceState(estadoDoHistorico(), '', `/${canonico}`);
  }
  return destino;
}

/**
 * Grava a entrada na pilha desta aba e atualiza a posição aplicada: `push` cria a seguinte, `replace` troca a atual e
 * `externa` adota a posição gravada na entrada (Voltar, Avançar, F5) ou, no hash digitado, a seguinte à atual.
 */
export function gravarNoHistorico(
  hash: string,
  modo: ModoRota,
  estado: EstadoHistorico | undefined,
  indiceAplicado: RefObject<number>,
): void {
  if (modo === 'push') {
    indiceAplicado.current += 1;
    window.history.pushState(comIndice(estado, indiceAplicado.current), '', hash);
    return;
  }
  if (modo === 'replace') {
    window.history.replaceState(comIndice(estado ?? window.history.state, indiceAplicado.current), '', hash);
    return;
  }
  const indice = indiceDoHistorico();
  if (indice !== undefined) {
    indiceAplicado.current = indice;
    return;
  }
  indiceAplicado.current += 1;
  window.history.replaceState(comIndice(window.history.state, indiceAplicado.current), '', hash);
}
