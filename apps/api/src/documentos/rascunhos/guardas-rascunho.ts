import { ServiceUnavailableException } from '@nestjs/common';
import { processoCorrespondeMascara } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { tentarBloqueioFonte, type LinhaRascunho } from '../contexto-dof';
import { REVISAO_MAXIMA } from '../encaminhamento-documento';
import type { Falha } from '../resultado-transacao';
import type { DependenciasRascunho, OperacaoRascunho } from './dependencias-rascunho';

export const MENSAGEM_FONTE_OCUPADA_SALVAR = 'A fonte está sendo atualizada. Aguarde e tente salvar novamente.';
export const MENSAGEM_FONTE_OCUPADA_VERIFICAR = 'A fonte está sendo atualizada. Aguarde e verifique novamente.';
export const MENSAGEM_RECOLHA_ENCAMINHAMENTO_RASCUNHO = 'Recolha o encaminhamento antes de editar o rascunho.';
export const MENSAGEM_NENHUMA_ALTERACAO_RASCUNHO = 'Nenhuma alteração foi identificada no rascunho.';
export const MENSAGEM_PROCESSO_FORA_DA_MASCARA = 'O número do processo não corresponde às máscaras configuradas.';
export const MENSAGEM_REVISAO_RASCUNHO =
  'O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.';

type DetalhesAuditoria = Parameters<typeof auditarConsultaFuncional>[7];

/** Audita a operação tendo o próprio documento como alvo. */
export function auditarDocumento(
  operacao: OperacaoRascunho,
  acao: string,
  pessoaId: string | null,
  detalhes?: DetalhesAuditoria,
): Promise<void> {
  const { cliente, sessao, id, ip } = operacao;
  return auditarConsultaFuncional(cliente, sessao, acao, 'documento', id, pessoaId, ip, detalhes);
}

/** Ausência (ou falta de acesso) sempre auditada sem pessoa, para não revelar a quem o documento pertence. */
export async function falhaRascunhoNaoEncontrado(operacao: OperacaoRascunho): Promise<{ falha: Falha }> {
  await auditarDocumento(operacao, 'rascunho_nao_encontrado', null);
  return { falha: { tipo: 'nao_encontrado', mensagem: 'Rascunho não encontrado.' } };
}

/** A revisão enviada não é a gravada, ou a gravada chegou ao teto e não pode mais avançar. */
export function revisaoRecusada(linha: { revisao: number }, esperada: number): boolean {
  return linha.revisao !== esperada || linha.revisao === REVISAO_MAXIMA;
}

export async function falhaRevisaoRascunho(operacao: OperacaoRascunho, pessoaId: string): Promise<{ falha: Falha }> {
  await auditarDocumento(operacao, 'rascunho_conflito', pessoaId);
  return { falha: { tipo: 'conflito', mensagem: MENSAGEM_REVISAO_RASCUNHO } };
}

/** Evento, alvo e mensagem da recusa quando a fonte está travada por outra operação. */
export type RecusaFonteOcupada = {
  evento: string;
  alvo: 'documento' | 'vinculo';
  alvoId: string;
  pessoaId: string | null;
  mensagem: string;
};

/** Tenta o lock da fonte; se outra operação o segura, audita a recusa e devolve o conflito. */
export async function exigirFonteLivre(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  ip: string,
  recusa: RecusaFonteOcupada,
): Promise<{ falha: Falha } | null> {
  if (await tentarBloqueioFonte(cliente)) return null;
  const { evento, alvo, alvoId, pessoaId, mensagem } = recusa;
  await auditarConsultaFuncional(cliente, sessao, evento, alvo, alvoId, pessoaId, ip);
  return { falha: { tipo: 'conflito', mensagem } };
}

/** Máscara ausente é falha de configuração (503, desfaz a transação); processo fora da máscara é entrada inválida. */
export function validarProcessoContraMascaras(processo: string | null, mascaras: string[]): { falha: Falha } | null {
  if (processo === null) return null;
  if (mascaras.length === 0) {
    throw new ServiceUnavailableException(
      'Nenhuma máscara de processo foi configurada. Solicite a configuração ao administrador.',
    );
  }
  if (mascaras.some((mascara) => processoCorrespondeMascara(processo, mascara))) return null;
  return { falha: { tipo: 'invalido', mensagem: MENSAGEM_PROCESSO_FORA_DA_MASCARA } };
}

/** Lê o rascunho travado para alteração, aceitando a edição compartilhada (decisão 030). */
export function lerRascunhoEditavel(
  dependencias: DependenciasRascunho,
  operacao: OperacaoRascunho,
): Promise<LinhaRascunho | undefined> {
  const { cliente, sessao, id } = operacao;
  return dependencias.consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', false, 'rascunho', true);
}
