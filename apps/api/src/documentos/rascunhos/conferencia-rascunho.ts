import {
  resultadoConferenciaDofSchema,
  type ConferirDof,
  type PreconferenciaDof,
  type ResultadoConferenciaDof,
} from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { transacao } from '../../banco';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import { registrarConferenciaDof } from '../conferencia-dof';
import type { ConsultasDof } from '../consulta-dof';
import type { LinhaRascunho, RevisoesFonte } from '../contexto-dof';
import { verificarPreconferenciaDof } from '../preconferencia';
import { concluir, type Falha, type Tentativa } from '../resultado-transacao';
import type { DependenciasRascunho, OperacaoRascunho } from './dependencias-rascunho';
import {
  auditarDocumento,
  exigirFonteLivre,
  falhaRascunhoNaoEncontrado,
  MENSAGEM_FONTE_OCUPADA_VERIFICAR,
  revisaoRecusada,
} from './guardas-rascunho';

/** Confere a prova da prévia contra as revisões atuais da fonte; devolve as revisões só quando correspondem. */
async function conferirProvaFonte(
  consulta: ConsultasDof,
  cliente: PoolClient,
  atual: LinhaRascunho,
  prova: string,
): Promise<RevisoesFonte | null> {
  const revisoes = await consulta.consultarRevisoesFonte(cliente, atual);
  return consulta.fonteCorresponde(atual, revisoes, prova) ? revisoes : null;
}

/** Revalida prova e revisões sob lock e calcula bloqueios sem efetivar a conferência. */
export async function verificarPreconferencia(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  provaFonte?: string,
): Promise<PreconferenciaDof> {
  const { consulta } = dependencias;
  const tentativa = await transacao<Tentativa<PreconferenciaDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('conferir'));
    const operacao = { cliente, sessao, ip, id };
    const linha = await consulta.linha(cliente, id, sessao.usuario.id, 'leitura', true);
    if (!linha) return falhaRascunhoNaoEncontrado(operacao);
    const fonteOcupada = await exigirFonteLivre(cliente, sessao, ip, {
      evento: 'preconferencia_fonte_ocupada',
      alvo: 'documento',
      alvoId: id,
      pessoaId: linha.pessoa_id,
      mensagem: MENSAGEM_FONTE_OCUPADA_VERIFICAR,
    });
    if (fonteOcupada) return fonteOcupada;
    const atual = await consulta.linha(cliente, id, sessao.usuario.id, 'leitura', true);
    if (!atual) throw new Error('Rascunho não pôde ser recuperado durante a pré-conferência.');
    if (provaFonte !== undefined && !(await conferirProvaFonte(consulta, cliente, atual, provaFonte))) {
      await auditarDocumento(operacao, 'preconferencia_fonte_alterada', atual.pessoa_id);
      return {
        falha: {
          tipo: 'conflito',
          mensagem:
            'A fonte ou a revisão do rascunho mudou desde a prévia. Feche e reabra a prévia antes de verificar.',
        },
      };
    }
    const rascunho = await consulta.apresentar(cliente, atual);
    const regraAtual = atual.regra_atual;
    const resultado = await verificarPreconferenciaDof(
      cliente,
      sessao,
      ip,
      rascunho,
      regraAtual,
      dependencias.protetor,
      provaFonte,
    );
    await auditarDocumento(operacao, 'preconferencia_verificada', atual.pessoa_id);
    return { valor: resultado };
  });
  return concluir(tentativa);
}

/** Quem não é coordenador só confere o rascunho que criou. */
function acessoConferencia(sessao: SessaoAutenticada, linha: LinhaRascunho): boolean {
  return sessao.usuario.papel === 'coordenador' || linha.criado_por === sessao.usuario.id;
}

async function falhaRevisaoConferencia(operacao: OperacaoRascunho, pessoaId: string): Promise<{ falha: Falha }> {
  await auditarDocumento(operacao, 'conferencia_dof_revisao_invalida', pessoaId);
  return {
    falha: {
      tipo: 'conflito',
      mensagem: 'A revisão do rascunho mudou ou atingiu o limite. Reabra-o e verifique novamente.',
    },
  };
}

/** Etapa final: grava a conferência e a transição de status, recusando pendências do relatório. */
async function registrarConferencia(
  dependencias: DependenciasRascunho,
  operacao: OperacaoRascunho,
  atual: LinhaRascunho,
  revisoes: RevisoesFonte,
  dados: ConferirDof,
): Promise<Tentativa<ResultadoConferenciaDof>> {
  const { cliente, sessao, ip, id } = operacao;
  const conferido = await registrarConferenciaDof(
    cliente,
    sessao,
    ip,
    { consulta: dependencias.consulta, protetor: dependencias.protetor },
    atual,
    revisoes,
    dados.provaFonte,
    dados.provaRelatorio,
    { prefixoAuditoria: 'conferencia_dof', verbo: 'conferir' },
  );
  if ('falha' in conferido) return conferido;
  await auditarDocumento(operacao, 'dof_conferida', atual.pessoa_id);
  return {
    valor: resultadoConferenciaDofSchema.parse({
      documentoId: id,
      revisao: conferido.revisao,
      status: 'conferido',
      conferidoEm: conferido.conferidoEm.toISOString(),
    }),
  };
}

/** Confere revisão/provas em tempo constante e registra conferência e transição atomicamente. */
export async function conferirRascunho(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  dados: ConferirDof,
): Promise<ResultadoConferenciaDof> {
  const { consulta } = dependencias;
  const tentativa = await transacao<Tentativa<ResultadoConferenciaDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('conferir'));
    const operacao = { cliente, sessao, ip, id };
    const linha = await consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', true);
    if (!linha || !acessoConferencia(sessao, linha)) {
      await auditarDocumento(operacao, 'conferencia_dof_nao_encontrada', null);
      return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado para conferência.' } };
    }
    if (revisaoRecusada(linha, dados.revisao)) return falhaRevisaoConferencia(operacao, linha.pessoa_id);
    const fonteOcupada = await exigirFonteLivre(cliente, sessao, ip, {
      evento: 'conferencia_dof_fonte_ocupada',
      alvo: 'documento',
      alvoId: id,
      pessoaId: linha.pessoa_id,
      mensagem: MENSAGEM_FONTE_OCUPADA_VERIFICAR,
    });
    if (fonteOcupada) return fonteOcupada;
    const atual = await consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', true);
    if (!atual) throw new Error('Rascunho não pôde ser recuperado durante a conferência.');
    const revisoes = await conferirProvaFonte(consulta, cliente, atual, dados.provaFonte);
    if (!revisoes) {
      await auditarDocumento(operacao, 'conferencia_dof_fonte_alterada', atual.pessoa_id);
      return {
        falha: {
          tipo: 'conflito',
          mensagem: 'A fonte mudou desde a prévia. Feche e reabra a prévia antes de conferir.',
        },
      };
    }
    return registrarConferencia(dependencias, operacao, atual, revisoes, dados);
  });
  return concluir(tentativa);
}
