import type { ConfirmarInicioDof, RascunhoDof } from '@sisdoc/contratos';
import { transacao } from '../../banco';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import { confirmacaoInicioProtegidaSchema, type LinhaRascunho } from '../contexto-dof';
import type { EscritaDof } from '../escrita-dof';
import { concluir, type Falha, type Tentativa } from '../resultado-transacao';
import type { DependenciasRascunho, OperacaoRascunho } from './dependencias-rascunho';
import { relerRascunho } from './gravacao-secoes';
import {
  auditarDocumento,
  exigirFonteLivre,
  falhaRascunhoNaoEncontrado,
  falhaRevisaoRascunho,
  lerRascunhoEditavel,
  revisaoRecusada,
} from './guardas-rascunho';

/**
 * A edição é compartilhada (decisão 030), mas a confirmação do início é do autor (decisão 012; desde a
 * fatia 2 o admin não escreve em documento). Confirmações antigas do admin continuam legíveis.
 */
async function validarAutoriaConfirmacao(
  operacao: OperacaoRascunho,
  linha: LinhaRascunho,
): Promise<{ falha: Falha } | null> {
  if (linha.criado_por === operacao.sessao.usuario.id) return null;
  await auditarDocumento(operacao, 'confirmacao_inicio_negada', linha.pessoa_id);
  return { falha: { tipo: 'proibido', mensagem: 'Somente o autor do rascunho confirma o ajuste do início.' } };
}

/** Condições da confirmação sobre o rascunho relido sob o lock da fonte, nesta ordem. */
function condicoesConfirmacao(atual: LinhaRascunho, rascunho: RascunhoDof): Falha | null {
  if (rascunho.encaminhamento) {
    return { tipo: 'conflito', mensagem: 'Recolha o encaminhamento antes de confirmar o ajuste do início.' };
  }
  if (!atual.regra_atual || !rascunho.admissao || rascunho.admissao !== rascunho.resultado.admissaoConsiderada) {
    return {
      tipo: 'conflito',
      mensagem: 'A admissão ou a regra do rascunho mudou. Reabra e confira o cálculo antes de confirmar.',
    };
  }
  if (rascunho.entrada.inicio >= rascunho.admissao) {
    return { tipo: 'invalido', mensagem: 'Este rascunho não possui início ajustado à admissão.' };
  }
  if (rascunho.inicioAjustadoConfirmado) {
    return { tipo: 'conflito', mensagem: 'O ajuste do início já foi confirmado nesta versão do cálculo.' };
  }
  return null;
}

/** A data da confirmação vem do relógio do banco, a mesma referência das demais datas gravadas. */
async function gravarConfirmacaoInicio(
  escrita: EscritaDof,
  operacao: OperacaoRascunho,
  rascunho: RascunhoDof,
): Promise<void> {
  const { cliente, sessao, id } = operacao;
  const tempo = await cliente.query<{ confirmado_em: Date }>('SELECT now() AS confirmado_em');
  const confirmacao = confirmacaoInicioProtegidaSchema.parse({
    inicio: rascunho.entrada.inicio,
    admissao: rascunho.admissao,
    confirmadoPor: sessao.usuario.id,
    confirmadoEm: tempo.rows[0].confirmado_em.toISOString(),
  });
  await cliente.query(
    `
        UPDATE documentos.documento SET confirmacao_inicio_cifrada = $1, atualizado_por = $2,
          atualizado_em = now(), revisao = revisao + 1 WHERE id = $3
      `,
    [escrita.cifrar('documento', id, 'confirmacao_inicio_cifrada', confirmacao), sessao.usuario.id, id],
  );
}

/** Confirma início ajustado somente contra admissão/regra atuais e revisão não encaminhada. */
export async function confirmarInicio(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  id: string,
  dados: ConfirmarInicioDof,
): Promise<RascunhoDof> {
  const tentativa = await transacao<Tentativa<RascunhoDof>>(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
    const operacao = { cliente, sessao, ip, id };
    const linha = await lerRascunhoEditavel(dependencias, operacao);
    if (!linha) return falhaRascunhoNaoEncontrado(operacao);
    if (revisaoRecusada(linha, dados.revisao)) return falhaRevisaoRascunho(operacao, linha.pessoa_id);
    const autoriaNegada = await validarAutoriaConfirmacao(operacao, linha);
    if (autoriaNegada) return autoriaNegada;
    const fonteOcupada = await exigirFonteLivre(cliente, sessao, ip, {
      evento: 'confirmacao_inicio_fonte_ocupada',
      alvo: 'documento',
      alvoId: id,
      pessoaId: linha.pessoa_id,
      mensagem: 'A fonte está sendo atualizada. Aguarde e tente confirmar novamente.',
    });
    if (fonteOcupada) return fonteOcupada;
    const atual = await lerRascunhoEditavel(dependencias, operacao);
    if (!atual) throw new Error('Rascunho não pôde ser recuperado durante a confirmação do início.');
    const rascunho = await dependencias.consulta.apresentar(cliente, atual);
    const recusa = condicoesConfirmacao(atual, rascunho);
    if (recusa) return { falha: recusa };
    await gravarConfirmacaoInicio(dependencias.escrita, operacao, rascunho);
    await auditarDocumento(operacao, 'inicio_ajustado_confirmado', atual.pessoa_id);
    const erroReleitura = 'Rascunho com início confirmado não pôde ser recuperado.';
    return { valor: await relerRascunho(dependencias, operacao, erroReleitura) };
  });
  return concluir(tentativa);
}
