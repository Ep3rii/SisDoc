// Remoção do pacote (spec 003, R2; FR-067): apagado ao fim da leitura (conferida, recusa, cancelamento ou
// falha) e, ao subir a API, todo arquivo do diretório que não seja de uma conferência em andamento.
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';

export function caminhoPacote(diretorio: string, cargaId: string): string {
  return path.join(diretorio, `${cargaId}.zip`);
}

export async function apagarPacote(caminho: string): Promise<void> {
  await rm(caminho, { force: true, maxRetries: 5, retryDelay: 100 });
}

/** Apaga os arquivos que não pertencem às cargas indicadas; devolve quantos apagou. */
export async function limparPacotesOrfaos(diretorio: string, cargasAtivas: ReadonlySet<string>): Promise<number> {
  let nomes: string[];
  try {
    nomes = await readdir(diretorio);
  } catch {
    return 0;
  }
  const orfaos = nomes.filter((nome) => !cargasAtivas.has(path.basename(nome, '.zip')) || !nome.endsWith('.zip'));
  for (const nome of orfaos) await rm(path.join(diretorio, nome), { recursive: true, force: true });
  return orfaos.length;
}
