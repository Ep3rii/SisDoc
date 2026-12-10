import path from 'node:path';

/** Ferramentas do Windows por caminho absoluto: o PATH pode trazer homônimos (ex.: whoami do Git). */
export function caminhoSistemaWindows(...partes: string[]): string {
  return path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ...partes);
}
