import { open } from 'node:fs/promises';

/** Grava o arquivo sem sobrescrever nada e com permissão só do administrador. */
export async function gravarExclusivo(destino: string, conteudo: string): Promise<void> {
  const arquivoAberto = await open(destino, 'wx', 0o600);
  try {
    await arquivoAberto.writeFile(conteudo, 'utf8');
    await arquivoAberto.sync();
  } finally {
    await arquivoAberto.close();
  }
}
