import { execFile as execFileCallback } from 'node:child_process';
import { chmod, chown } from 'node:fs/promises';
import { promisify } from 'node:util';
import { ErroInstalacao } from './erro-instalacao';
import { GRAVAVEIS_PELO_SERVICO, type Permissoes } from './permissoes';

const execFile = promisify(execFileCallback);

async function idSistema(argumento: '-u' | '-g', conta: string): Promise<number> {
  try {
    const { stdout } = await execFile('id', [argumento, conta]);
    const valor = Number(stdout.trim());
    if (!Number.isInteger(valor) || valor < 0) throw new Error('id inválido');
    return valor;
  } catch {
    throw new ErroInstalacao('Não foi possível localizar o usuário de serviço informado.');
  }
}

/**
 * Linux/Unix: raiz e config do administrador com leitura pelo grupo do serviço; pdf/logs do serviço;
 * backup só do administrador. Como root, o administrador é root e o serviço é outra conta; sem root,
 * só é aceita instalação de usuário único (serviço = próprio usuário), que não exige trocar dono.
 */
export async function permissoesPosix(contaServico: string): Promise<Permissoes> {
  if (!/^[a-z_][a-z0-9_-]{0,31}\$?$/.test(contaServico)) {
    throw new ErroInstalacao('Informe o nome de um usuário do sistema para o serviço.');
  }
  const uid = await idSistema('-u', contaServico);
  const gid = await idSistema('-g', contaServico);
  if (uid === 0 || gid === 0) {
    throw new ErroInstalacao(
      'O usuário de serviço não pode ser root nem pertencer ao grupo root como grupo principal.',
    );
  }
  const atual = process.getuid?.();
  if (atual !== 0 && atual !== uid) {
    throw new ErroInstalacao(
      'Execute a instalação como root (sudo) ou informe o próprio usuário como conta de serviço.',
    );
  }
  const administrador = atual === 0 ? 0 : uid;
  const grupoAdministrador = atual === 0 ? 0 : gid;
  const aplicar = async (alvo: string, dono: number, grupo: number, modo: number) => {
    try {
      await chown(alvo, dono, grupo);
      await chmod(alvo, modo);
    } catch {
      throw new ErroInstalacao('Não foi possível aplicar dono e permissões às pastas da instalação.');
    }
  };
  return {
    raiz: (diretorio) => aplicar(diretorio, administrador, gid, 0o750),
    subdiretorio: (diretorio, nome) => {
      if (nome === 'backup') return aplicar(diretorio, administrador, grupoAdministrador, 0o700);
      if (GRAVAVEIS_PELO_SERVICO.has(nome)) return aplicar(diretorio, uid, gid, 0o700);
      return aplicar(diretorio, administrador, gid, 0o750);
    },
    arquivoConfiguracao: (arquivo) => aplicar(arquivo, administrador, gid, 0o640),
  };
}
