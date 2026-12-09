import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import type { Falha } from '../resultado-transacao';
import type { ContextoOperacaoDtc } from './dependencias-dtc';

export const MENSAGEM_PROCESSO_FORA_DA_MASCARA = 'O número do processo não corresponde às máscaras configuradas.';
export const MENSAGEM_INFORME_ADMISSAO = 'Informe a admissão na fonte ou nesta declaração.';
export const MENSAGEM_FONTE_OCUPADA_SALVAR = 'A fonte está sendo atualizada. Aguarde e tente salvar novamente.';
export const MENSAGEM_FONTE_NAO_VALIDADA =
  'Os dados da fonte não puderam ser validados ou o vínculo não existe mais na fonte.';
const MENSAGEM_REVISAO_RASCUNHO_DTC =
  'O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.';

/** Falha esperada que volta da transação como resultado, para a auditoria da recusa ser gravada no commit. */
export function falhaDtc(tipo: Falha['tipo'], mensagem: string): { falha: Falha } {
  return { falha: { tipo, mensagem } };
}

/** Ausência (ou falta de acesso) auditada sem pessoa, para não revelar a quem o documento pertence. */
export async function recusarDtcNaoEncontrada(contexto: ContextoOperacaoDtc, id: string): Promise<{ falha: Falha }> {
  const { cliente, sessao, ip } = contexto;
  await auditarConsultaFuncional(cliente, sessao, 'dtc_nao_encontrada', 'documento', id, null, ip);
  return falhaDtc('nao_encontrado', 'DTC não encontrada.');
}

/** Rascunho ausente ou fora do alcance da sessão, com a mesma auditoria da DTC não encontrada. */
export async function recusarRascunhoDtcNaoEncontrado(
  contexto: ContextoOperacaoDtc,
  id: string,
): Promise<{ falha: Falha }> {
  const { cliente, sessao, ip } = contexto;
  await auditarConsultaFuncional(cliente, sessao, 'dtc_nao_encontrada', 'documento', id, null, ip);
  return falhaDtc('nao_encontrado', 'Rascunho de DTC não encontrado.');
}

/** A revisão enviada não é a gravada, ou a gravada chegou ao teto. */
export async function recusarRevisaoDoRascunhoDtc(
  contexto: ContextoOperacaoDtc,
  id: string,
  pessoaId: string,
): Promise<{ falha: Falha }> {
  const { cliente, sessao, ip } = contexto;
  await auditarConsultaFuncional(cliente, sessao, 'dtc_conflito', 'documento', id, pessoaId, ip);
  return falhaDtc('conflito', MENSAGEM_REVISAO_RASCUNHO_DTC);
}
