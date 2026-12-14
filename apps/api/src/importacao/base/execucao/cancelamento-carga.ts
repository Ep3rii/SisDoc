// Cancelamento seguro (spec 003, FR-044, R11): a API registra o pedido na carga; o processo filho o lê entre
// um lote e o seguinte e para ali. O efeito aparece na situação da carga em até 1 minuto (SC-006).
import type { ClienteSql } from '../preparo/escritor-preparo';

/** Lançado pela tarefa quando encontra o pedido de cancelamento entre dois lotes. */
export class CancelamentoPedido extends Error {
  constructor() {
    super('Cancelamento pedido pelo administrador.');
  }
}

type LinhaSituacao = { rows: { situacao: string }[] };

/** Registra o pedido (quem e quando) se a carga estiver conferindo ou gravando; devolve a situação atual. */
export async function pedirCancelamento(
  cliente: ClienteSql,
  cargaId: string,
  usuarioId: string,
): Promise<string | null> {
  const pedido = (await cliente.query(
    `UPDATE importacao.carga
        SET cancelamento_pedido_em = coalesce(cancelamento_pedido_em, now()),
            cancelado_por = coalesce(cancelado_por, $2)
      WHERE id = $1 AND situacao IN ('conferindo', 'gravando')
      RETURNING situacao`,
    [cargaId, usuarioId],
  )) as LinhaSituacao;
  return pedido.rows[0]?.situacao ?? null;
}

/** Lança `CancelamentoPedido` se houver pedido registrado para a carga. */
export async function conferirCancelamento(cliente: ClienteSql, cargaId: string): Promise<void> {
  const resultado = (await cliente.query(
    'SELECT 1 FROM importacao.carga WHERE id = $1 AND cancelamento_pedido_em IS NOT NULL',
    [cargaId],
  )) as { rows: unknown[] };
  if (resultado.rows.length > 0) throw new CancelamentoPedido();
}
