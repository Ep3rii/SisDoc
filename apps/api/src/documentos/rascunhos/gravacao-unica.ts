import {
  resultadoSalvarRascunhoDofSchema,
  type RascunhoDof,
  type ResultadoCalculoDof,
  type ResultadoSalvarRascunhoDof,
  type SalvarRascunhoDof,
  type SecaoRascunhoDof,
  type SolicitarCalculoDof,
} from '@sisdoc/contratos';
import { transacao } from '../../banco';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import type { LinhaRascunho, Mudanca } from '../contexto-dof';
import { concluir, type Falha, type Tentativa } from '../resultado-transacao';
import type { DependenciasRascunho, OperacaoRascunho } from './dependencias-rascunho';
import { abrirParaAlteracao, type RascunhoAberto } from './edicao-rascunho';
import { aplicarBlocos, aplicarCalculo, aplicarProcesso, avancarRevisaoRascunho } from './gravacao-secoes';
import {
  auditarDocumento,
  exigirFonteLivre,
  lerRascunhoEditavel,
  MENSAGEM_FONTE_OCUPADA_SALVAR,
  MENSAGEM_NENHUMA_ALTERACAO_RASCUNHO,
  MENSAGEM_RECOLHA_ENCAMINHAMENTO_RASCUNHO,
} from './guardas-rascunho';
import { calcularSecao, prepararBlocos, prepararCalculo, prepararProcesso, type PlanoBlocos } from './secoes-rascunho';

/**
 * Seções preparadas e ainda não gravadas, na ordem cálculo → blocos → processo. `linha` é a relida sob o lock da
 * fonte quando o cálculo muda; é ela que identifica a pessoa na auditoria final.
 */
type SecoesPreparadas = {
  linha: LinhaRascunho;
  secoes: SecaoRascunhoDof[];
  alteracoes: Mudanca[];
  calculo: { entrada: SolicitarCalculoDof; resultado: ResultadoCalculoDof } | null;
  blocos: PlanoBlocos | null;
  processo: { valor: string | null } | null;
};

function registrarSecao(preparadas: SecoesPreparadas, secao: SecaoRascunhoDof, alteracoes: Mudanca[]): void {
  preparadas.secoes.push(secao);
  preparadas.alteracoes.push(...alteracoes);
}

/** O lock da fonte e a releitura só acontecem quando o cálculo de fato mudou. */
async function prepararSecaoCalculo(
  dependencias: DependenciasRascunho,
  operacao: OperacaoRascunho,
  anterior: RascunhoDof,
  dados: SalvarRascunhoDof,
  preparadas: SecoesPreparadas,
): Promise<{ falha: Falha } | null> {
  if (dados.calculo === undefined || dados.admissaoEsperada === undefined) return null;
  const preparo = prepararCalculo(preparadas.linha, anterior, {
    calculo: dados.calculo,
    admissaoEsperada: dados.admissaoEsperada,
    ...(dados.anosRemovidosConfirmados ? { anosRemovidosConfirmados: dados.anosRemovidosConfirmados } : {}),
  });
  if ('falha' in preparo) return preparo;
  if (preparo.alteracoes.length === 0) return null;
  const { cliente, sessao, ip, id } = operacao;
  const fonteOcupada = await exigirFonteLivre(cliente, sessao, ip, {
    evento: 'rascunho_fonte_ocupada',
    alvo: 'documento',
    alvoId: id,
    pessoaId: preparadas.linha.pessoa_id,
    mensagem: MENSAGEM_FONTE_OCUPADA_SALVAR,
  });
  if (fonteOcupada) return fonteOcupada;
  const atual = await lerRascunhoEditavel(dependencias, operacao);
  if (!atual) throw new Error('Rascunho não pôde ser recuperado ao proteger a leitura da fonte.');
  preparadas.linha = atual;
  const calculado = await calcularSecao(operacao, atual, preparo.entrada, dados.admissaoEsperada);
  if ('falha' in calculado) return calculado;
  preparadas.calculo = { entrada: preparo.entrada, resultado: calculado.resultado };
  registrarSecao(preparadas, 'calculo', preparo.alteracoes);
  return null;
}

function prepararSecaoBlocos(
  anterior: RascunhoDof,
  dados: SalvarRascunhoDof,
  preparadas: SecoesPreparadas,
): { falha: Falha } | null {
  if (dados.blocos === undefined) return null;
  const preparo = prepararBlocos(anterior, dados.blocos);
  if ('falha' in preparo) return preparo;
  if (preparo.alteracoes.length === 0) return null;
  preparadas.blocos = preparo.plano;
  registrarSecao(preparadas, 'blocos', preparo.alteracoes);
  return null;
}

