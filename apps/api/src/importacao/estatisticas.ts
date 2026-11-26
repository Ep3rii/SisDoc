import type { Client, Pool } from 'pg';

/**
 * Atualiza as estatísticas do núcleo logo depois de uma carga confirmada (arquivo, pull ou desfazer).
 *
 * Sem isso, até o autovacuum analisar as tabelas (até cerca de um minuto, mais em carga grande), a busca
 * por nome usa a estimativa padrão do LIKE e um plano que junta todas as pessoas antes de ordenar:
 * centenas de milissegundos por busca, segundos na fila do pool. O papel do aplicativo não é dono das
 * tabelas e, no PostgreSQL 16, não pode rodar ANALYZE; `nucleo.atualizar_estatisticas()` roda com os
 * direitos do proprietário e só faz ANALYZE (não bloqueia leitura nem escrita).
 *
 * Deve ser chamada fora da transação da carga, depois do COMMIT. Uma falha aqui não desfaz a carga:
 * devolve `false` e o autovacuum acaba analisando as tabelas.
 */
export async function atualizarEstatisticasNucleo(banco: Pool | Client): Promise<boolean> {
  try {
    await banco.query('SELECT nucleo.atualizar_estatisticas()');
    return true;
  } catch {
    return false;
  }
}
