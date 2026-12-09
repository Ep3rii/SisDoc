// Diferenças de sistema operacional concentradas para as suítes que instalam o SisDoc
// em recursos descartáveis (PostgreSQL temporário e raiz de instalação temporária).
import { spawnSync } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type EmbeddedPostgres from 'embedded-postgres';
import { z } from 'zod';

const windows = process.platform === 'win32';

/**
 * Conta de serviço passada ao instalador: no Windows, SID sem privilégios (LocalService por padrão);
 * nos demais sistemas, o próprio usuário (instalação de usuário único, sem root).
 */
export const contaServicoTeste = windows
  ? z.enum(['S-1-5-19', 'S-1-5-20']).parse(process.env.SISDOC_TEST_SID_SERVICO ?? 'S-1-5-19')
  : os.userInfo().username;

/** Origem pública fictícia do proxy; a API valida Origin contra ela e não termina TLS. */
export const origemTeste = 'https://sisdoc.local';

/**
 * Pasta onde as suítes criam raízes de instalação descartáveis. O instalador recusa raízes dentro
 * da pasta pessoal; no Windows o temporário fica no perfil, então usa-se a pasta pública.
 */
export async function pastaInstalacaoTeste(temporario: string): Promise<string> {
  if (!windows) return realpath(temporario);
  if (!process.env.PUBLIC)
    throw new Error('A verificação de instalação no Windows requer a pasta pública local (PUBLIC).');
  return realpath(process.env.PUBLIC);
}

/**
 * Inicia o PostgreSQL descartável já inicializado. No Windows usa pg_ctl, que reduz o token
 * administrativo (o postgres direto se recusa a rodar como administrador); nos demais, start().
 * Devolve a função que o encerra.
 */
export async function iniciarPostgres(
  postgres: EmbeddedPostgres,
  diretorio: string,
  porta: number,
): Promise<() => Promise<void>> {
  if (!windows) {
    await postgres.start();
    return () => postgres.stop();
  }
  const { pg_ctl } = createRequire(import.meta.url)('@embedded-postgres/windows-x64') as { pg_ctl: string };
  const controlar = (argumentos: string[]) => {
    const resultado = spawnSync(pg_ctl, argumentos, { stdio: 'ignore', windowsHide: true, timeout: 35000 });
    if (resultado.error) throw resultado.error;
    if (resultado.status !== 0) throw new Error(`pg_ctl falhou com código ${resultado.status}.`);
  };
  controlar([
    '-D',
    diretorio,
    '-w',
    '-t',
    '30',
    '-l',
    path.join(path.dirname(diretorio), 'postgres.log'),
    '-o',
    `-p ${porta} -c listen_addresses=127.0.0.1`,
    'start',
  ]);
  return async () => controlar(['-D', diretorio, '-m', 'fast', '-w', 'stop']);
}
