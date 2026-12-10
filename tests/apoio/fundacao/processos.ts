import { execFile as execFileCallback } from 'node:child_process';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import * as pty from '@lydell/node-pty';
import { senhaAdmin, senhaAplicativo, senhaMigrador } from './constantes';
import { requisitar } from './http';

export async function portaLivre(): Promise<number> {
  const servidor = net.createServer();
  await new Promise<void>((resolve, reject) => servidor.once('error', reject).listen(0, '127.0.0.1', resolve));
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Porta temporária indisponível.');
  await new Promise<void>((resolve, reject) => servidor.close((erro) => (erro ? reject(erro) : resolve())));
  return endereco.port;
}

/** Variáveis do processo atual, sem as entradas indefinidas, para repassar a processos filhos. */
export function variaveisDoProcesso(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter((entrada): entrada is [string, string] => typeof entrada[1] === 'string'),
  );
}

export type Pergunta = { texto: string; resposta: string };

/** Executável e argumentos para rodar um comando no shell do sistema dentro do pty. */
function shell(comando: string): [string, string[]] {
  return process.platform === 'win32'
    ? [process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe', ['/d', '/s', '/c', comando]]
    : ['/bin/sh', ['-c', comando]];
}

export async function executarInterativo(
  comando: string,
  perguntas: Pergunta[],
  variaveis: Record<string, string> = {},
  segredos: string[] = [senhaMigrador, senhaAplicativo, senhaAdmin],
  prazoMs = 30000,
): Promise<string> {
  const terminal = pty.spawn(...shell(comando), {
    name: 'xterm-color',
    cols: 240,
    rows: 50,
    cwd: process.cwd(),
    env: { ...variaveisDoProcesso(), ...variaveis },
  });
  return new Promise<string>((resolve, reject) => {
    let texto = '';
    let pendente = '';
    let proxima = 0;
    const sanitizar = () => segredos.reduce((valor, senha) => valor.replaceAll(senha, '[segredo fictício]'), texto);
    const prazo = setTimeout(() => {
      terminal.kill();
      reject(new Error(`O comando interativo excedeu o tempo na pergunta ${proxima + 1}: ${sanitizar().slice(-3000)}`));
    }, prazoMs);
    terminal.onData((dados) => {
      texto += dados;
      pendente += dados;
      while (proxima < perguntas.length) {
        const alvo = perguntas[proxima].texto.trimEnd();
        const indice = pendente.indexOf(alvo);
        if (indice < 0) break;
        pendente = pendente.slice(indice + alvo.length);
        terminal.write(`${perguntas[proxima].resposta}\r`);
        proxima += 1;
      }
    });
    terminal.onExit(({ exitCode }) => {
      clearTimeout(prazo);
      if (exitCode !== 0 || proxima !== perguntas.length) {
        reject(
          new Error(`Comando interativo falhou (${exitCode}, pergunta ${proxima + 1}): ${sanitizar().slice(-3000)}`),
        );
      } else {
        resolve(texto);
      }
    });
  });
}

/** Uma tentativa de health; falha de conexão conta como "ainda não respondeu", após uma pausa curta. */
async function respondeu(porta: number, ca: string): Promise<boolean> {
  try {
    return (await requisitar(porta, ca)).status === 200;
  } catch {
    await delay(200);
    return false;
  }
}

async function aguardarResposta(porta: number, ca: string): Promise<void> {
  const limite = Date.now() + 30000;
  while (Date.now() < limite) {
    if (await respondeu(porta, ca)) return;
  }
  throw new Error('O serviço não ficou disponível no prazo.');
}

export async function iniciarServico(porta: number, ca: string, arquivoConfig: string): Promise<() => Promise<void>> {
  const terminal = pty.spawn(...shell('npm start'), {
    name: 'xterm-color',
    cols: 200,
    rows: 40,
    cwd: process.cwd(),
    env: { ...variaveisDoProcesso(), SISDOC_CONFIG: arquivoConfig },
  });
  let saiu = false;
  const termino = new Promise<number>((resolve) =>
    terminal.onExit(({ exitCode }) => {
      saiu = true;
      resolve(exitCode);
    }),
  );
  const encerrar = async () => {
    if (!saiu) {
      terminal.write('\u0003');
      await Promise.race([termino, delay(3000)]);
      if (!saiu) terminal.kill();
      await Promise.race([termino, delay(3000)]);
    }
    if (!saiu) throw new Error('O serviço temporário não foi encerrado.');
  };
  try {
    await aguardarResposta(porta, ca);
  } catch (erro) {
    await encerrar();
    throw erro;
  }
  return encerrar;
}

export const execFile = promisify(execFileCallback);
