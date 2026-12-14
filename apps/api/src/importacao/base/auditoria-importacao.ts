// Auditoria da importação da base (spec 003, FR-063): ação, carga e números; nunca nome de arquivo do usuário
// nem valor de linha.
import type { ClienteSql } from './preparo/escritor-preparo';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';

export const acaoImportacao = {
  enviada: 'importacao_enviada',
  recusada: 'importacao_recusada',
  consultadas: 'importacoes_consultadas',
  cancelada: 'importacao_cancelada',
  descartada: 'importacao_descartada',
} as const;

export type DetalhesAuditoria = Readonly<Record<string, string | number | boolean>>;

export async function auditarImportacao(
  cliente: ClienteSql,
  quem: { sessao: SessaoAutenticada; ip: string },
  acao:
    | 'importacao_enviada'
    | 'importacao_recusada'
    | 'importacoes_consultadas'
    | 'importacao_cancelada'
    | 'importacao_descartada',
  cargaId: string | null,
  detalhes: DetalhesAuditoria,
): Promise<void> {
  await cliente.query(
    `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, entidade_id, ip, detalhes)
     VALUES ($1, $2, 'carga', $3, $4, $5::jsonb)`,
    [quem.sessao.usuario.id, acao, cargaId, quem.ip, JSON.stringify(detalhes)],
  );
}
