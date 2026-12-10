/** Data e hora locais no formato AAAAMMDD-HHMMSS, usado em nomes de pastas e arquivos. */
export function carimbo(data: Date): string {
  const dois = (valor: number) => String(valor).padStart(2, '0');
  return `${data.getFullYear()}${dois(data.getMonth() + 1)}${dois(data.getDate())}-${dois(data.getHours())}${dois(data.getMinutes())}${dois(data.getSeconds())}`;
}
