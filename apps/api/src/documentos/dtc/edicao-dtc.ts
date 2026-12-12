import {
  validarConteudoDtc,
  type AtualizarDtc,
  type ConteudoDtc,
  type CriarDtc,
  type DocumentoDtc,
} from '@sisdoc/contratos';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import { calcularDtc } from '../../calculos/calculo-dtc';
import { dataEmSaoPaulo } from '../../data';
import { tentarBloqueioFonte } from '../contexto-dof';
import {
  MENSAGEM_FONTE_OCUPADA_SALVAR,
  MENSAGEM_PROCESSO_FORA_DA_MASCARA,
  revisaoRecusada,
} from '../rascunhos/guardas-rascunho';
import type { Falha, Tentativa } from '../resultado-transacao';
import type { ConsultasDtc, OpcoesLinhaDtc } from './consulta-dtc';
import type { ContextoOperacaoDtc, DependenciasDtc } from './dependencias-dtc';
import { consultarAdmissaoDoVinculo, gravarAtualizacaoDtc, inserirRascunhoDtc } from './gravacao-dtc';
import {
  falhaDtc,
  MENSAGEM_INFORME_ADMISSAO,
  recusarRascunhoDtcNaoEncontrado,
  recusarRevisaoDoRascunhoDtc,
} from './recusas-dtc';
import { mudancasConteudoDtc, normalizarConteudoDtc } from './regras-dtc';

/** Leitura do rascunho para editar: travado para alteração e aceitando a edição compartilhada. */
const EDICAO_COMPARTILHADA: OpcoesLinhaDtc = {
  estados: ['rascunho'],
  bloquear: 'alteracao',
  compartilharRascunho: true,
};

/** Relê o rascunho recém-gravado na mesma transação; se ele sumiu, é erro interno (desfaz tudo). */
export async function relerRascunhoDtc(
  consulta: ConsultasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  opcoes: OpcoesLinhaDtc,
  mensagemErro: string,
): Promise<{ valor: DocumentoDtc }> {
  const relida = await consulta.linha(contexto.cliente, contexto.sessao, id, opcoes);
  if (!relida) throw new Error(mensagemErro);
  return { valor: consulta.apresentar(relida) };
}

/** Valida fonte e processo, calcula e cria rascunho sem conferir ou emitir implicitamente. */
export async function criarDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  dados: CriarDtc,
): Promise<Tentativa<DocumentoDtc>> {
  const { cliente, sessao, ip } = contexto;
  const conteudo = normalizarConteudoDtc(dados);
  if (!dependencias.consulta.processoValido(conteudo.processo)) {
    return falhaDtc('invalido', MENSAGEM_PROCESSO_FORA_DA_MASCARA);
  }
  if (!(await tentarBloqueioFonte(cliente))) {
    await auditarConsultaFuncional(cliente, sessao, 'dtc_fonte_ocupada', 'vinculo', dados.vinculoId, null, ip);
    return falhaDtc('conflito', MENSAGEM_FONTE_OCUPADA_SALVAR);
  }
  const vinculo = await consultarAdmissaoDoVinculo(cliente, dados.pessoaId, dados.vinculoId);
  if (!vinculo) return falhaDtc('nao_encontrado', 'Vínculo não encontrado para esta pessoa.');
  const admissao = conteudo.ajustesCadastro?.admissao ?? vinculo.admissao;
  if (!admissao) return falhaDtc('invalido', MENSAGEM_INFORME_ADMISSAO);
  const calculo = calcularDtc(dados.tipo, conteudo, admissao, dataEmSaoPaulo(dependencias.relogio()));
  if ('erro' in calculo) return falhaDtc('invalido', calculo.erro);
  const id = await inserirRascunhoDtc(cliente, dependencias.escrita, sessao, {
    tipo: dados.tipo,
    pessoaId: dados.pessoaId,
    vinculoId: dados.vinculoId,
    conteudo,
    resultado: calculo.resultado,
    motivo: 'Criação do rascunho de DTC.',
  });
  await auditarConsultaFuncional(cliente, sessao, 'dtc_criada', 'documento', id, dados.pessoaId, ip);
  return relerRascunhoDtc(
    dependencias.consulta,
    contexto,
    id,
    { estados: ['rascunho'] },
    'DTC recém-criada não pôde ser recuperada.',
  );
}

