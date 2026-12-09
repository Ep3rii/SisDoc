import { type PaginaBuscaServidores, type TipoBuscaServidor } from '@sisdoc/contratos';

export type Props = { onErro: (erro: unknown) => void; onLimpar: () => void };

export type ProtecaoEdicao = { onPendente: (valor: boolean) => void; confirmarSaida: () => boolean };

/**
 * Sem tipo: 11 dígitos sem pontuação, que podem ser CPF ou matrícula 2 (a API procura pelos dois).
 * `termo` é o texto como o operador digitou, para continuar no campo depois da busca; fica só na
 * memória da aba (nunca em URL, título ou armazenamento do navegador).
 */
export type Consulta = { q: string; tipo?: TipoBuscaServidor; termo?: string };

/**
 * Memória da aba para a busca de servidores (fatia 6; FR-002; P1 aceita em 27/11/2026): o termo, a página de
 * resultados já lida e a linha de onde a ficha foi aberta. Vive só neste módulo — nunca em URL, título,
 * localStorage, sessionStorage ou history.state —, sobrevive a Voltar e Avançar e some no F5, no fim da sessão e
 * na troca de usuário. A pilha de cursores (UUIDs e números) é a única parte guardada no history.state.
 */
export type MemoriaBusca = {
  consulta: Consulta;
  /** Página lida para o cursor do topo da pilha; `null` enquanto não chegou. */
  pagina: PaginaBuscaServidores | null;
  lidoEm: Date | null;
  /** Pilha de cursores da página em memória (`[undefined, c1, …]`). */
  pilha: ReadonlyArray<string | undefined>;
  /** Vínculo da linha que abriu a ficha: recebe o foco ao voltar aos resultados. */
  focoVinculo: string | null;
  /** Posição de rolagem dos resultados, para voltar ao mesmo ponto da lista. */
  rolagem: number;
};

let memoria: MemoriaBusca | null = null;

export const memoriaBusca = {
  ler: (): MemoriaBusca | null => memoria,
  /** Nova busca: guarda só o termo; a página chega depois. */
  iniciar(consulta: Consulta) {
    memoria = { consulta, pagina: null, lidoEm: null, pilha: [undefined], focoVinculo: null, rolagem: 0 };
  },
  atualizar(parcial: Partial<Omit<MemoriaBusca, 'consulta'>>) {
    if (memoria) memoria = { ...memoria, ...parcial };
  },
  /** Fim da sessão, troca de usuário ou sessão expirada: nada da busca anterior sobra na aba. */
  limpar() {
    memoria = null;
  },
};

/** Chave do history.state com a pilha de cursores da busca (só identificadores). */
export const CHAVE_CURSORES = 'cursoresBusca';
const IDENTIFICADOR = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{1,20})$/i;

/** Lê a pilha de cursores do history.state, aceitando só UUIDs e números. */
export function cursoresDoHistorico(): string[] {
  const estado: unknown = window.history.state;
  if (!estado || typeof estado !== 'object' || !(CHAVE_CURSORES in estado)) return [];
  const lista = (estado as Record<string, unknown>)[CHAVE_CURSORES];
  return Array.isArray(lista)
    ? lista.filter((item): item is string => typeof item === 'string' && IDENTIFICADOR.test(item))
    : [];
}

/** Grava a pilha de cursores no history.state da entrada atual, sem mudar o endereço. */
export function gravarCursoresNoHistorico(pilha: ReadonlyArray<string | undefined>) {
  const cursores = pilha.filter((item): item is string => typeof item === 'string' && IDENTIFICADOR.test(item));
  const atual: unknown = window.history.state;
  const base = atual && typeof atual === 'object' ? (atual as Record<string, unknown>) : {};
  window.history.replaceState({ ...base, [CHAVE_CURSORES]: cursores }, '');
}
