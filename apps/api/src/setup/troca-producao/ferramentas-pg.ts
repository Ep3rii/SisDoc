import { execFile as execFileCallback, spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { ErroRecriacao } from './erro-recriacao';

const execFile = promisify(execFileCallback);
const windows = process.platform === 'win32';

/** Ferramentas do PostgreSQL. A saída de erro vai para um arquivo da pasta da operação, nunca para o log. */
export class FerramentasPg {
  constructor(
    private readonly binarios: string,
    private readonly pastaErros: () => string,
  ) {}

  executavel(programa: string): string {
    return path.join(this.binarios, windows ? `${programa}.exe` : programa);
  }

  async executar(programa: string, argumentos: string[], senha?: string, prefixo: string[] = []): Promise<string> {
    const [comando, ...antes] = prefixo.length ? prefixo : [this.executavel(programa)];
    const todos = prefixo.length ? [...antes, this.executavel(programa), ...argumentos] : argumentos;
    try {
      const { stdout } = await execFile(comando, todos, {
        env: { ...process.env, ...(senha ? { PGPASSWORD: senha } : {}), PGCONNECT_TIMEOUT: '10' },
        windowsHide: true,
        maxBuffer: 256 * 1024 * 1024,
      });
      return stdout;
    } catch (erro) {
      const stderr = erro && typeof erro === 'object' && 'stderr' in erro ? String(erro.stderr) : '';
      const destino = path.join(this.pastaErros(), `erro-${programa}-${Date.now()}.txt`);
      await writeFile(destino, stderr, { mode: 0o600 }).catch(() => undefined);
      throw new ErroRecriacao(`${programa} falhou; detalhes técnicos em ${destino}.`);
    }
  }

  /**
   * pg_ctl start deixa o servidor rodando com os descritores herdados; com pipes, o processo-pai nunca
   * veria o fim da saída. Por isso roda sem stdio (o servidor escreve no -l) e só o código de saída conta.
   */
  async controlar(argumentos: string[], prefixo: string[] = []): Promise<void> {
    const [comando, ...antes] = prefixo.length ? prefixo : [this.executavel('pg_ctl')];
    const todos = prefixo.length ? [...antes, this.executavel('pg_ctl'), ...argumentos] : argumentos;
    const codigo = await new Promise<number | null>((resolve) => {
      const filho = spawn(comando, todos, { stdio: 'ignore', windowsHide: true });
      filho.once('error', () => resolve(-1));
      filho.once('exit', (valor) => resolve(valor));
    });
    if (codigo !== 0)
      throw new ErroRecriacao(`pg_ctl falhou (código ${codigo}); veja postgres.log na pasta da verificação.`);
  }

  async versao(programa: string): Promise<number> {
    const saida = await this.executar(programa, ['--version']);
    const versao = Number(/(\d+)(?:\.\d+)?/.exec(saida)?.[1]);
    if (!Number.isInteger(versao)) throw new ErroRecriacao(`Não foi possível ler a versão de ${programa}.`);
    return versao;
  }
}
