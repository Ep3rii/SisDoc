// Limites de id para o filtro só por período da auditoria (research.md R9): sem índice em `em`, o período vira
// um intervalo da PK achado por busca binária, com 1 dia de folga, e o filtro exato por `em` fica na consulta.
import type { PoolClient } from 'pg';

/**
 * Primeiro `id` existente cujo evento tem `em >= limite`, pela busca binária na PK. Os ids crescem com o tempo
 * (`em` = início da transação); a folga de 1 dia aplicada pelo chamador cobre transações longas.
 */
async function primeiroIdDesde(cliente: PoolClient, limite: string, menor: bigint, maior: bigint): Promise<bigint> {
  let baixo = menor;
  let alto = maior + 1n;
  while (baixo < alto) {
    const meio = baixo + (alto - baixo) / 2n;
    const linha = (
      await cliente.query<{ ok: boolean }>(
        'SELECT em >= $2::timestamptz AS ok FROM seguranca.auditoria WHERE id >= $1 ORDER BY id LIMIT 1',
        [meio.toString(), limite],
      )
    ).rows[0];
    if (!linha || linha.ok) alto = meio;
    else baixo = meio + 1n;
  }
  return baixo;
}

/** Limites `[inicio, fim)` de id para o período, com 1 dia de folga de cada lado. */
export async function limitesDoPeriodo(
  cliente: PoolClient,
  de: string,
  ate: string,
): Promise<{ inicio: bigint; fim: bigint } | null> {
  const extremos = (
    await cliente.query<{ menor: string | null; maior: string | null; desde: string; antes: string }>(
      `
    SELECT min(id)::text AS menor, max(id)::text AS maior,
      ((($1::date)::timestamp AT TIME ZONE 'America/Sao_Paulo') - interval '1 day')::text AS desde,
      ((($2::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo') + interval '1 day')::text AS antes
    FROM seguranca.auditoria
  `,
      [de, ate],
    )
  ).rows[0];
  if (extremos.menor === null || extremos.maior === null) return null;
  const menor = BigInt(extremos.menor);
  const maior = BigInt(extremos.maior);
  return {
    inicio: await primeiroIdDesde(cliente, extremos.desde, menor, maior),
    fim: await primeiroIdDesde(cliente, extremos.antes, menor, maior),
  };
}