/**
 * Recusas da edição, na ordem: rascunho visível, revisão, encaminhamento aberto, regra vigente, conteúdo,
 * processo e lock da fonte. Devolve o conteúdo normalizado quando a edição pode seguir.
 */
async function validarAtualizacaoDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  dados: AtualizarDtc,
): Promise<{ falha: Falha } | { conteudo: ConteudoDtc }> {
  const { cliente, sessao, ip } = contexto;
  const linha = await dependencias.consulta.linha(cliente, sessao, id, EDICAO_COMPARTILHADA);
  if (!linha) return recusarRascunhoDtcNaoEncontrado(contexto, id);
  if (revisaoRecusada(linha, dados.revisao)) return recusarRevisaoDoRascunhoDtc(contexto, id, linha.pessoa_id);
  if (linha.encaminhamento_id) {
    // A API bloqueia antes do banco (proteger_conteudo_encaminhado e cargo_encaminhado), com a mensagem da tela.
    await auditarConsultaFuncional(cliente, sessao, 'dtc_alteracao_encaminhada', 'documento', id, linha.pessoa_id, ip);
    return falhaDtc('conflito', 'Documento encaminhado: retire o encaminhamento para alterar.');
  }
  if (!linha.regra_atual) {
    return falhaDtc('conflito', 'A versão de regra deste rascunho não é a vigente. Crie uma cópia.');
  }
  // O contrato de conteúdo é estrito e montado campo a campo: revisão e motivo não entram.
  const conteudo = normalizarConteudoDtc(dados);
  const problemas = validarConteudoDtc(linha.tipo, conteudo);
  if (problemas.length > 0) return falhaDtc('invalido', problemas.map((item) => item.mensagem).join(' '));
  if (!dependencias.consulta.processoValido(conteudo.processo)) {
    return falhaDtc('invalido', MENSAGEM_PROCESSO_FORA_DA_MASCARA);
  }
  if (!(await tentarBloqueioFonte(cliente))) {
    await auditarConsultaFuncional(cliente, sessao, 'dtc_fonte_ocupada', 'documento', id, linha.pessoa_id, ip);
    return falhaDtc('conflito', MENSAGEM_FONTE_OCUPADA_SALVAR);
  }
  return { conteudo };
}

/** Relê sob lock depois do lock da fonte, recalcula pela admissão atual e grava a revisão com seus ajustes. */
async function aplicarAtualizacaoDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  conteudo: ConteudoDtc,
  motivo: string,
): Promise<Tentativa<DocumentoDtc>> {
  const { cliente, sessao, ip } = contexto;
  const atual = await dependencias.consulta.linha(cliente, sessao, id, EDICAO_COMPARTILHADA);
  if (!atual) throw new Error('Rascunho de DTC não pôde ser recuperado.');
  const admissao = conteudo.ajustesCadastro?.admissao ?? atual.admissao;
  if (!admissao) return falhaDtc('invalido', MENSAGEM_INFORME_ADMISSAO);
  const anterior = dependencias.consulta.apresentar(atual);
  const calculo = calcularDtc(atual.tipo, conteudo, admissao, dataEmSaoPaulo(dependencias.relogio()));
  if ('erro' in calculo) return falhaDtc('invalido', calculo.erro);
  await gravarAtualizacaoDtc(cliente, dependencias.escrita, {
    id,
    conteudo,
    resultado: calculo.resultado,
    usuarioId: sessao.usuario.id,
    revisaoLida: atual.revisao,
  });
  const alteracoes = mudancasConteudoDtc(anterior.conteudo, conteudo);
  await dependencias.escrita.registrarAjustes(cliente, id, sessao.usuario.id, motivo, alteracoes);
  await auditarConsultaFuncional(cliente, sessao, 'dtc_atualizada', 'documento', id, atual.pessoa_id, ip);
  return relerRascunhoDtc(
    dependencias.consulta,
    contexto,
    id,
    { estados: ['rascunho'], compartilharRascunho: true },
    'DTC atualizada não pôde ser recuperada.',
  );
}

/** Trava a revisão autorizada, recalcula pela admissão atual e audita alterações com motivo. */
export async function atualizarDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  dados: AtualizarDtc,
): Promise<Tentativa<DocumentoDtc>> {
  const validacao = await validarAtualizacaoDtc(dependencias, contexto, id, dados);
  if ('falha' in validacao) return validacao;
  return aplicarAtualizacaoDtc(dependencias, contexto, id, validacao.conteudo, dados.motivo);
}
