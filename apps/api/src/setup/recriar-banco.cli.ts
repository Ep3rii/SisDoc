// npm run recriar-banco — troca guiada do banco da Produção (contracts/troca-producao.md).
// Só depois do ensaio em ambiente descartável e com autorização explícita do responsável.
import { execFile as execFileCallback } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { arquivoConfiguracao, raizRepositorio } from '../configuracao';
import { EntradaInterativa } from '../entrada-interativa';
import { caminhoSistemaWindows } from './programas-windows';
import { arquivoProvisionamento, lerProvisionamento, type Provisionamento } from './provisionamento';
import {
  ErroRecriacao,
  type InteracaoTroca,
  recriarBanco,
  type ResultadoRecriacao,
  type ServicosTroca,
} from './recriar-banco';

const execFile = promisify(execFileCallback);
const windows = process.platform === 'win32';

function binariosPgPadrao(): string {
  if (process.env.SISDOC_PG_BIN) return process.env.SISDOC_PG_BIN;
  return windows ? 'C:\\Program Files\\PostgreSQL\\16\\bin' : '/usr/lib/postgresql/16/bin';
}

function caddyfilePadrao(): string {
  if (process.env.SISDOC_CADDYFILE) return process.env.SISDOC_CADDYFILE;
  return windows
    ? path.win32.join(process.env.ProgramData ?? 'C:\\ProgramData', 'SisDoc', 'proxy', 'Caddyfile')
    : '/etc/caddy/Caddyfile';
}

async function powershell(comando: string): Promise<string> {
  const exe = caminhoSistemaWindows('WindowsPowerShell', 'v1.0', 'powershell.exe');
  const { stdout } = await execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', comando], { windowsHide: true });
  return stdout.trim();
}

/** SisDoc, SisDocCaddy e PostgreSQL como serviços WinSW. */
function servicosWindows(): ServicosTroca {
  return {
    async verificarPresentes() {
      try {
        await powershell("Get-Service -Name 'SisDoc','SisDocCaddy','postgresql-x64-16' -ErrorAction Stop | Out-Null");
      } catch {
        throw new ErroRecriacao('Os serviços SisDoc, SisDocCaddy e postgresql-x64-16 precisam existir.');
      }
    },
    async parar() {
      await powershell('Stop-Service SisDocCaddy -ErrorAction Stop; Stop-Service SisDoc -ErrorAction Stop');
      const estado = await powershell("(Get-Service 'SisDoc','SisDocCaddy' | Where-Object Status -ne 'Stopped').Count");
      if (estado !== '0') throw new ErroRecriacao('Os serviços não pararam.');
    },
    async iniciar() {
      await powershell('Start-Service SisDoc -ErrorAction Stop; Start-Service SisDocCaddy -ErrorAction Stop');
    },
  };
}

/** sisdoc, caddy e postgresql como unidades do systemd. */
function servicosLinux(): ServicosTroca {
  const systemctl = (...argumentos: string[]) => execFile('systemctl', argumentos);
  return {
    async verificarPresentes() {
      try {
        await systemctl('cat', 'sisdoc', 'caddy', 'postgresql');
      } catch {
        throw new ErroRecriacao('Os serviços sisdoc, caddy e postgresql precisam existir.');
      }
    },
    async parar() {
      await systemctl('stop', 'caddy', 'sisdoc');
    },
    async iniciar() {
      await systemctl('start', 'sisdoc', 'caddy');
    },
  };
}

/** SisDoc, SisDocCaddy e PostgreSQL: WinSW no Windows, systemd no Linux. */
function servicosDoSistema(): ServicosTroca {
  return windows ? servicosWindows() : servicosLinux();
}

async function git(repositorio: string, ...argumentos: string[]): Promise<string> {
  const { stdout } = await execFile('git', ['-C', repositorio, ...argumentos], { windowsHide: true });
  return stdout.trim();
}

