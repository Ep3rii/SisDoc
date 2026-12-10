import type { Client } from 'pg';
import { identificadorSql } from '../identificador-sql';

/** Contagem exata de linhas por tabela dos esquemas do SisDoc (sem ler conteúdo). */
export async function contarLinhas(cliente: Client): Promise<Map<string, number>> {
  const tabelas = await cliente.query<{ esquema: string; tabela: string }>(`
    SELECT n.nspname AS esquema, c.relname AS tabela
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relkind IN ('r', 'p')
       AND n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND n.nspname <> 'information_schema'
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
     ORDER BY 1, 2`);
  const contagens = new Map<string, number>();
  for (const { esquema, tabela } of tabelas.rows) {
    const resultado = await cliente.query<{ total: string }>(
      `SELECT count(*) AS total FROM ${identificadorSql(esquema)}.${identificadorSql(tabela)}`,
    );
    contagens.set(`${esquema}.${tabela}`, Number(resultado.rows[0].total));
  }
  return contagens;
}

/** Primeira tabela cuja contagem diverge entre as duas medições, ou null quando todas conferem. */
export function compararContagens(esperado: Map<string, number>, obtido: Map<string, number>): string | null {
  const nomes = new Set([...esperado.keys(), ...obtido.keys()]);
  for (const nome of nomes) {
    if (esperado.get(nome) !== obtido.get(nome)) return nome;
  }
  return null;
}
