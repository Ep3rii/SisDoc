// SQL de importacao.pull_estado (linha única, id = 1) e da auditoria do pull.
import type { ModoPull } from '@sisdoc/contratos';
import type { Pool, PoolClient } from 'pg';
import { LIMITE_FALHAS_DISJUNTOR } from './situacao-pull';

export type LinhaEstado = {
  cursor: string | null;
  ultimo_sucesso_em: Date | null;
  proximo_previsto_em: Date | null;
  falhas_consecutivas: number;
  suspenso_ate: Date | null;
  ultima_tentativa_em: Date | null;
  ultimo_resultado: string | null;
  ultima_carga_id: string | null;
};

export type SucessoPull = {
  cursorFinal: string | null;
  agora: Date;
  proximoPrevisto: Date;
  resumo: string;
  cargaId: string | null;
};

export type FalhaPull = {
  agora: Date;
  pausaDisjuntorMinutos: number;
  motivo: string;
  proximoPrevisto: Date;
};

const COLUNAS_ESTADO = `cursor, ultimo_sucesso_em, proximo_previsto_em, falhas_consecutivas, suspenso_ate,
  ultima_tentativa_em, ultimo_resultado, ultima_carga_id`;

/** Cria a linha se faltar e a lê; `bloquear` trava a linha até o fim da transação. */
export async function lerEstadoPull(cliente: PoolClient, bloquear = false): Promise<LinhaEstado> {
  await cliente.query('INSERT INTO importacao.pull_estado (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
  const resultado = await cliente.query<LinhaEstado>(
    `SELECT ${COLUNAS_ESTADO} FROM importacao.pull_estado WHERE id = 1${bloquear ? ' FOR UPDATE' : ''}`,
  );
  return resultado.rows[0];
}

export async function registrarTentativa(cliente: PoolClient, inicio: Date): Promise<void> {
  await cliente.query('UPDATE importacao.pull_estado SET ultima_tentativa_em = $1 WHERE id = 1', [inicio]);
}

export async function definirProximoPrevisto(banco: Pool, proximoPrevisto: Date): Promise<void> {
  await banco.query('UPDATE importacao.pull_estado SET proximo_previsto_em = $1 WHERE id = 1', [proximoPrevisto]);
}

export async function registrarSucessoPull(conexao: PoolClient, sucesso: SucessoPull): Promise<void> {
  await conexao.query(
    `UPDATE importacao.pull_estado SET cursor = $1, ultimo_sucesso_em = $2, proximo_previsto_em = $3,
            falhas_consecutivas = 0, suspenso_ate = NULL, ultimo_resultado = $4, ultima_carga_id = COALESCE($5, ultima_carga_id)
          WHERE id = 1`,
    [sucesso.cursorFinal, sucesso.agora, sucesso.proximoPrevisto, sucesso.resumo, sucesso.cargaId],
  );
}

/** Conta a falha e, ao atingir o limite, abre o disjuntor pela pausa configurada. */
export async function registrarFalhaPull(banco: Pool, falha: FalhaPull): Promise<void> {
  await banco.query(
    `UPDATE importacao.pull_estado SET falhas_consecutivas = falhas_consecutivas + 1,
          suspenso_ate = CASE WHEN falhas_consecutivas + 1 >= $1 THEN $2::timestamptz + make_interval(mins => $3) ELSE suspenso_ate END,
          ultimo_resultado = $4, proximo_previsto_em = $5
        WHERE id = 1`,
    [
      LIMITE_FALHAS_DISJUNTOR,
      falha.agora,
      falha.pausaDisjuntorMinutos,
      falha.motivo.slice(0, 300),
      falha.proximoPrevisto,
    ],
  );
}

export async function auditarPullSolicitado(
  cliente: PoolClient,
  usuarioId: string,
  ip: string,
  modo: ModoPull,
): Promise<void> {
  await cliente.query(
    `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, ip, detalhes)
        VALUES ($1, 'pull_solicitado', 'pull', $2, $3::jsonb)`,
    [usuarioId, ip, JSON.stringify({ modo })],
  );
}

export async function auditarPullConcluido(
  conexao: PoolClient,
  usuarioId: string | null,
  cargaId: string | null,
  detalhes: { modo: ModoPull; itens: number; agendado: boolean },
): Promise<void> {
  await conexao.query(
    `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id, detalhes)
          VALUES ($1, 'pull_concluido', 'carga', $2, $3::jsonb)`,
    [usuarioId, cargaId, JSON.stringify(detalhes)],
  );
}

export async function auditarPullFalhou(banco: Pool, usuarioId: string | null, modo: ModoPull): Promise<void> {
  await banco.query(
    `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, detalhes)
        VALUES ($1, 'pull_falhou', 'pull', $2::jsonb)`,
    [usuarioId, JSON.stringify({ modo, agendado: usuarioId === null })],
  );
}
