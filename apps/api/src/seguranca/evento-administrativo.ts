import type { PoolClient } from 'pg';
import type { SessaoAutenticada } from './autenticacao';

/** Grava na auditoria um evento da administração (usuários e consulta/exportação da auditoria). */
export async function registrarEvento(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  acao: string,
  entidade: string,
  entidadeId: string | null,
  ip: string,
  campos: readonly string[] = [],
  /** Só nomes e contagens (fatia 9: os nomes dos filtros da auditoria e o total exportado), nunca valores. */
  extras: { filtros?: readonly string[]; linhas?: number } = {},
): Promise<void> {
  await cliente.query(
    `
    INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id, ip, detalhes)
    VALUES ($1, $2, $3, $4, $5, jsonb_build_object('campos', $6::text[]) || $7::jsonb)
  `,
    [sessao.usuario.id, acao, entidade, entidadeId, ip, campos, JSON.stringify(extras)],
  );
}
