import type { PoolClient } from 'pg';
import type { SessaoAutenticada } from './autenticacao';

export async function auditarConsultaFuncional(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  acao: string,
  entidade: string,
  entidadeId: string | null,
  pessoaId: string | null,
  ip: string,
  /** Rastro sem dado pessoal: destinatário de encaminhamento ou `direta` na emissão direta (fatia 2). */
  detalhes?: { destinatarioId?: string; direta?: boolean },
): Promise<void> {
  await cliente.query(`
    INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id, pessoa_id, ip, detalhes)
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
  `, [sessao.usuario.id, acao, entidade, entidadeId, pessoaId, ip, JSON.stringify(detalhes ?? {})]);
}
