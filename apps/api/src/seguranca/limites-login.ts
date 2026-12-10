// Limites de tentativas de login por IP e por matrícula (seguranca.limite_login).
// Funções que recebem o cliente da transação e a chave HMAC; quem orquestra é a autenticação.
import { createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';

export type LimiteLogin = { escopo: 'ip' | 'matricula'; hash: Buffer; maximo: number };

function hashLimite(chaveHmac: Buffer, escopo: LimiteLogin['escopo'], valor: string): Buffer {
  return createHmac('sha256', chaveHmac).update(`sisdoc/limite/${escopo}/v1\0`, 'utf8').update(valor, 'utf8').digest();
}

/** Trava a linha do limite e reinicia a janela vencida; devolve se o limite está esgotado. */
async function limiteEsgotado(cliente: PoolClient, limite: LimiteLogin): Promise<boolean> {
  await cliente.query(
    'INSERT INTO seguranca.limite_login (escopo, identificador_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [limite.escopo, limite.hash],
  );
  const resultado = await cliente.query<{
    falhas: number;
    bloqueado: boolean;
    janela_expirada: boolean;
    bloqueio_expirado: boolean;
  }>(
    `
        SELECT falhas, COALESCE(bloqueado_ate > now(), false) AS bloqueado,
          janela_inicio <= now() - interval '15 minutes' AS janela_expirada,
          COALESCE(bloqueado_ate <= now(), false) AS bloqueio_expirado
        FROM seguranca.limite_login WHERE escopo = $1 AND identificador_hash = $2 FOR UPDATE
      `,
    [limite.escopo, limite.hash],
  );
  const estado = resultado.rows[0];
  if (!estado.bloqueado && (estado.janela_expirada || estado.bloqueio_expirado)) {
    await cliente.query(
      `
          UPDATE seguranca.limite_login SET falhas = 0, janela_inicio = now(), bloqueado_ate = NULL
          WHERE escopo = $1 AND identificador_hash = $2
        `,
      [limite.escopo, limite.hash],
    );
    return false;
  }
  return estado.bloqueado || estado.falhas >= limite.maximo;
}

/**
 * Limites da tentativa, na ordem [ip, matrícula]: a ordem fixa dos FOR UPDATE evita deadlock entre
 * tentativas simultâneas, e o segundo é sempre o da matrícula (zerado no sucesso).
 */
export async function prepararLimites(
  cliente: PoolClient,
  chaveHmac: Buffer,
  matricula: string,
  ip: string,
): Promise<{ limites: LimiteLogin[]; bloqueado: boolean }> {
  const normalizada = (await cliente.query<{ valor: string }>('SELECT upper(btrim($1::text)) AS valor', [matricula]))
    .rows[0].valor;
  const limites: LimiteLogin[] = [
    { escopo: 'ip', hash: hashLimite(chaveHmac, 'ip', ip), maximo: 20 },
    { escopo: 'matricula', hash: hashLimite(chaveHmac, 'matricula', normalizada), maximo: 5 },
  ];
  let bloqueado = false;
  for (const limite of limites) {
    if (await limiteEsgotado(cliente, limite)) bloqueado = true;
  }
  return { limites, bloqueado };
}

export async function falharLimites(cliente: PoolClient, limites: LimiteLogin[]): Promise<void> {
  for (const limite of limites) {
    await cliente.query(
      `
        UPDATE seguranca.limite_login
        SET falhas = falhas + 1,
          bloqueado_ate = CASE WHEN falhas + 1 >= $3 THEN now() + interval '15 minutes' ELSE bloqueado_ate END
        WHERE escopo = $1 AND identificador_hash = $2
      `,
      [limite.escopo, limite.hash, limite.maximo],
    );
  }
}

export async function zerarLimiteMatricula(cliente: PoolClient, limite: LimiteLogin): Promise<void> {
  await cliente.query(
    `
        UPDATE seguranca.limite_login SET falhas = 0, janela_inicio = now(), bloqueado_ate = NULL
        WHERE escopo = 'matricula' AND identificador_hash = $1
      `,
    [limite.hash],
  );
}
