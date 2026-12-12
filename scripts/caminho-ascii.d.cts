/** Indica se o caminho só tem caracteres ASCII, como exige o PostgreSQL embutido. */
export function ascii(caminho: string): boolean;
/** Nome curto 8.3 da pasta no Windows; lança se o PowerShell falhar. */
export function caminhoCurtoWindows(diretorio: string): string;
