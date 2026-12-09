import type { PoolClient } from 'pg';
import type { SessaoAutenticada } from '../seguranca/autenticacao';

/** Frase única da recusa da leitura do motivo da devolução (contracts/dtc-encaminhamento-e-devolucao.md §1-§2). */
export const MENSAGEM_SO_PARTICIPANTES = 'Só quem participa do documento vê o motivo da devolução.';

/**
 * Regra de participante (R6; FR-021): a sessão é o autor, quem devolveu, quem conferiu ou, num encaminhamento
 * (atual ou encerrado), quem encaminhou, o destinatário ou quem o encerrou. O admin nunca é participante (P4),
 * mesmo que algum registro antigo o cite. Vale igual para DOF e DTC; lê só identificadores, nada é decifrado.
 */
export async function participaDoDocumento(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  documentoId: string,
): Promise<boolean> {
  if (sessao.usuario.papel === 'admin') return false;
  const consulta = await cliente.query<{ participa: boolean }>(
    `
    SELECT EXISTS (SELECT 1 FROM documentos.documento d WHERE d.id = $1 AND d.criado_por = $2)
      OR EXISTS (SELECT 1 FROM documentos.devolucao_conferido_dof x WHERE x.documento_id = $1 AND x.devolvido_por = $2)
      OR EXISTS (SELECT 1 FROM documentos.devolucao_conferido_dtc x WHERE x.documento_id = $1 AND x.devolvido_por = $2)
      OR EXISTS (SELECT 1 FROM documentos.conferencia_dof c WHERE c.documento_id = $1 AND c.conferido_por = $2)
      OR EXISTS (SELECT 1 FROM documentos.conferencia_dtc c WHERE c.documento_id = $1 AND c.conferido_por = $2)
      OR EXISTS (SELECT 1 FROM documentos.encaminhamento_dof e WHERE e.documento_id = $1
        AND $2 IN (e.encaminhado_por, e.destinatario_id, e.recolhido_por)) AS participa
  `,
    [documentoId, sessao.usuario.id],
  );
  return consulta.rows[0]?.participa === true;
}
