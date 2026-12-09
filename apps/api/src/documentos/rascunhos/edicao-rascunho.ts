import type { AtualizarBlocosDof, AtualizarProcessoDof, AtualizarRascunhoDof, RascunhoDof } from '@sisdoc/contratos';
import { transacao } from '../../banco';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import type { LinhaRascunho } from '../contexto-dof';
import { concluir, type Falha, type Tentativa } from '../resultado-transacao';
import type { DependenciasRascunho, OperacaoRascunho } from './dependencias-rascunho';
import {
  aplicarBlocos,
  aplicarCalculo,
  aplicarProcesso,
  avancarRevisaoRascunho,
  relerRascunho,
} from './gravacao-secoes';
import {
  auditarDocumento,
  exigirFonteLivre,
  falhaRascunhoNaoEncontrado,
  falhaRevisaoRascunho,
  lerRascunhoEditavel,
  MENSAGEM_FONTE_OCUPADA_SALVAR,
  MENSAGEM_NENHUMA_ALTERACAO_RASCUNHO,
  MENSAGEM_RECOLHA_ENCAMINHAMENTO_RASCUNHO,
  revisaoRecusada,
} from './guardas-rascunho';
import {
  calcularSecao,
  falhaRegraIncompativel,
  prepararBlocos,
  prepararCalculo,
  prepararProcesso,
} from './secoes-rascunho';

export type RascunhoAberto = { linha: LinhaRascunho; anterior: RascunhoDof };

/**
 * Abre o rascunho para alteração na transação: trava o documento, confere a revisão e o encaminhamento. Comum às rotas
 * antigas de blocos e processo e à gravação única (fatia 10; R13).
 */
export async function abrirParaAlteracao(
  dependencias: DependenciasRascunho,
  operacao: OperacaoRascunho,
  revisao: number,
  mensagemEncaminhado: string,
): Promise<{ falha: Falha } | RascunhoAberto> {
  const linha = await lerRascunhoEditavel(dependencias, operacao);
  if (!linha) return falhaRascunhoNaoEncontrado(operacao);
  if (revisaoRecusada(linha, revisao)) return falhaRevisaoRascunho(operacao, linha.pessoa_id);
  const anterior = await dependencias.consulta.apresentar(operacao.cliente, linha);
  if (anterior.encaminhamento) return { falha: { tipo: 'conflito', mensagem: mensagemEncaminhado } };
  return { linha, anterior };
}

/**
 * Abertura própria do recálculo pela rota antiga: a regra é conferida e auditada antes do lock da fonte, e o
 * encaminhamento só depois da releitura protegida. Por isso não usa `abrirParaAlteracao`.
 */
async function verificarRascunhoParaRecalculo(
  dependencias: DependenciasRascunho,
  operacao: OperacaoRascunho,
  revisao: number,
): Promise<{ falha: Falha } | RascunhoAberto> {
  const { cliente, sessao, ip, id } = operacao;
  const linha = await lerRascunhoEditavel(dependencias, operacao);
  if (!linha) return falhaRascunhoNaoEncontrado(operacao);
  if (revisaoRecusada(linha, revisao)) return falhaRevisaoRascunho(operacao, linha.pessoa_id);
  if (!linha.regra_atual) return falhaRegraIncompativel(operacao, linha.pessoa_id);
  const fonteOcupada = await exigirFonteLivre(cliente, sessao, ip, {
    evento: 'rascunho_fonte_ocupada',
    alvo: 'documento',
    alvoId: id,
    pessoaId: linha.pessoa_id,
    mensagem: MENSAGEM_FONTE_OCUPADA_SALVAR,
  });
  if (fonteOcupada) return fonteOcupada;
  const atual = await lerRascunhoEditavel(dependencias, operacao);
  if (!atual) throw new Error('Rascunho não pôde ser recuperado ao proteger a leitura da fonte.');
  const anterior = await dependencias.consulta.apresentar(cliente, atual);
  if (anterior.encaminhamento)
    return { falha: { tipo: 'conflito', mensagem: MENSAGEM_RECOLHA_ENCAMINHAMENTO_RASCUNHO } };
  return { linha: atual, anterior };
}

