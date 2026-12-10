import type { Pool, PoolClient } from 'pg';

type FalhaTransacao = { lancar: unknown; descartar?: Error };

/** Desfaz a transação aberta; se o ROLLBACK falhar, a conexão é descartada e as duas falhas sobem juntas. */
async function desfazerTransacao(cliente: PoolClient, erro: unknown): Promise<FalhaTransacao> {
  try {
    await cliente.query('ROLLBACK');
    return { lancar: erro };
  } catch (erroRollback) {
    return {
      lancar: new AggregateError([erro, erroRollback], 'Não foi possível reverter a transação.', {
        cause: erroRollback,
      }),
      descartar: new Error('Conexão descartada após falha ao reverter a transação.'),
    };
  }
}

/**
 * Executa trabalho em uma conexão e garante sua liberação, descartando-a se o estado transacional for incerto.
 * Falha no COMMIT não permite assumir que nada foi gravado; o chamador deve conferir antes de repetir a operação.
 */
export async function transacao<T>(banco: Pool, executar: (cliente: PoolClient) => Promise<T>): Promise<T> {
  const cliente = await banco.connect();
  let aberta = false;
  let commitIniciado = false;
  let erroLiberacao: Error | undefined;
  try {
    await cliente.query('BEGIN');
    aberta = true;
    const resultado = await executar(cliente);
    commitIniciado = true;
    await cliente.query('COMMIT');
    aberta = false;
    return resultado;
  } catch (erro) {
    if (commitIniciado) {
      erroLiberacao = new Error('Conexão descartada após falha ao confirmar a transação.');
      throw new Error('Não foi possível confirmar a transação; verifique o resultado antes de tentar novamente.', {
        cause: erro,
      });
    }
    if (!aberta) {
      erroLiberacao = new Error('Conexão descartada após falha ao iniciar a transação.');
      throw erro;
    }
    const falha = await desfazerTransacao(cliente, erro);
    erroLiberacao = falha.descartar;
    throw falha.lancar;
  } finally {
    cliente.release(erroLiberacao);
  }
}
