import { mkdir, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { Permissoes } from './permissoes';
import { permissoesPosix } from './permissoes-posix';
import { permissoesWindows } from './permissoes-windows';

const SUBDIRETORIOS = ['config', 'pdf', 'logs', 'backup', 'chromium', 'pacotes'] as const;

/** Tudo o que a instalação criou, na ordem de criação; a limpeza desfaz na ordem inversa. */
export type Criado = { caminho: string; tipo: 'arquivo' | 'diretorio' };

export function prepararPermissoes(contaServico: string): Promise<Permissoes> {
  return process.platform === 'win32' ? permissoesWindows(contaServico) : permissoesPosix(contaServico);
}

export async function criarDiretorios(raiz: string, permissoes: Permissoes, criados: Criado[]): Promise<void> {
  await mkdir(raiz);
  criados.push({ caminho: raiz, tipo: 'diretorio' });
  await permissoes.raiz(raiz);
  for (const nome of SUBDIRETORIOS) {
    const diretorio = path.join(raiz, nome);
    await mkdir(diretorio);
    criados.push({ caminho: diretorio, tipo: 'diretorio' });
    await permissoes.subdiretorio(diretorio, nome);
  }
}

export async function limparCriados(criados: Criado[]): Promise<void> {
  for (const item of [...criados].reverse()) {
    if (item.tipo === 'arquivo') await unlink(item.caminho);
    else await rmdir(item.caminho);
  }
}
