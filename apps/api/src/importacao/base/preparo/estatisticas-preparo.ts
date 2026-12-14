// ANALYZE do preparo depois da carga de cada planilha (spec 003, R5). O papel do aplicativo não é dono das
// tabelas; a função do banco roda com SECURITY DEFINER.
import type { ClienteSql } from './escritor-preparo';

export async function atualizarEstatisticasPreparo(cliente: ClienteSql): Promise<void> {
  await cliente.query('SELECT preparo.atualizar_estatisticas()');
}
