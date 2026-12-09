import type { PoolClient } from 'pg';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import type { Falha } from './resultado-transacao';

/** Cliente da transação, sessão, IP e o alvo auditado: a emissão no download do PDF, o documento nas demais. */
export type AlvoRecusa = {
  cliente: PoolClient;
  sessao: SessaoAutenticada;
  ip: string;
  entidade: 'documento' | 'emissao';
  id: string;
};

/** Alvo das recusas auditadas no próprio documento. */
export function alvoNoDocumento(contexto: Pick<AlvoRecusa, 'cliente' | 'sessao' | 'ip'>, id: string): AlvoRecusa {
  const { cliente, sessao, ip } = contexto;
  return { cliente, sessao, ip, entidade: 'documento', id };
}

/**
 * Recusa esperada auditada no alvo e devolvida como resultado, para a auditoria ser gravada no commit; a ausência
 * vai sem pessoa, para não revelar a quem o alvo pertence. A ação fica como união de literais porque o teste das
 * frases de auditoria lê os códigos do tipo deste parâmetro.
 */
export async function recusarComAuditoria(
  alvo: AlvoRecusa,
  acao:
    | 'emissao_dof_chave_reutilizada'
    | 'emissao_dof_nao_encontrada'
    | 'emissao_dof_direta_sem_revisao'
    | 'emissao_dof_revisao_invalida'
    | 'emissao_dof_direta_encaminhada'
    | 'emissao_dof_fonte_ocupada'
    | 'emissao_dof_fonte_alterada'
    | 'emissao_dof_com_pendencias'
    | 'emissao_dof_fonte_invalida'
    | 'emissao_dof_bloqueada_sem_aprovacao'
    | 'copia_emissao_nao_encontrada'
    | 'copia_emissao_fonte_ocupada'
    | 'pdf_nao_encontrado'
    | 'pdf_indisponivel'
    | 'pdf_integridade_falhou'
    | 'cancelamento_emitido_nao_encontrado'
    | 'cancelamento_emitido_recusado',
  pessoaId: string | null,
  falha: Falha,
): Promise<{ falha: Falha }> {
  const { cliente, sessao, entidade, id, ip } = alvo;
  await auditarConsultaFuncional(cliente, sessao, acao, entidade, id, pessoaId, ip);
  return { falha };
}

/** Ação de recusa aceita por `recusarComAuditoria`, para quem monta a recusa antes de chamá-la. */
export type AcaoRecusa = Parameters<typeof recusarComAuditoria>[1];
