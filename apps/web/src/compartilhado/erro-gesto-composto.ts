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

/** Mensagem de erro que preserva o status (409 avisado na tela, nunca sobrescrito em silêncio). */
export function comPrefixo(erro: unknown, prefixo: string): ErroApi {
  if (erro instanceof ErroApi) return new ErroApi(erro.status, `${prefixo}${erro.message}`);
  return new ErroApi(0, `${prefixo}${erro instanceof Error ? erro.message : 'falha inesperada.'}`);
}
