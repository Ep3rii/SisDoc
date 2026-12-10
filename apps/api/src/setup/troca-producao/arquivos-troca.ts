import { execFile as execFileCallback } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { caminhoSistemaWindows } from '../programas-windows';
import { ErroRecriacao } from './erro-recriacao';

const execFile = promisify(execFileCallback);
const windows = process.platform === 'win32';

/** SHA-256 lido por stream: o dump pode ser grande demais para caber num buffer. */
export async function hashArquivo(arquivo: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const parte of createReadStream(arquivo)) hash.update(parte as Buffer);
  return hash.digest('hex');
}

export async function existe(caminho: string): Promise<boolean> {
  try {
    await stat(caminho);
    return true;
  } catch {
    return false;
  }
}

/** Cópia cifrada do dump: DPAPI do usuário atual no Windows; no Linux, permissão só do administrador. */
export async function protegerCopia(dump: string): Promise<string> {
  if (!windows) {
    await chmod(dump, 0o600);
    return dump;
  }
  const destino = `${dump}.dpapi`;
  const script = [
    'Add-Type -AssemblyName System.Security',
    '$bytes = [System.IO.File]::ReadAllBytes($env:SISDOC_DPAPI_ORIGEM)',
    "$cifrado = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser')",
    '[System.IO.File]::WriteAllBytes($env:SISDOC_DPAPI_DESTINO, $cifrado)',
  ].join('; ');
  try {
    await execFile(
      caminhoSistemaWindows('WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { env: { ...process.env, SISDOC_DPAPI_ORIGEM: dump, SISDOC_DPAPI_DESTINO: destino }, windowsHide: true },
    );
  } catch {
    throw new ErroRecriacao('Não foi possível gravar a cópia cifrada (DPAPI) do backup.');
  }
  return destino;
}
