import type { DocumentoDtc, EncaminharDocumento, RecolherDocumento } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import {
  bloquearCoordenadorDestinatario,
  encerrarEncaminhamento,
  marcarRevisaoDocumento,
  registrarEncaminhamento,
} from '../encaminhamento-documento';
import { revisaoRecusada } from '../rascunhos/guardas-rascunho';
import type { Falha, Tentativa } from '../resultado-transacao';
import type { LinhaDtc } from './consulta-dtc';
import type { ContextoOperacaoDtc, DependenciasDtc } from './dependencias-dtc';
import { relerRascunhoDtc } from './edicao-dtc';
import { TIPOS_DTC } from './linha-dtc';
import { falhaDtc, recusarRascunhoDtcNaoEncontrado, recusarRevisaoDoRascunhoDtc } from './recusas-dtc';

/** Só o autor encaminha; conferido antes de travar o destinatário, sem lock no documento. */
async function confirmarRascunhoProprio(cliente: PoolClient, id: string, usuarioId: string): Promise<boolean> {
  const proprio = await cliente.query(
    `
        SELECT 1 FROM documentos.documento
        WHERE id = $1 AND criado_por = $2 AND tipo = ANY($3::text[]) AND status = 'rascunho'
      `,
    [id, usuarioId, TIPOS_DTC],
  );
  return proprio.rowCount === 1;
}

/** Destinatário diferente da sessão, coordenador ativo e travado sem espera. */
async function travarDestinatarioDtc(
  cliente: PoolClient,
  destinatarioId: string,
  usuarioId: string,
): Promise<Falha | undefined> {
  if (destinatarioId === usuarioId) {
    return { tipo: 'invalido', mensagem: 'Selecione outro coordenador como destinatário.' };
  }
  const destinatario = await bloquearCoordenadorDestinatario(
    cliente,
    'destinatario_encaminhamento_dtc',
    destinatarioId,
  );
  if (destinatario === 'ocupado') {
    return { tipo: 'conflito', mensagem: 'O destinatário está em outra operação. Tente encaminhar novamente.' };
  }
  if (!destinatario) return { tipo: 'invalido', mensagem: 'Selecione um coordenador ativo para receber a DTC.' };
  return undefined;
}

/**
 * Encaminha a DTC em rascunho do próprio autor a um coordenador ativo (fatia 3), reaproveitando
 * documentos.encaminhamento_dof e as regras da DOF (rascunhos/encaminhamento-rascunho.ts).
 */
export async function encaminharDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  dados: EncaminharDocumento,
): Promise<Tentativa<DocumentoDtc>> {
  const { cliente, sessao, ip } = contexto;
  const usuarioId = sessao.usuario.id;
  if (!(await confirmarRascunhoProprio(cliente, id, usuarioId))) return recusarRascunhoDtcNaoEncontrado(contexto, id);
  const recusaDestinatario = await travarDestinatarioDtc(cliente, dados.destinatarioId, usuarioId);
  if (recusaDestinatario) return { falha: recusaDestinatario };
  const linha = await dependencias.consulta.linha(cliente, sessao, id, {
    estados: ['rascunho'],
    bloquear: 'alteracao',
  });
  if (!linha || linha.criado_por !== usuarioId) return recusarRascunhoDtcNaoEncontrado(contexto, id);
  if (revisaoRecusada(linha, dados.revisao)) return recusarRevisaoDoRascunhoDtc(contexto, id, linha.pessoa_id);
  if (linha.encaminhamento_id) {
    return falhaDtc('conflito', 'A DTC já está encaminhada; retire o encaminhamento antes de encaminhar novamente.');
  }
  await marcarRevisaoDocumento(cliente, usuarioId, id);
  await registrarEncaminhamento(cliente, id, usuarioId, dados.destinatarioId);
  await auditarConsultaFuncional(cliente, sessao, 'dtc_encaminhada', 'documento', id, linha.pessoa_id, ip, {
    destinatarioId: dados.destinatarioId,
  });
  return relerRascunhoDtc(
    dependencias.consulta,
    contexto,
    id,
    { estados: ['rascunho'] },
    'DTC encaminhada não pôde ser recuperada.',
  );
}