function prepararSecaoProcesso(
  mascaras: string[],
  anterior: RascunhoDof,
  dados: SalvarRascunhoDof,
  preparadas: SecoesPreparadas,
): { falha: Falha } | null {
  if (dados.processo === undefined) return null;
  const preparo = prepararProcesso(mascaras, anterior, dados.processo);
  if ('falha' in preparo) return preparo;
  if (preparo.alteracoes.length === 0) return null;
  preparadas.processo = { valor: dados.processo };
  registrarSecao(preparadas, 'processo', preparo.alteracoes);
  return null;
}

/** Prepara todas as seções antes de gravar qualquer uma: uma seção inválida não deixa nada gravado. */
async function prepararSecoes(
  dependencias: DependenciasRascunho,
  operacao: OperacaoRascunho,
  aberto: RascunhoAberto,
  dados: SalvarRascunhoDof,
): Promise<{ falha: Falha } | SecoesPreparadas> {
  const { anterior } = aberto;
  const preparadas: SecoesPreparadas = {
    linha: aberto.linha,
    secoes: [],
    alteracoes: [],
    calculo: null,
    blocos: null,
    processo: null,
  };
  const falhaCalculo = await prepararSecaoCalculo(dependencias, operacao, anterior, dados, preparadas);
  if (falhaCalculo) return falhaCalculo;
  const falhaBlocos = prepararSecaoBlocos(anterior, dados, preparadas);
  if (falhaBlocos) return falhaBlocos;
  const falhaProcesso = prepararSecaoProcesso(dependencias.mascarasProcesso, anterior, dados, preparadas);
  if (falhaProcesso) return falhaProcesso;
  return preparadas;
}

/** Tudo validado: grava as seções alteradas, faz o único `revisao + 1` e registra os ajustes com o mesmo motivo. */
async function gravarSecoes(
  dependencias: DependenciasRascunho,
  operacao: OperacaoRascunho,
  preparadas: SecoesPreparadas,
  motivo: SalvarRascunhoDof['motivo'],
): Promise<ResultadoSalvarRascunhoDof> {
  const { cliente, sessao, id } = operacao;
  const { escrita } = dependencias;
  if (preparadas.calculo) await aplicarCalculo(cliente, escrita, id, preparadas.calculo);
  if (preparadas.blocos) await aplicarBlocos(cliente, escrita, id, preparadas.blocos);
  if (preparadas.processo) await aplicarProcesso(cliente, escrita, id, preparadas.processo.valor);
  const revisao = await avancarRevisaoRascunho(cliente, id, sessao.usuario.id);
  await escrita.registrarAjustes(cliente, id, sessao.usuario.id, motivo, preparadas.alteracoes);
  const secoes = preparadas.secoes;
  await auditarDocumento(operacao, 'rascunho_salvo', preparadas.linha.pessoa_id, { secoes });
  return resultadoSalvarRascunhoDofSchema.parse({
    documentoId: id,
    revisao: revisao.revisao,
    salvoEm: revisao.atualizadoEm.toISOString(),
    secoesAlteradas: secoes,
  });
}

/**
 * Gravação única do assistente (fatia 10; contracts/rascunho-dof-gravacao.md §2): uma transação que trava o documento,
 * confere a revisão, prepara todas as seções antes de gravar qualquer uma (uma seção inválida não deixa nada gravado),
 * pula as que não mudaram, faz um único `revisao + 1` e registra um ajuste por campo, todos com o mesmo motivo.
 */
export async function salvarRascunhoCompleto(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  dados: SalvarRascunhoDof,
): Promise<ResultadoSalvarRascunhoDof> {
  const tentativa = await transacao<Tentativa<ResultadoSalvarRascunhoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
    const operacao = { cliente, sessao, ip, id };
    const mensagemEncaminhado = MENSAGEM_RECOLHA_ENCAMINHAMENTO_RASCUNHO;
    const aberto = await abrirParaAlteracao(dependencias, operacao, dados.revisao, mensagemEncaminhado);
    if ('falha' in aberto) return aberto;
    const preparadas = await prepararSecoes(dependencias, operacao, aberto, dados);
    if ('falha' in preparadas) return preparadas;
    if (preparadas.secoes.length === 0) {
      return { falha: { tipo: 'conflito', mensagem: MENSAGEM_NENHUMA_ALTERACAO_RASCUNHO } };
    }
    return { valor: await gravarSecoes(dependencias, operacao, preparadas, dados.motivo) };
  });
  return concluir(tentativa);
}