/** Recalcula revisão editável, exige confirmação dos anos removidos e invalida confirmação do início anterior. */
export async function atualizarCalculo(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  dados: AtualizarRascunhoDof,
): Promise<RascunhoDof> {
  const tentativa = await transacao<Tentativa<RascunhoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
    const operacao = { cliente, sessao, ip, id };
    const aberto = await verificarRascunhoParaRecalculo(dependencias, operacao, dados.revisao);
    if ('falha' in aberto) return aberto;
    const preparo = prepararCalculo(aberto.linha, aberto.anterior, dados);
    if ('falha' in preparo) return preparo;
    if (preparo.alteracoes.length === 0) {
      return { falha: { tipo: 'conflito', mensagem: MENSAGEM_NENHUMA_ALTERACAO_RASCUNHO } };
    }
    const calculado = await calcularSecao(operacao, aberto.linha, preparo.entrada, dados.admissaoEsperada);
    if ('falha' in calculado) return calculado;
    await aplicarCalculo(cliente, dependencias.escrita, id, {
      entrada: preparo.entrada,
      resultado: calculado.resultado,
    });
    await avancarRevisaoRascunho(cliente, id, sessao.usuario.id);
    await dependencias.escrita.registrarAjustes(cliente, id, sessao.usuario.id, dados.motivo, preparo.alteracoes);
    await auditarDocumento(operacao, 'rascunho_editado', preparo.entrada.pessoaId);
    return { valor: await relerRascunho(dependencias, operacao, 'Rascunho atualizado não pôde ser recuperado.') };
  });
  return concluir(tentativa);
}

/** Valida tipos/identidades e preserva blocos existentes, registrando reordenação, desativação e ajustes cifrados. */
export async function atualizarBlocos(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  dados: AtualizarBlocosDof,
): Promise<RascunhoDof> {
  const tentativa = await transacao<Tentativa<RascunhoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
    const operacao = { cliente, sessao, ip, id };
    const mensagemEncaminhado = 'Recolha o encaminhamento antes de editar os blocos.';
    const aberto = await abrirParaAlteracao(dependencias, operacao, dados.revisao, mensagemEncaminhado);
    if ('falha' in aberto) return aberto;
    const preparo = prepararBlocos(aberto.anterior, dados.blocos);
    if ('falha' in preparo) return preparo;
    if (preparo.alteracoes.length === 0) {
      return { falha: { tipo: 'conflito', mensagem: 'Nenhuma alteração foi identificada nos blocos.' } };
    }
    await aplicarBlocos(cliente, dependencias.escrita, id, preparo.plano);
    await avancarRevisaoRascunho(cliente, id, sessao.usuario.id);
    await dependencias.escrita.registrarAjustes(cliente, id, sessao.usuario.id, dados.motivo, preparo.alteracoes);
    await auditarDocumento(operacao, 'rascunho_blocos_editados', aberto.linha.pessoa_id);
    const erroReleitura = 'Rascunho com blocos atualizados não pôde ser recuperado.';
    return { valor: await relerRascunho(dependencias, operacao, erroReleitura) };
  });
  return concluir(tentativa);
}

/** Valida máscaras configuradas e registra mudança cifrada do processo sob controle de revisão. */
export async function atualizarProcesso(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  dados: AtualizarProcessoDof,
): Promise<RascunhoDof> {
  const tentativa = await transacao<Tentativa<RascunhoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
    const operacao = { cliente, sessao, ip, id };
    const mensagemEncaminhado = 'Recolha o encaminhamento antes de editar o processo.';
    const aberto = await abrirParaAlteracao(dependencias, operacao, dados.revisao, mensagemEncaminhado);
    if ('falha' in aberto) return aberto;
    const preparo = prepararProcesso(dependencias.mascarasProcesso, aberto.anterior, dados.processo);
    if ('falha' in preparo) return preparo;
    if (preparo.alteracoes.length === 0) {
      return { falha: { tipo: 'conflito', mensagem: 'O número de processo não foi alterado.' } };
    }
    await aplicarProcesso(cliente, dependencias.escrita, id, dados.processo);
    await avancarRevisaoRascunho(cliente, id, sessao.usuario.id);
    await dependencias.escrita.registrarAjustes(cliente, id, sessao.usuario.id, dados.motivo, preparo.alteracoes);
    await auditarDocumento(operacao, 'rascunho_processo_editado', aberto.linha.pessoa_id);
    const erroReleitura = 'Rascunho com processo atualizado não pôde ser recuperado.';
    return { valor: await relerRascunho(dependencias, operacao, erroReleitura) };
  });
  return concluir(tentativa);
}
