import { resultadoTransicaoDtcSchema, type DevolverDtc, type ResultadoTransicaoDtc } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import type { EscritaDof } from '../escrita-dof';
import { revisaoRecusada } from '../rascunhos/guardas-rascunho';
import type { Falha, Tentativa } from '../resultado-transacao';
import type { ContextoOperacaoDtc, DependenciasDtc } from './dependencias-dtc';
import { falhaDtc } from './recusas-dtc';
import { regraEncaminhamento } from './regras-dtc';

/** Quem devolve, por quê e de qual documento. */
type DevolucaoConferidaDtc = { documentoId: string; usuarioId: string; motivo: string };

async function recusarConferidaNaoEncontrada(contexto: ContextoOperacaoDtc, id: string): Promise<{ falha: Falha }> {
  const { cliente, sessao, ip } = contexto;
  await auditarConsultaFuncional(cliente, sessao, 'conferido_dtc_nao_encontrado', 'documento', id, null, ip);
  return falhaDtc('nao_encontrado', 'DTC conferida não encontrada.');
}

/** Registra a devolução ligada à conferência da revisão atual; devolve o id para encerrar o encaminhamento. */
async function inserirDevolucaoConferida(
  cliente: PoolClient,
  escrita: EscritaDof,
  devolucao: DevolucaoConferidaDtc,
  revisao: number,
): Promise<string> {
  const { documentoId, usuarioId, motivo } = devolucao;
  const conferencia = await cliente.query<{ id: string }>(
    `
        SELECT id FROM documentos.conferencia_dtc WHERE documento_id = $1 AND revisao_documento = $2
      `,
    [documentoId, revisao],
  );
  if (!conferencia.rows[0]) throw new Error('DTC conferida sem registro correspondente.');
  const devolucaoId = randomUUID();
  await cliente.query(
    `
        INSERT INTO documentos.devolucao_conferido_dtc (id, documento_id, conferencia_id, devolvido_por, motivo_cifrado)
        VALUES ($1, $2, $3, $4, $5)
      `,
    [
      devolucaoId,
      documentoId,
      conferencia.rows[0].id,
      usuarioId,
      escrita.cifrar('devolucao_conferido_dtc', devolucaoId, 'motivo_cifrado', motivo),
    ],
  );
  return devolucaoId;
}

/** Volta o documento a rascunho limpando a conferência atual (o histórico fica em conferencia_dtc). */
async function voltarParaRascunho(
  cliente: PoolClient,
  devolucao: DevolucaoConferidaDtc,
  revisao: number,
): Promise<number> {
  const atualizado = await cliente.query<{ revisao: number }>(
    `
        UPDATE documentos.documento SET status = 'rascunho', conferido_por = NULL, conferido_em = NULL,
          atualizado_por = $2, atualizado_em = now(), revisao = revisao + 1
        WHERE id = $1 AND status = 'conferido' AND revisao = $3
        RETURNING revisao
      `,
    [devolucao.documentoId, devolucao.usuarioId, revisao],
  );
  if (!atualizado.rows[0]) throw new Error('A devolução da DTC conferida não pôde ser registrada.');
  return atualizado.rows[0].revisao;
}

/** A devolução da DTC conferida encerra o encaminhamento, com o mesmo motivo e a data da devolução, como na DOF. */
async function encerrarEncaminhamentoNaDevolucao(
  cliente: PoolClient,
  escrita: EscritaDof,
  devolucao: DevolucaoConferidaDtc,
  encaminhamentoId: string,
  devolucaoId: string,
): Promise<void> {
  await cliente.query(
    `
          UPDATE documentos.encaminhamento_dof SET recolhido_por = $2,
            recolhido_em = (SELECT devolvido_em FROM documentos.devolucao_conferido_dtc WHERE id = $3),
            motivo_cifrado = $4 WHERE id = $1 AND recolhido_em IS NULL
        `,
    [
      encaminhamentoId,
      devolucao.usuarioId,
      devolucaoId,
      escrita.cifrar('encaminhamento_dof', encaminhamentoId, 'motivo_cifrado', devolucao.motivo),
    ],
  );
}

/** Devolve conferido a rascunho com motivo cifrado, limpando conferência atual sem apagar seu histórico. */
export async function devolverConferidaDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  dados: DevolverDtc,
): Promise<Tentativa<ResultadoTransicaoDtc>> {
  const { cliente, sessao, ip } = contexto;
  const linha = await dependencias.consulta.linha(cliente, sessao, id, {
    estados: ['conferido'],
    bloquear: 'alteracao',
  });
  if (!linha) return recusarConferidaNaoEncontrada(contexto, id);
  // Com encaminhamento aberto, só o destinatário devolve (é ele quem encerra o encaminhamento no banco).
  if (regraEncaminhamento(sessao, linha) !== 'livre') return recusarConferidaNaoEncontrada(contexto, id);
  if (revisaoRecusada(linha, dados.revisao)) {
    return falhaDtc('conflito', 'A revisão da DTC mudou. Reabra a lista de conferidos.');
  }
  const devolucao = { documentoId: id, usuarioId: sessao.usuario.id, motivo: dados.motivo };
  const devolucaoId = await inserirDevolucaoConferida(cliente, dependencias.escrita, devolucao, linha.revisao);
  const revisao = await voltarParaRascunho(cliente, devolucao, linha.revisao);
  if (linha.encaminhamento_id) {
    await encerrarEncaminhamentoNaDevolucao(
      cliente,
      dependencias.escrita,
      devolucao,
      linha.encaminhamento_id,
      devolucaoId,
    );
  }
  await auditarConsultaFuncional(cliente, sessao, 'dtc_conferida_devolvida', 'documento', id, linha.pessoa_id, ip);
  return { valor: resultadoTransicaoDtcSchema.parse({ documentoId: id, revisao, status: 'rascunho' }) };
}
