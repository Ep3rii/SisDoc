import { randomUUID } from 'node:crypto';
import { DatabaseError, type PoolClient } from 'pg';

/** Maior valor da coluna `revisao` (integer do PostgreSQL): uma revisão neste teto não pode mais avançar. */
export const REVISAO_MAXIMA = 2147483647;

/**
 * Trava o coordenador destinatário sem espera, isolado num savepoint para que o erro de lock não aborte a
 * transação inteira. Devolve `'ocupado'` quando outro processo segura o lock (55P03); qualquer outro erro sobe.
 * O nome do savepoint vem de quem chama porque DOF e DTC usam nomes próprios.
 */
export async function bloquearCoordenadorDestinatario(
  cliente: PoolClient,
  nomeSavepoint: 'destinatario_encaminhamento' | 'destinatario_encaminhamento_dtc',
  destinatarioId: string,
): Promise<{ id: string } | undefined | 'ocupado'> {
  await cliente.query(`SAVEPOINT ${nomeSavepoint}`);
  try {
    const consulta = await cliente.query<{ id: string }>(
      `
          SELECT id FROM seguranca.usuario WHERE id = $1 AND ativo AND papel = 'coordenador' FOR UPDATE NOWAIT
        `,
      [destinatarioId],
    );
    await cliente.query(`RELEASE SAVEPOINT ${nomeSavepoint}`);
    return consulta.rows[0];
  } catch (erro) {
    await cliente.query(`ROLLBACK TO SAVEPOINT ${nomeSavepoint}`);
    await cliente.query(`RELEASE SAVEPOINT ${nomeSavepoint}`);
    if (erro instanceof DatabaseError && erro.code === '55P03') return 'ocupado';
    throw erro;
  }
}

/** Abre o encaminhamento do documento para o destinatário já travado. */
export async function registrarEncaminhamento(
  cliente: PoolClient,
  documentoId: string,
  autorId: string,
  destinatarioId: string,
): Promise<void> {
  await cliente.query(
    `
        INSERT INTO documentos.encaminhamento_dof (id, documento_id, encaminhado_por, destinatario_id)
        VALUES ($1, $2, $3, $4)
      `,
    [randomUUID(), documentoId, autorId, destinatarioId],
  );
}

/**
 * Encerra o encaminhamento com o motivo já cifrado por quem chama (recolhimento ou devolução). Devolve as linhas
 * atingidas, para quem precisa confirmar o encerramento, e a data gravada, que a devolução da DOF responde.
 */
export async function encerrarEncaminhamento(
  cliente: PoolClient,
  encaminhamentoId: string,
  usuarioId: string,
  motivoCifrado: Buffer,
): Promise<{ encerrados: number | null; recolhidoEm: Date | undefined }> {
  const encerrado = await cliente.query<{ recolhido_em: Date }>(
    `
        UPDATE documentos.encaminhamento_dof
        SET recolhido_por = $1, recolhido_em = now(), motivo_cifrado = $2
        WHERE id = $3 RETURNING recolhido_em
      `,
    [usuarioId, motivoCifrado, encaminhamentoId],
  );
  return { encerrados: encerrado.rowCount, recolhidoEm: encerrado.rows[0]?.recolhido_em };
}

/** Registra autor e data da alteração e avança a revisão do documento, sem reler o resultado. */
export async function marcarRevisaoDocumento(cliente: PoolClient, usuarioId: string, id: string): Promise<void> {
  await cliente.query(
    `
        UPDATE documentos.documento SET atualizado_por = $1, atualizado_em = now(), revisao = revisao + 1 WHERE id = $2
      `,
    [usuarioId, id],
  );
}