async function lerProvisionamentoDaTroca(): Promise<Provisionamento> {
  try {
    return await lerProvisionamento(arquivoProvisionamento());
  } catch (erro) {
    throw new ErroRecriacao(
      `${erro instanceof Error ? erro.message : 'Provisionamento ilegível.'} Corrija o arquivo antes de recriar o banco.`,
    );
  }
}

function interacaoDoTerminal(entrada: EntradaInterativa): InteracaoTroca {
  return {
    confirmar: async (texto, esperado) => (await entrada.perguntar(texto)).trim() === esperado,
    informar: (texto) => process.stdout.write(`${texto}\n`),
  };
}

/** A troca só roda a partir de main limpo e compilado. */
function verificacaoDoCheckout(repositorio: string): () => Promise<void> {
  return async () => {
    const ramo = await git(repositorio, 'rev-parse', '--abbrev-ref', 'HEAD');
    const pendencias = await git(repositorio, 'status', '--porcelain');
    if (ramo !== 'main' || pendencias !== '')
      throw new ErroRecriacao('O checkout precisa estar em main, sem alterações locais.');
    if (!existsSync(path.join(repositorio, 'apps', 'api', 'dist', 'esquema', 'esquema.sql'))) {
      throw new ErroRecriacao('Compile o código (npm run build) antes de recriar o banco.');
    }
  };
}

function imprimirResultado(resultado: ResultadoRecriacao): void {
  process.stdout.write(
    `\nResultado: ${resultado.situacao}. Log: ${resultado.arquivoLog}\n` +
      (resultado.indisponibilidadeMs === null
        ? ''
        : `Indisponibilidade: ${Math.round(resultado.indisponibilidadeMs / 60000)} min.\n`),
  );
  if (resultado.situacao !== 'concluida') {
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'Próximos passos: registre a aprovação de cada modelo (npm run aprovar-modelo DOF, DTC_IPAM, DTC_COMISSIONADO, DTC_INSS),\n' +
      'configure o pull e faça a primeira carga (docs/OPERACAO.md). Guarde a pasta da operação até o responsável decidir o descarte.\n',
  );
}

async function executar(): Promise<void> {
  const entrada = new EntradaInterativa('A recriação do banco exige um terminal interativo.');
  try {
    const repositorio = await raizRepositorio();
    const raiz = path.dirname(path.dirname(arquivoConfiguracao()));
    const provisionamento = await lerProvisionamentoDaTroca();
    const commitAnterior = await git(repositorio, 'rev-parse', '--short', 'ORIG_HEAD').catch(() => undefined);
    process.stdout.write(
      'Recriação do banco do SisDoc pelo esquema novo (spec 000-baseline).\n' +
        `Instalação atual: ${raiz}\nBanco: ${provisionamento.nome} em ${provisionamento.host}:${provisionamento.porta}\n` +
        'O banco novo começa sem servidores e mantém só os usuários e as senhas. Tudo o mais é descartado,\n' +
        'depois de um backup verificado por restauração completa. Cada passo destrutivo pede confirmação.\n',
    );
    const contaPadrao = windows ? 'S-1-5-19' : 'sisdoc';
    const contaServico =
      (
        await entrada.perguntar(`${windows ? 'SID da conta do serviço' : 'Usuário do serviço'} [${contaPadrao}]: `)
      ).trim() || contaPadrao;
    const resultado = await recriarBanco({
      raiz,
      caddyfile: caddyfilePadrao(),
      provisionamento,
      binariosPg: binariosPgPadrao(),
      contaServico,
      servicos: servicosDoSistema(),
      commitAnterior,
      interacao: interacaoDoTerminal(entrada),
      verificarCheckout: verificacaoDoCheckout(repositorio),
    });
    imprimirResultado(resultado);
  } finally {
    entrada.fechar();
  }
}

executar().catch((erro: unknown) => {
  const mensagem =
    erro instanceof ErroRecriacao
      ? erro.message
      : erro instanceof Error && erro.name === 'AbortError'
        ? 'Recriação cancelada.'
        : 'A recriação falhou antes de alterar o banco.';
  process.stderr.write(`${mensagem}\n`);
  process.exitCode = 1;
});
