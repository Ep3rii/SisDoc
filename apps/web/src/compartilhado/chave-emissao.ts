/** Chave de idempotência da emissão guardada pelo assistente, com a revisão a que pertence. */
export type ChaveEmissaoRevisao = { revisao: number; valor: string };

/**
 * A chave de idempotência só muda com a revisão: repetir a emissão da mesma revisão reaproveita a chave e não gera
 * número duplicado; outra revisão ganha chave nova.
 */
export function chaveDaRevisao(chave: { current: ChaveEmissaoRevisao | null }, revisao: number): string {
  if (chave.current?.revisao !== revisao) chave.current = { revisao, valor: crypto.randomUUID() };
  return chave.current.valor;
}
