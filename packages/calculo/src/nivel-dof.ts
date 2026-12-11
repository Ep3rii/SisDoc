/** Extrai nível anterior ao hífen, omitindo referência DA e sinalizando formato não reconhecido. */
export function nivelDof(referencia: string): { nivel: string; avisos: string[] } {
  const valor = referencia.trim();
  if (!valor || valor.toUpperCase().startsWith('DA')) return { nivel: '', avisos: [] };
  const separador = valor.indexOf('-');
  if (separador <= 0) return { nivel: '', avisos: ['Referência sem hífen; confira o nível.'] };
  return { nivel: valor.slice(0, separador), avisos: [] };
}
