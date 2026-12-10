import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import { caminhoSistemaWindows } from '../programas-windows';
import { ErroInstalacao } from './erro-instalacao';
import { GRAVAVEIS_PELO_SERVICO, type Permissoes } from './permissoes';

const execFile = promisify(execFileCallback);

async function sidAtual(): Promise<string> {
  let saida: string;
  try {
    ({ stdout: saida } = await execFile(caminhoSistemaWindows('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], {
      windowsHide: true,
    }));
  } catch {
    throw new ErroInstalacao('Não foi possível identificar a conta Windows que executa a instalação.');
  }
  const sid = saida.match(/S-1-(?:\d+-)+\d+/i)?.[0];
  if (!sid) throw new ErroInstalacao('Não foi possível identificar o SID da conta instaladora.');
  return sid;
}

async function aplicarAcl(diretorio: string, argumentos: string[]): Promise<void> {
  try {
    await execFile(caminhoSistemaWindows('icacls.exe'), [diretorio, ...argumentos], { windowsHide: true });
  } catch {
    throw new ErroInstalacao('Não foi possível aplicar as permissões Windows à instalação.');
  }
}

/** Windows: herança removida na raiz; instalador e SYSTEM com controle total; serviço com leitura (e modificação em pdf/logs). */
export async function permissoesWindows(contaServico: string): Promise<Permissoes> {
  if (!/^S-1-(?:\d+-)+\d+$/i.test(contaServico)) {
    throw new ErroInstalacao('No Windows, informe o SID da conta de serviço (S-1-...).');
  }
  const sidInstalador = await sidAtual();
  if ([sidInstalador.toUpperCase(), 'S-1-5-18', 'S-1-5-32-544'].includes(contaServico.toUpperCase())) {
    throw new ErroInstalacao(
      'Informe um SID de serviço distinto da conta instaladora e sem privilégios administrativos.',
    );
  }
  return {
    raiz: (diretorio) =>
      aplicarAcl(diretorio, [
        '/inheritance:r',
        '/grant:r',
        `*${sidInstalador}:(OI)(CI)F`,
        '*S-1-5-18:(OI)(CI)F',
        `*${contaServico}:RX`,
      ]),
    subdiretorio: async (diretorio, nome) => {
      if (nome === 'backup') return;
      await aplicarAcl(diretorio, [
        '/grant:r',
        `*${contaServico}:(OI)(CI)${GRAVAVEIS_PELO_SERVICO.has(nome) ? 'M' : 'RX'}`,
      ]);
    },
    arquivoConfiguracao: async () => undefined,
  };
}
