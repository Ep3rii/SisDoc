import {
  resultadoDevolucaoDofSchema,
  type DevolverRascunhoDof,
  type EncaminharRascunhoDof,
  type RascunhoDof,
  type RecolherRascunhoDof,
  type ResultadoDevolucaoDof,
} from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { transacao } from '../../banco';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import {
  bloquearCoordenadorDestinatario,
  encerrarEncaminhamento,
  marcarRevisaoDocumento,
  registrarEncaminhamento,
} from '../encaminhamento-documento';
import { concluir, type Tentativa } from '../resultado-transacao';
import type { DependenciasRascunho } from './dependencias-rascunho';
import { relerRascunhoDoAutor } from './gravacao-secoes';
import {
  auditarDocumento,
  falhaRascunhoNaoEncontrado,
  falhaRevisaoRascunho,
  revisaoRecusada,
} from './guardas-rascunho';

/** Só o autor encaminha; conferido antes de travar o destinatário, sem lock no documento. */
async function verificarAutoriaEncaminhamento(cliente: PoolClient, id: string, usuarioId: string): Promise<boolean> {
  const proprio = await cliente.query(
    `
        SELECT 1 FROM documentos.documento
        WHERE id = $1 AND criado_por = $2 AND tipo = 'DOF' AND status = 'rascunho'
      `,
    [id, usuarioId],
  );
  return proprio.rowCount === 1;
}

/** Bloqueia coordenador ativo sem espera e registra encaminhamento após revalidar autoria e revisão. */
export async function encaminharRascunho(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  dados: EncaminharRascunhoDof,
): Promise<RascunhoDof> {
  const tentativa = await transacao<Tentativa<RascunhoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
    const operacao = { cliente, sessao, ip, id };
    const usuarioId = sessao.usuario.id;
    if (!(await verificarAutoriaEncaminhamento(cliente, id, usuarioId))) return falhaRascunhoNaoEncontrado(operacao);
    if (dados.destinatarioId === usuarioId) {
      return { falha: { tipo: 'invalido', mensagem: 'Selecione outro coordenador como destinatário.' } };
    }
    const destinatario = await bloquearCoordenadorDestinatario(
      cliente,
      'destinatario_encaminhamento',
      dados.destinatarioId,
    );
    if (destinatario === 'ocupado') {
      return {
        falha: { tipo: 'conflito', mensagem: 'O destinatário está em outra operação. Tente encaminhar novamente.' },
      };
    }
    if (!destinatario) {
      return { falha: { tipo: 'invalido', mensagem: 'Selecione um coordenador ativo para receber o rascunho.' } };
    }
    const linha = await dependencias.consulta.linha(cliente, id, usuarioId, 'alteracao');
    if (!linha) return falhaRascunhoNaoEncontrado(operacao);
    if (revisaoRecusada(linha, dados.revisao)) return falhaRevisaoRascunho(operacao, linha.pessoa_id);
    if (await dependencias.consulta.encaminhamento(cliente, id)) {
      return {
        falha: {
          tipo: 'conflito',
          mensagem: 'O rascunho já está encaminhado; recolha-o antes de encaminhar novamente.',
        },
      };
    }
    await marcarRevisaoDocumento(cliente, usuarioId, id);
    await registrarEncaminhamento(cliente, id, usuarioId, dados.destinatarioId);
    await auditarDocumento(operacao, 'rascunho_encaminhado', linha.pessoa_id, { destinatarioId: dados.destinatarioId });
    const erroReleitura = 'Rascunho encaminhado não pôde ser recuperado.';
    return { valor: await relerRascunhoDoAutor(dependencias, operacao, erroReleitura) };
  });
  return concluir(tentativa);
}