/** Lê o rascunho travado para retirar ou devolver o encaminhamento (sem edição compartilhada). */
function lerRascunhoEncaminhado(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
): Promise<LinhaDtc | undefined> {
  return dependencias.consulta.linha(contexto.cliente, contexto.sessao, id, {
    estados: ['rascunho'],
    bloquear: 'alteracao',
  });
}

/** Retira o encaminhamento ativo (autor ou quem encaminhou), com motivo cifrado e auditoria. */
export async function recolherEncaminhamentoDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  dados: RecolherDocumento,
): Promise<Tentativa<DocumentoDtc>> {
  const { cliente, sessao, ip } = contexto;
  const usuarioId = sessao.usuario.id;
  const linha = await lerRascunhoEncaminhado(dependencias, contexto, id);
  if (!linha || (linha.criado_por !== usuarioId && linha.encaminhado_por !== usuarioId)) {
    return recusarRascunhoDtcNaoEncontrado(contexto, id);
  }
  if (revisaoRecusada(linha, dados.revisao)) return recusarRevisaoDoRascunhoDtc(contexto, id, linha.pessoa_id);
  if (!linha.encaminhamento_id) return falhaDtc('conflito', 'A DTC não possui encaminhamento ativo.');
  const motivoCifrado = dependencias.escrita.cifrar(
    'encaminhamento_dof',
    linha.encaminhamento_id,
    'motivo_cifrado',
    dados.motivo,
  );
  // Diferente da devolução, a retirada não confere as linhas atingidas (comportamento mantido).
  await encerrarEncaminhamento(cliente, linha.encaminhamento_id, usuarioId, motivoCifrado);
  await marcarRevisaoDocumento(cliente, usuarioId, id);
  await auditarConsultaFuncional(
    cliente,
    sessao,
    'dtc_encaminhamento_recolhido',
    'documento',
    id,
    linha.pessoa_id,
    ip,
    {
      destinatarioId: linha.destinatario_id ?? undefined,
    },
  );
  return relerRascunhoDtc(
    dependencias.consulta,
    contexto,
    id,
    { estados: ['rascunho'] },
    'DTC com encaminhamento retirado não pôde ser recuperada.',
  );
}

/** O destinatário devolve ao autor a DTC encaminhada a ele, com motivo cifrado e auditoria. */
export async function devolverEncaminhamentoDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  dados: RecolherDocumento,
): Promise<Tentativa<DocumentoDtc>> {
  const { cliente, sessao, ip } = contexto;
  const usuarioId = sessao.usuario.id;
  const linha = await lerRascunhoEncaminhado(dependencias, contexto, id);
  if (!linha || !linha.encaminhamento_id || linha.criado_por === usuarioId || linha.destinatario_id !== usuarioId) {
    return recusarRascunhoDtcNaoEncontrado(contexto, id);
  }
  if (revisaoRecusada(linha, dados.revisao)) return recusarRevisaoDoRascunhoDtc(contexto, id, linha.pessoa_id);
  const motivoCifrado = dependencias.escrita.cifrar(
    'encaminhamento_dof',
    linha.encaminhamento_id,
    'motivo_cifrado',
    dados.motivo,
  );
  const { encerrados } = await encerrarEncaminhamento(cliente, linha.encaminhamento_id, usuarioId, motivoCifrado);
  if (encerrados !== 1) throw new Error('O encaminhamento da DTC não pôde ser devolvido.');
  await marcarRevisaoDocumento(cliente, usuarioId, id);
  await auditarConsultaFuncional(
    cliente,
    sessao,
    'dtc_encaminhamento_devolvido',
    'documento',
    id,
    linha.pessoa_id,
    ip,
    {
      destinatarioId: linha.destinatario_id ?? undefined,
    },
  );
  return relerRascunhoDtc(
    dependencias.consulta,
    contexto,
    id,
    { estados: ['rascunho'] },
    'DTC devolvida não pôde ser recuperada.',
  );
}
