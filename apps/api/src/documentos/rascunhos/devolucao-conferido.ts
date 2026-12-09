import {
  resultadoDevolucaoConferidoDofSchema,
  type DevolverConferidoDof,
  type ResultadoDevolucaoConferidoDof,
} from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { transacao } from '../../banco';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import type { EscritaDof } from '../escrita-dof';
import { concluir, type Tentativa } from '../resultado-transacao';
import type { DependenciasRascunho, OperacaoRascunho } from './dependencias-rascunho';
import { auditarDocumento, revisaoRecusada } from './guardas-rascunho';

/** Devolução da DOF conferida: o mesmo motivo vai cifrado ao registro da devolução e ao encaminhamento ativo. */
type Devolucao = { devolucaoId: string; usuarioId: string; motivo: DevolverConferidoDof['motivo'] };

async function buscarConferenciaDaRevisao(cliente: PoolClient, id: string, revisao: number): Promise<string> {
  const conferencia = await cliente.query<{ id: string }>(
    `
        SELECT id FROM documentos.conferencia_dof WHERE documento_id = $1 AND revisao_documento = $2
      `,
    [id, revisao],
  );
  if (!conferencia.rows[0]) throw new Error('DOF conferida sem registro correspondente.');
  return conferencia.rows[0].id;
}

async function registrarDevolucaoConferido(
  cliente: PoolClient,
  escrita: EscritaDof,
  id: string,
  conferenciaId: string,
  devolucao: Devolucao,
): Promise<void> {
  const { devolucaoId, usuarioId, motivo } = devolucao;
  await cliente.query(
    `
        INSERT INTO documentos.devolucao_conferido_dof
          (id, documento_id, conferencia_id, devolvido_por, motivo_cifrado)
        VALUES ($1, $2, $3, $4, $5)
      `,
    [
      devolucaoId,
      id,
      conferenciaId,
      usuarioId,
      escrita.cifrar('devolucao_conferido_dof', devolucaoId, 'motivo_cifrado', motivo),
    ],
  );
}

/** Volta o documento a rascunho e devolve a nova revisão com a data gravada na devolução. */
async function voltarConferidoParaRascunho(
  cliente: PoolClient,
  id: string,
  revisao: number,
  devolucao: Devolucao,
): Promise<{ revisao: number; devolvido_em: Date }> {
  const atualizado = await cliente.query<{ revisao: number; devolvido_em: Date }>(
    `
        UPDATE documentos.documento SET status = 'rascunho', conferido_por = NULL, conferido_em = NULL,
          atualizado_por = $2, atualizado_em = now(), revisao = revisao + 1
        WHERE id = $1 AND status = 'conferido' AND revisao = $3
        RETURNING revisao, (SELECT devolvido_em FROM documentos.devolucao_conferido_dof WHERE id = $4) AS devolvido_em
      `,
    [id, devolucao.usuarioId, revisao, devolucao.devolucaoId],
  );
  if (!atualizado.rows[0]) throw new Error('A devolução da DOF conferida não pôde ser registrada.');
  return atualizado.rows[0];
}

/** Se a DOF conferida estava encaminhada, o encaminhamento termina no mesmo instante da devolução. */
async function encerrarEncaminhamentoNaDevolucao(
  dependencias: DependenciasRascunho,
  cliente: PoolClient,
  id: string,
  devolucao: Devolucao,
): Promise<void> {
  const encaminhamento = await dependencias.consulta.encaminhamento(cliente, id);
  if (!encaminhamento) return;
  await cliente.query(
    `
          UPDATE documentos.encaminhamento_dof SET recolhido_por = $2,
            recolhido_em = (SELECT devolvido_em FROM documentos.devolucao_conferido_dof WHERE id = $3),
            motivo_cifrado = $4 WHERE id = $1 AND recolhido_em IS NULL
        `,
    [
      encaminhamento.id,
      devolucao.usuarioId,
      devolucao.devolucaoId,
      dependencias.escrita.cifrar('encaminhamento_dof', encaminhamento.id, 'motivo_cifrado', devolucao.motivo),
    ],
  );
}

async function falhaRevisaoDevolucao(
  operacao: OperacaoRascunho,
  pessoaId: string,
): Promise<Tentativa<ResultadoDevolucaoConferidoDof>> {
  await auditarDocumento(operacao, 'devolucao_conferido_dof_revisao_invalida', pessoaId);
  return {
    falha: {
      tipo: 'conflito',
      mensagem: 'A revisão da DOF mudou ou atingiu o limite. Reabra a lista antes de devolver.',
    },
  };
}

/** Retorna DOF conferida a rascunho mediante revisão e motivo, preservando registro histórico. */
export async function devolverConferido(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  dados: DevolverConferidoDof,
): Promise<ResultadoDevolucaoConferidoDof> {
  const tentativa = await transacao<Tentativa<ResultadoDevolucaoConferidoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('receber_encaminhamento'));
    const operacao = { cliente, sessao, ip, id };
    // Fatia 3 (R14): além do autor e do destinatário, qualquer coordenador ativo devolve a DOF conferida pelo
    // próprio autor sem encaminhamento aberto (o banco aceita desde validar_devolucao_conferido_dof da fatia 3).
    const linha = await dependencias.consulta.linha(
      cliente,
      id,
      sessao.usuario.id,
      'alteracao',
      true,
      'conferido',
      false,
      true,
    );
    if (!linha) {
      await auditarDocumento(operacao, 'conferido_dof_nao_encontrado', null);
      return { falha: { tipo: 'nao_encontrado', mensagem: 'DOF conferida não encontrada.' } };
    }
    if (revisaoRecusada(linha, dados.revisao)) return falhaRevisaoDevolucao(operacao, linha.pessoa_id);
    const conferenciaId = await buscarConferenciaDaRevisao(cliente, id, linha.revisao);
    const devolucao = { devolucaoId: randomUUID(), usuarioId: sessao.usuario.id, motivo: dados.motivo };
    await registrarDevolucaoConferido(cliente, dependencias.escrita, id, conferenciaId, devolucao);
    const atualizado = await voltarConferidoParaRascunho(cliente, id, linha.revisao, devolucao);
    await encerrarEncaminhamentoNaDevolucao(dependencias, cliente, id, devolucao);
    await auditarDocumento(operacao, 'dof_conferida_devolvida', linha.pessoa_id);
    return {
      valor: resultadoDevolucaoConferidoDofSchema.parse({
        documentoId: id,
        revisao: atualizado.revisao,
        status: 'rascunho',
        devolvidoEm: atualizado.devolvido_em.toISOString(),
      }),
    };
  });
  return concluir(tentativa);
}
