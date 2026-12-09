import type { RascunhoDof } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { transacao } from '../../banco';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import type { ConsultasDof } from '../consulta-dof';
import type { DadosPrevia, LinhaRascunho } from '../contexto-dof';
import { concluir, type Falha, type Tentativa } from '../resultado-transacao';
import type { DependenciasRascunho, OperacaoRascunho } from './dependencias-rascunho';
import { auditarDocumento, exigirFonteLivre, falhaRascunhoNaoEncontrado } from './guardas-rascunho';

type EstadoPrevia = 'rascunho' | 'conferido';

/** Recupera DOF autorizada na transação existente e preserva auditoria de ausência antes de responder HTTP. */
export async function obterRascunhoAuditado(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
): Promise<RascunhoDof> {
  const tentativa = await transacao<Tentativa<RascunhoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
    const linha = await dependencias.consulta.linha(cliente, id, sessao.usuario.id, 'leitura', true, 'rascunho', true);
    await auditarConsultaFuncional(
      cliente,
      sessao,
      linha ? 'rascunho_aberto' : 'rascunho_nao_encontrado',
      'documento',
      id,
      linha?.pessoa_id ?? null,
      ip,
    );
    if (!linha) return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
    return { valor: await dependencias.consulta.apresentar(cliente, linha) };
  });
  return concluir(tentativa);
}

/** A prévia do rascunho aceita a edição compartilhada; a da conferida aceita a DOF conferida pelo autor (R14). */
function lerLinhaPrevia(
  consulta: ConsultasDof,
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  id: string,
  estado: EstadoPrevia,
): Promise<LinhaRascunho | undefined> {
  return consulta.linha(
    cliente,
    id,
    sessao.usuario.id,
    'leitura',
    true,
    estado,
    estado === 'rascunho',
    estado === 'conferido',
  );
}

async function falhaLeituraFonte(
  operacao: OperacaoRascunho,
  pessoaId: string,
  erro: 'identidade' | 'fonte',
): Promise<{ falha: Falha }> {
  if (erro === 'identidade') {
    await auditarDocumento(operacao, 'previa_identidade_invalida', pessoaId);
    return {
      falha: {
        tipo: 'conflito',
        mensagem:
          'A identidade protegida não pôde ser validada. Verifique as pendências e solicite a correção da fonte.',
      },
    };
  }
  await auditarDocumento(operacao, 'previa_fonte_invalida', pessoaId);
  return {
    falha: {
      tipo: 'conflito',
      mensagem: 'Os dados da fonte são inválidos. Solicite sua verificação antes de abrir a prévia.',
    },
  };
}

/** A prévia não expõe o status; as demais chaves seguem na ordem de `apresentar`. */
function semStatus(rascunho: RascunhoDof): Omit<RascunhoDof, 'status'> {
  const copia: Omit<RascunhoDof, 'status'> & { status?: unknown } = { ...rascunho };
  delete copia.status;
  return copia;
}

/** Protege documento/fonte com locks compartilhados e relê revisão antes de gerar prova da prévia. */
export async function obterParaPrevia(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  estado: EstadoPrevia,
): Promise<DadosPrevia> {
  const { consulta } = dependencias;
  const tentativa = await transacao<Tentativa<DadosPrevia>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
    const operacao = { cliente, sessao, ip, id };
    const linha = await lerLinhaPrevia(consulta, cliente, sessao, id, estado);
    if (!linha) return falhaRascunhoNaoEncontrado(operacao);
    const fonteOcupada = await exigirFonteLivre(cliente, sessao, ip, {
      evento: 'previa_fonte_ocupada',
      alvo: 'documento',
      alvoId: id,
      pessoaId: linha.pessoa_id,
      mensagem: 'A fonte está sendo atualizada. Aguarde e abra a prévia novamente.',
    });
    if (fonteOcupada) return fonteOcupada;
    const atual = await lerLinhaPrevia(consulta, cliente, sessao, id, estado);
    if (!atual) throw new Error('Rascunho não pôde ser recuperado durante a abertura da prévia.');
    const leitura = await consulta.lerFonte(cliente, atual, estado);
    if ('erro' in leitura) return falhaLeituraFonte(operacao, atual.pessoa_id, leitura.erro);
    const conteudo = semStatus(await consulta.apresentar(cliente, atual));
    const evento = estado === 'conferido' ? 'previa_conferido_dof_aberta' : 'previa_dof_aberta';
    await auditarDocumento(operacao, evento, atual.pessoa_id);
    return { valor: { conteudo, fonte: leitura.fonte, fonteSelecionadaAlterada: leitura.fonteSelecionadaAlterada } };
  });
  return concluir(tentativa);
}
