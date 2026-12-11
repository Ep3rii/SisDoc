import { ServiceUnavailableException } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { transacao } from '../banco';
import type { RegistroEventos } from '../infraestrutura/registro-eventos';
import type { ArmazenamentoPdf } from './armazenamento-pdf';

type Solicitacao = {
  id: string;
  documento_id: string;
  solicitado_por: string;
  artefato_id: string | null;
  sha256_pdf: Buffer | null;
  status: 'pendente' | 'concluido';
};

/**
 * Processa uma solicitação de exclusão: reserva, trava o documento, remove o PDF e finaliza na mesma transação.
 * Sem solicitação reservável, devolve se ela já está concluída. Uma falha é registrada em transação separada (o
 * registro recebido já tem o contexto `Exclusao`) e devolve `false`; o worker tenta de novo no próximo ciclo.
 */
export async function processarSolicitacaoExclusao(
  banco: Pool,
  armazenamento: ArmazenamentoPdf | null,
  registro: RegistroEventos,
  id: string,
): Promise<boolean> {
  try {
    return await transacao(banco, async (cliente) => {
      const consulta = await cliente.query<Solicitacao>(
        'SELECT * FROM documentos.reservar_exclusao_pendente_admin($1)',
        [id],
      );
      const solicitacao = consulta.rows[0];
      if (!solicitacao) {
        const estado = await cliente.query<{ status: string }>(
          'SELECT status FROM documentos.consultar_exclusao_admin($1)',
          [id],
        );
        return estado.rows[0]?.status === 'concluido';
      }
      await cliente.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [solicitacao.documento_id]);

      let pdfRemovido = false;
      if (solicitacao.artefato_id) {
        if (!armazenamento || !solicitacao.sha256_pdf) {
          throw new ServiceUnavailableException('O diretório do PDF não está configurado.');
        }
        await armazenamento.remover(solicitacao.artefato_id, solicitacao.sha256_pdf.toString('hex'));
        pdfRemovido = true;
      }
      await cliente.query('SELECT documentos.finalizar_exclusao_documento_admin($1, $2)', [
        solicitacao.id,
        pdfRemovido,
      ]);
      return true;
    });
  } catch {
    try {
      await transacao(banco, async (cliente: PoolClient) => {
        await cliente.query('SELECT documentos.registrar_falha_exclusao_documento_admin($1)', [id]);
      });
    } catch {
      registro.erro('exclusao_falha_nao_registrada', { solicitacaoId: id });
    }
    return false;
  }
}
