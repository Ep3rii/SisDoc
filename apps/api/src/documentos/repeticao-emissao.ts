import { DatabaseError } from 'pg';
import { concluir, FalhaComDesfazimento } from './resultado-transacao';

/** Duas emissões concorrentes com a mesma chave: a perdedora relê a emissão já gravada. */
export function chaveDeEmissaoRepetida(erro: unknown): boolean {
  return erro instanceof DatabaseError && erro.code === '23505' && erro.constraint === 'emissao_chave_idempotencia_key';
}

/**
 * Executa a tentativa completa de emissão; só o conflito na chave idempotente permite uma nova tentativa, que
 * relê a emissão já gravada. A segunda tentativa fica fora do `try`: um novo erro sobe como está.
 */
export async function emitirComUmaRepeticao<T>(tentar: () => Promise<T>): Promise<T> {
  try {
    return await tentar();
  } catch (erro) {
    // A transação já foi desfeita; a recusa chega ao operador com a mensagem dela (409), não como erro interno.
    if (erro instanceof FalhaComDesfazimento) return concluir({ falha: erro.falha });
    if (chaveDeEmissaoRepetida(erro)) return tentar();
    throw erro;
  }
}
