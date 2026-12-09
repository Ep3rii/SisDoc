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
  /**
   * Rastro sem dado pessoal: destinatário de encaminhamento ou `direta` na emissão direta (fatia 2); na busca de
   * emissões, só os nomes dos filtros usados, nunca os valores (fatia 9); na gravação única da DOF, só os nomes das
   * seções alteradas (fatia 10).
   */
  detalhes?: { destinatarioId?: string; direta?: boolean; filtros?: readonly string[]; secoes?: readonly string[] },
): Promise<void> {
  await cliente.query(
    `
    INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id, pessoa_id, ip, detalhes)
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
  `,
    [sessao.usuario.id, acao, entidade, entidadeId, pessoaId, ip, JSON.stringify(detalhes ?? {})],
  );
}
