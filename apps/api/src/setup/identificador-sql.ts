/** Identificador SQL entre aspas duplas, com as aspas internas duplicadas. */
export function identificadorSql(valor: string): string {
  return `"${valor.replaceAll('"', '""')}"`;
}