/** Encerra encaminhamento ativo sob lock do documento e mantém motivo cifrado e auditoria. */
export async function recolherRascunho(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  dados: RecolherRascunhoDof,
): Promise<RascunhoDof> {
  const tentativa = await transacao<Tentativa<RascunhoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
    const operacao = { cliente, sessao, ip, id };
    const usuarioId = sessao.usuario.id;
    const linha = await dependencias.consulta.linha(cliente, id, usuarioId, 'alteracao');
    if (!linha) return falhaRascunhoNaoEncontrado(operacao);
    if (revisaoRecusada(linha, dados.revisao)) return falhaRevisaoRascunho(operacao, linha.pessoa_id);
    const encaminhamento = await dependencias.consulta.encaminhamento(cliente, id);
    if (!encaminhamento) {
      return { falha: { tipo: 'conflito', mensagem: 'O rascunho não possui encaminhamento ativo.' } };
    }
    const motivoCifrado = dependencias.escrita.cifrar(
      'encaminhamento_dof',
      encaminhamento.id,
      'motivo_cifrado',
      dados.motivo,
    );
    await encerrarEncaminhamento(cliente, encaminhamento.id, usuarioId, motivoCifrado);
    await marcarRevisaoDocumento(cliente, usuarioId, id);
    const destinatarioId = encaminhamento.destinatario_id;
    await auditarDocumento(operacao, 'rascunho_recolhido', linha.pessoa_id, { destinatarioId });
    const erroReleitura = 'Rascunho recolhido não pôde ser recuperado.';
    return { valor: await relerRascunhoDoAutor(dependencias, operacao, erroReleitura) };
  });
  return concluir(tentativa);
}

/** Diferente do recolhimento, a devolução precisa da data gravada para a resposta e exige exatamente uma linha. */
async function encerrarEncaminhamentoDevolvido(
  cliente: PoolClient,
  encaminhamentoId: string,
  usuarioId: string,
  motivoCifrado: Buffer,
): Promise<Date> {
  const encerrado = await cliente.query<{ recolhido_em: Date }>(
    `
        UPDATE documentos.encaminhamento_dof
        SET recolhido_por = $1, recolhido_em = now(), motivo_cifrado = $2
        WHERE id = $3 RETURNING recolhido_em
      `,
    [usuarioId, motivoCifrado, encaminhamentoId],
  );
  if (encerrado.rowCount !== 1) throw new Error('O encaminhamento não pôde ser devolvido.');
  return encerrado.rows[0].recolhido_em;
}

/** Permite ao destinatário ou administrador devolver encaminhamento ativo com revisão e motivo. */
export async function devolverRascunho(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  dados: DevolverRascunhoDof,
): Promise<ResultadoDevolucaoDof> {
  const { consulta, escrita } = dependencias;
  const tentativa = await transacao<Tentativa<ResultadoDevolucaoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('receber_encaminhamento'));
    const operacao = { cliente, sessao, ip, id };
    const usuarioId = sessao.usuario.id;
    const linha = await consulta.linha(cliente, id, usuarioId, 'alteracao', true);
    const encaminhamento = linha ? await consulta.encaminhamento(cliente, id) : undefined;
    const destinatarioDoEncaminhamento = encaminhamento?.destinatario_id === usuarioId;
    if (!linha || !encaminhamento || linha.criado_por === usuarioId || !destinatarioDoEncaminhamento) {
      return falhaRascunhoNaoEncontrado(operacao);
    }
    if (revisaoRecusada(linha, dados.revisao)) return falhaRevisaoRascunho(operacao, linha.pessoa_id);
    const motivoCifrado = escrita.cifrar('encaminhamento_dof', encaminhamento.id, 'motivo_cifrado', dados.motivo);
    const devolvidoEm = await encerrarEncaminhamentoDevolvido(cliente, encaminhamento.id, usuarioId, motivoCifrado);
    await marcarRevisaoDocumento(cliente, usuarioId, id);
    const destinatarioId = encaminhamento.destinatario_id;
    await auditarDocumento(operacao, 'rascunho_devolvido', linha.pessoa_id, { destinatarioId });
    return {
      valor: resultadoDevolucaoDofSchema.parse({
        documentoId: id,
        revisao: linha.revisao + 1,
        devolvidoEm: devolvidoEm.toISOString(),
      }),
    };
  });
  return concluir(tentativa);
}
