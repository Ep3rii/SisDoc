import { ErroApi } from '../infraestrutura/api';

/** Prefixos da segunda chamada de um gesto composto que gravou antes: o operador sabe que o rascunho ficou salvo. */
export const PREFIXOS_RASCUNHO_SALVO = {
  encaminhar: 'Rascunho salvo; o encaminhamento não foi feito: ',
  conferir: 'Rascunho salvo; a conferência não foi feita: ',
  emitir: 'Rascunho salvo; a emissão não foi feita: ',
} as const;

/** Sem resposta da emissão: repetir é seguro, porque a chave de idempotência da revisão não muda. */
export const EMISSAO_SEM_RESPOSTA =
  'Não foi possível confirmar a emissão. Tente novamente: a mesma solicitação não gera número duplicado.';

/** A resposta da emissão não é do documento pedido: o operador confere a lista antes de repetir. */
export const EMISSAO_NAO_CONFIRMADA =
  'Não foi possível confirmar a emissão. Consulte Documentos emitidos antes de tentar novamente.';

/** A resposta da conferência ou da devolução não é a do documento pedido: o operador consulta as listas antes de repetir. */
export const CONFERENCIA_NAO_CONFIRMADA =
  'Não foi possível confirmar a conferência. Consulte as listas antes de tentar novamente.';
export const DEVOLUCAO_NAO_CONFIRMADA =
  'Não foi possível confirmar a devolução. Consulte as listas antes de tentar novamente.';

/** Sem resposta da API (status 0), a mensagem diz o que conferir antes de repetir; os demais erros seguem como vieram. */
export function erroSemResposta(erro: unknown, mensagem: string): unknown {
  return erro instanceof ErroApi && erro.status === 0 ? new ErroApi(0, mensagem) : erro;
}

/** Mensagem de erro que preserva o status (409 avisado na tela, nunca sobrescrito em silêncio). */
export function comPrefixo(erro: unknown, prefixo: string): ErroApi {
  if (erro instanceof ErroApi) return new ErroApi(erro.status, `${prefixo}${erro.message}`);
  return new ErroApi(0, `${prefixo}${erro instanceof Error ? erro.message : 'falha inesperada.'}`);
}
