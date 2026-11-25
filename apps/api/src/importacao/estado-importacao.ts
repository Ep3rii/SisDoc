import { createHash } from 'node:crypto';

/** Bloqueio consultivo exclusivo de toda carga (arquivo e pull): nunca há duas gravando ao mesmo tempo. */
export const CHAVE_BLOQUEIO_IMPORTACAO = [1936286851, 3001] as const;

/** Falha esperada de domínio que pode ser apresentada sem detalhes internos do banco. */
export class ErroImportacao extends Error {}

/** Estado transacional incerto: conexões de pool devem ser descartadas pelo chamador. */
export class ErroTransacaoImportacao extends AggregateError {}

/**
 * Identifica o pacote pelos bytes exatos e pelas opções que mudam o resultado (modo, tabela, aba).
 * A confirmação precisa apresentar o mesmo valor da validação.
 */
export function hashPacote(conteudo: Buffer, modo: string, tabela = '', aba = ''): string {
  return createHash('sha256').update(conteudo).update(`\0${modo}\0${tabela}\0${aba}`, 'utf8').digest('hex');
}
