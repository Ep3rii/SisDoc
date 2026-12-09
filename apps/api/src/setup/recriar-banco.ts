// Troca do banco da Produção pelo esquema novo (spec 000-baseline, contracts/troca-producao.md).
// Roteiro em 9 passos com backup verificado, preservação dos usuários e reversão guiada.
// Nada aqui grava dado pessoal no log: só passos, horários, contagens, tamanhos e hashes.
import { execFile as execFileCallback, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  appendFile,
  chmod,
  copyFile,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { z } from 'zod';
import { ARQUIVO_ESQUEMA } from '../esquema/esquema';
import { lerUsuariosDoBanco, sha256 } from './arquivo-usuarios';
import { instalar } from './instalador';
import type { Provisionamento } from './provisionamento';

const execFile = promisify(execFileCallback);
const windows = process.platform === 'win32';

export class ErroRecriacao extends Error {}

/** Serviços do sistema operacional (SisDoc, proxy e PostgreSQL). */
export interface ServicosTroca {
  verificarPresentes(): Promise<void>;
  parar(): Promise<void>;
  iniciar(): Promise<void>;
}

/** Terminal do administrador. `confirmar` devolve true só quando a resposta é exatamente `esperado`. */
export interface InteracaoTroca {
  confirmar(texto: string, esperado: string): Promise<boolean>;
  informar(texto: string): void;
}

export interface OpcoesRecriacao {
  /** Raiz da instalação atual (pasta com config, pdf, logs, backup). */
  raiz: string;
  caddyfile: string;
  provisionamento: Provisionamento;
  /** Pasta com pg_dump, pg_restore, initdb e pg_ctl do PostgreSQL 16. */
  binariosPg: string;
  /** Conta do serviço passada ao instalador (SID no Windows, usuário no Linux). */
  contaServico: string;
  servicos: ServicosTroca;
  interacao: InteracaoTroca;
  /** Pré-condição do checkout (main limpo e compilado); o CLI verifica, os testes não. */
  verificarCheckout?: () => Promise<void>;
  /** Passo 8: saúde da aplicação depois de subir os serviços. Padrão: loopback e HTTPS. */
  verificarSaude?: (porta: number, origemPublica: string, interacao: InteracaoTroca) => Promise<void>;
  /** Chamado ao fim de cada passo concluído (usado pelo ensaio para forçar falhas). */
  aoConcluirPasso?: (passo: number) => Promise<void> | void;
  /** Commit anterior à atualização, citado nas instruções de reversão. */
  commitAnterior?: string;
  agora?: () => Date;
}

export interface ResultadoRecriacao {
  situacao: 'concluida' | 'revertida' | 'falhou';
  pastaOperacao: string;
  arquivoLog: string;
  /** Do passo 4 (parada) ao passo 8 (serviços de volta) ou ao fim da reversão. */
  indisponibilidadeMs: number | null;
  usuarios: number;
  hashDump: string;
  hashUsuarios: string;
  /** Última falha, já sem dado pessoal. */
  falha?: string;
}

/** Leitura tolerante da configuração atual: só os campos que o instalador reaproveita. */
const configuracaoAnteriorSchema = z.object({
  porta: z.number().int().min(1).max(65535),
  banco: z.object({
    host: z.string().min(1),
    porta: z.number().int().min(1).max(65535),
    nome: z.string().min(1),
    usuario: z.string().min(1),
    senha: z.string().min(1),
  }),
  proxy: z.object({ origemPublica: z.string().min(1) }),
  seguranca: z.object({ listaSenhas: z.string().min(1) }),
  processos: z.object({ mascaras: z.array(z.string()) }).optional(),
});
type ConfiguracaoAnterior = z.infer<typeof configuracaoAnteriorSchema>;

export function carimbo(data: Date): string {
  const dois = (valor: number) => String(valor).padStart(2, '0');
  return `${data.getFullYear()}${dois(data.getMonth() + 1)}${dois(data.getDate())}-${dois(data.getHours())}${dois(data.getMinutes())}${dois(data.getSeconds())}`;
}

function identificadorSql(valor: string): string {
  return `"${valor.replaceAll('"', '""')}"`;
}

async function hashArquivo(arquivo: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const parte of createReadStream(arquivo)) hash.update(parte as Buffer);
  return hash.digest('hex');
}

async function existe(caminho: string): Promise<boolean> {
  try {
    await stat(caminho);
    return true;
  } catch {
    return false;
  }
}

async function portaLivre(): Promise<number> {
  return new Promise((resolve, reject) => {
    const servidor = net.createServer();
    servidor.once('error', reject);
    servidor.listen(0, '127.0.0.1', () => {
      const endereco = servidor.address();
      servidor.close(() =>
        endereco && typeof endereco === 'object' ? resolve(endereco.port) : reject(new Error('porta')),
      );
    });
  });
}

/** Ferramentas do PostgreSQL. A saída de erro vai para um arquivo da pasta da operação, nunca para o log. */
class FerramentasPg {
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

/** Contagem exata de linhas por tabela dos esquemas do SisDoc (sem ler conteúdo). */
export async function contarLinhas(cliente: Client): Promise<Map<string, number>> {
  const tabelas = await cliente.query<{ esquema: string; tabela: string }>(`
    SELECT n.nspname AS esquema, c.relname AS tabela
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relkind IN ('r', 'p')
       AND n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND n.nspname <> 'information_schema'
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
     ORDER BY 1, 2`);
  const contagens = new Map<string, number>();
  for (const { esquema, tabela } of tabelas.rows) {
    const resultado = await cliente.query<{ total: string }>(
      `SELECT count(*) AS total FROM ${identificadorSql(esquema)}.${identificadorSql(tabela)}`,
    );
    contagens.set(`${esquema}.${tabela}`, Number(resultado.rows[0].total));
  }
  return contagens;
}

function compararContagens(esperado: Map<string, number>, obtido: Map<string, number>): string | null {
  const nomes = new Set([...esperado.keys(), ...obtido.keys()]);
  for (const nome of nomes) {
    if (esperado.get(nome) !== obtido.get(nome)) return nome;
  }
  return null;
}

/** Remove todos os esquemas do proprietário (e seus objetos); o banco, o dono e os privilégios dele ficam. */
export async function esvaziarBanco(cliente: Client): Promise<void> {
  await cliente.query('BEGIN');
  try {
    await cliente.query("SET LOCAL lock_timeout = '30s'");
    const esquemas = await cliente.query<{ nome: string }>(`
      SELECT nspname AS nome FROM pg_namespace
       WHERE nspowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)
         AND nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND nspname NOT IN ('information_schema', 'public')`);
    for (const { nome } of esquemas.rows) await cliente.query(`DROP SCHEMA ${identificadorSql(nome)} CASCADE`);
    await cliente.query('COMMIT');
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    throw erro;
  }
  const vazio = await cliente.query<{ vazio: boolean }>(`
    SELECT NOT EXISTS (
      SELECT 1 FROM pg_namespace n WHERE n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND n.nspname NOT IN ('information_schema', 'public')
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
    ) AS vazio`);
  if (!vazio.rows[0].vazio)
    throw new ErroRecriacao('O banco ainda tem esquemas ou objetos de outro dono; nada mais foi alterado.');
}

/** Tabelas declaradas no esquema consolidado; a verificação final exige exatamente estas. */
async function tabelasDoEsquema(): Promise<Set<string>> {
  const texto = await readFile(ARQUIVO_ESQUEMA, 'utf8');
  return new Set([...texto.matchAll(/^CREATE TABLE (\w+)\.(\w+) \(/gm)].map((item) => `${item[1]}.${item[2]}`));
}

/** Health em loopback (obrigatório) e no endereço HTTPS público (ou confirmação do operador no navegador). */
export async function verificarSaudePadrao(
  porta: number,
  origemPublica: string,
  interacao: InteracaoTroca,
): Promise<void> {
  await aguardarSaude(`http://127.0.0.1:${porta}/api/v1/health`);
  try {
    await aguardarSaude(`${origemPublica}/api/v1/health`, 15000);
  } catch {
    const confirmado = await interacao.confirmar(
      `O Node não validou ${origemPublica} (o certificado interno pode não estar no repositório do Node).\n` +
        `Abra ${origemPublica}/api/v1/health no navegador de um operador e digite OK se respondeu normalmente: `,
      'OK',
    );
    if (!confirmado) throw new ErroRecriacao('O endereço HTTPS não foi confirmado.');
  }
}

export async function aguardarSaude(url: string, limiteMs = 60000): Promise<void> {
  const fim = Date.now() + limiteMs;
  for (;;) {
    try {
      const resposta = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (resposta.status === 200) return;
    } catch {
      // serviço ainda subindo
    }
    if (Date.now() > fim) throw new ErroRecriacao(`Sem resposta 200 em ${url}.`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

/** Cópia cifrada do dump: DPAPI do usuário atual no Windows; no Linux, permissão só do administrador. */
async function protegerCopia(dump: string): Promise<string> {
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
      path.win32.join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      ),
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { env: { ...process.env, SISDOC_DPAPI_ORIGEM: dump, SISDOC_DPAPI_DESTINO: destino }, windowsHide: true },
    );
  } catch {
    throw new ErroRecriacao('Não foi possível gravar a cópia cifrada (DPAPI) do backup.');
  }
  return destino;
}

/**
 * Restaura o dump num cluster PostgreSQL temporário (porta livre, só loopback, dentro da pasta da operação)
 * e compara a contagem de linhas de cada tabela com a do banco de origem. O cluster é apagado em seguida.
 */
async function verificarRestauracao(
  pg: FerramentasPg,
  dump: string,
  pasta: string,
  nomeBanco: string,
  papeis: string[],
  esperado: Map<string, number>,
): Promise<void> {
  const raizCluster = path.join(pasta, 'verificacao-restauracao');
  const dados = path.join(raizCluster, 'dados');
  await mkdir(raizCluster, { mode: 0o700 });
  const senha = randomBytes(24).toString('hex');
  const arquivoSenha = path.join(raizCluster, 'senha.txt');
  await writeFile(arquivoSenha, senha, { mode: 0o600 });
  // Como root no Linux, initdb e pg_ctl precisam de outra conta: usa a conta postgres do pacote.
  const prefixo = !windows && process.getuid?.() === 0 ? ['runuser', '-u', 'postgres', '--'] : [];
  if (prefixo.length) await execFile('chown', ['-R', 'postgres:postgres', raizCluster]);
  const porta = await portaLivre();
  let iniciado = false;
  try {
    await pg.executar(
      'initdb',
      [
        '-D',
        dados,
        '-U',
        'postgres',
        `--pwfile=${arquivoSenha}`,
        '-A',
        'scram-sha-256',
        '-E',
        'UTF8',
        '--locale=C',
        '--no-instructions',
      ],
      undefined,
      prefixo,
    );
    await rm(arquivoSenha, { force: true });
    iniciado = true;
    await pg.controlar(
      [
        '-D',
        dados,
        '-w',
        '-t',
        '60',
        '-l',
        path.join(raizCluster, 'postgres.log'),
        // Só TCP em loopback: sem socket Unix (o diretório padrão dos pacotes pode não ser gravável).
        '-o',
        `-p ${porta} -c listen_addresses=127.0.0.1${windows ? '' : " -c unix_socket_directories=''"}`,
        'start',
      ],
      prefixo,
    );
    const administrador = new Client({
      host: '127.0.0.1',
      port: porta,
      database: 'postgres',
      user: 'postgres',
      password: senha,
    });
    await administrador.connect();
    try {
      for (const papel of new Set(papeis)) await administrador.query(`CREATE ROLE ${identificadorSql(papel)} NOLOGIN`);
      await administrador.query(`CREATE DATABASE ${identificadorSql(nomeBanco)} OWNER ${identificadorSql(papeis[0])}`);
    } finally {
      await administrador.end();
    }
    await pg.executar(
      'pg_restore',
      [
        '-h',
        '127.0.0.1',
        '-p',
        String(porta),
        '-U',
        'postgres',
        '-d',
        nomeBanco,
        '--single-transaction',
        '--exit-on-error',
        dump,
      ],
      senha,
    );
    const restaurado = new Client({
      host: '127.0.0.1',
      port: porta,
      database: nomeBanco,
      user: 'postgres',
      password: senha,
    });
    await restaurado.connect();
    try {
      const divergente = compararContagens(esperado, await contarLinhas(restaurado));
      if (divergente) throw new ErroRecriacao(`A restauração de teste divergiu do banco na tabela ${divergente}.`);
    } finally {
      await restaurado.end();
    }
  } catch (erro) {
    // Mantém o log do servidor temporário para diagnóstico (pasta só do administrador).
    await copyFile(path.join(raizCluster, 'postgres.log'), path.join(pasta, 'verificacao-postgres.log')).catch(
      () => undefined,
    );
    throw erro;
  } finally {
    if (iniciado) await pg.controlar(['-D', dados, '-m', 'fast', '-w', 'stop'], prefixo).catch(() => undefined);
    await rm(raizCluster, { recursive: true, force: true });
  }
}

/** Grava o arquivo de usuários sem sobrescrever nada e com permissão só do administrador. */
async function gravarExclusivo(destino: string, conteudo: string): Promise<void> {
  const handle = await open(destino, 'wx', 0o600);
  try {
    await handle.writeFile(conteudo, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Executa o roteiro completo. Falha antes do passo 4 não muda nada; a partir dele, oferece a reversão. */
export async function recriarBanco(opcoes: OpcoesRecriacao): Promise<ResultadoRecriacao> {
  const agora = opcoes.agora ?? (() => new Date());
  const { interacao, provisionamento } = opcoes;
  const raiz = path.resolve(opcoes.raiz);
  const marca = carimbo(agora());
  const raizArquivada = `${raiz}-anterior-${marca}`;
  let pastaOperacao = path.join(raiz, 'backup', `recriar-banco-${marca}`);
  const nomeOperacao = path.basename(pastaOperacao);
  const linhas: string[] = [];
  const registrar = async (texto: string) => {
    const linha = `${agora().toISOString()} ${texto}`;
    linhas.push(linha);
    interacao.informar(texto);
    await appendFile(path.join(pastaOperacao, 'recriar-banco.log'), `${linha}\n`, { mode: 0o600 }).catch(
      () => undefined,
    );
  };
  const pg = new FerramentasPg(opcoes.binariosPg, () => pastaOperacao);
  const conectar = async () => {
    const cliente = new Client({
      host: provisionamento.host,
      port: provisionamento.porta,
      database: provisionamento.nome,
      user: provisionamento.proprietario.usuario,
      password: provisionamento.proprietario.senha,
      connectionTimeoutMillis: 5000,
    });
    cliente.on('error', () => undefined);
    try {
      await cliente.connect();
    } catch {
      await cliente.end().catch(() => undefined);
      throw new ErroRecriacao('Não foi possível conectar ao banco com a credencial do papel proprietário.');
    }
    return cliente;
  };
  const concluir = async (passo: number) => {
    await opcoes.aoConcluirPasso?.(passo);
  };

  // Pré-condições: qualquer falha aqui encerra sem mudar nada.
  await opcoes.verificarCheckout?.();
  await opcoes.servicos.verificarPresentes();
  let configuracao: ConfiguracaoAnterior;
  try {
    configuracao = configuracaoAnteriorSchema.parse(
      JSON.parse((await readFile(path.join(raiz, 'config', 'aplicacao.json'), 'utf8')).replace(/^\uFEFF/, '')),
    );
  } catch {
    throw new ErroRecriacao('Não foi possível ler a configuração da instalação atual.');
  }
  if (configuracao.banco.nome !== provisionamento.nome || configuracao.banco.porta !== provisionamento.porta) {
    throw new ErroRecriacao('O provisionamento e a configuração da instalação apontam para bancos diferentes.');
  }
  if (await existe(raizArquivada))
    throw new ErroRecriacao('A pasta de arquivamento já existe; aguarde um segundo e tente de novo.');
  if (!(await existe(opcoes.caddyfile))) throw new ErroRecriacao('Caddyfile não encontrado.');
  for (const programa of ['pg_dump', 'pg_restore', 'initdb', 'pg_ctl']) {
    if ((await pg.versao(programa)) !== 16) throw new ErroRecriacao(`${programa} precisa ser do PostgreSQL 16.`);
  }
  let tamanhoBanco: number;
  {
    const cliente = await conectar();
    try {
      const versao = await cliente.query<{ v: string }>("SELECT current_setting('server_version_num') AS v");
      if (Math.floor(Number(versao.rows[0].v) / 10000) !== 16)
        throw new ErroRecriacao('O servidor não é PostgreSQL 16.');
      tamanhoBanco = Number(
        (await cliente.query<{ t: string }>('SELECT pg_database_size(current_database()) AS t')).rows[0].t,
      );
    } finally {
      await cliente.end();
    }
  }
  const disco = await statfs(raiz);
  if (disco.bavail * disco.bsize < tamanhoBanco * 3) {
    throw new ErroRecriacao('Espaço livre em disco menor que 3 vezes o tamanho do banco atual.');
  }
  await mkdir(pastaOperacao, { mode: 0o700 });
  await registrar(
    `Início da recriação do banco ${provisionamento.nome} (${(tamanhoBanco / 1048576).toFixed(1)} MB). Pasta: ${pastaOperacao}`,
  );

  // Passo 1: backup no mesmo instantâneo usado para contar as linhas, verificado por restauração completa.
  const dump = path.join(pastaOperacao, 'sisdoc.dump');
  let contagens: Map<string, number>;
  {
    const cliente = await conectar();
    try {
      await cliente.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const instantaneo = (await cliente.query<{ id: string }>('SELECT pg_export_snapshot() AS id')).rows[0].id;
      contagens = await contarLinhas(cliente);
      await pg.executar(
        'pg_dump',
        [
          '-Fc',
          '-h',
          provisionamento.host,
          '-p',
          String(provisionamento.porta),
          '-U',
          provisionamento.proprietario.usuario,
          '-d',
          provisionamento.nome,
          `--snapshot=${instantaneo}`,
          '-f',
          dump,
        ],
        provisionamento.proprietario.senha,
      );
      await cliente.query('COMMIT');
    } finally {
      await cliente.end();
    }
  }
  const hashDump = await hashArquivo(dump);
  const lista = await pg.executar('pg_restore', ['--list', dump]);
  if (!lista.includes('TABLE DATA')) throw new ErroRecriacao('O backup não lista dados de tabelas.');
  await verificarRestauracao(
    pg,
    dump,
    pastaOperacao,
    provisionamento.nome,
    [provisionamento.proprietario.usuario, configuracao.banco.usuario],
    contagens,
  );
  const copia = await protegerCopia(dump);
  const totalLinhas = [...contagens.values()].reduce((soma, valor) => soma + valor, 0);
  await registrar(
    `Passo 1 concluído: backup ${(await stat(dump)).size} bytes, SHA-256 ${hashDump}, ` +
      `${contagens.size} tabelas e ${totalLinhas} linhas conferidas por restauração temporária; cópia protegida: ${path.basename(copia)}.`,
  );
  await concluir(1);

  // Passo 2: configuração e Caddyfile atuais.
  const pastaConfig = path.join(pastaOperacao, 'config-anterior');
  await mkdir(pastaConfig, { mode: 0o700 });
  const hashes: string[] = [];
  for (const nome of await readdir(path.join(raiz, 'config'))) {
    await copyFile(path.join(raiz, 'config', nome), path.join(pastaConfig, nome));
    hashes.push(`${nome}=${await hashArquivo(path.join(pastaConfig, nome))}`);
  }
  const copiaCaddy = path.join(pastaConfig, 'Caddyfile');
  await copyFile(opcoes.caddyfile, copiaCaddy);
  const hashCaddy = await hashArquivo(copiaCaddy);
  hashes.push(`Caddyfile=${hashCaddy}`);
  await registrar(`Passo 2 concluído: ${hashes.join(', ')}.`);
  await concluir(2);

  // Passo 3: usuários (somente leitura).
  const arquivoUsuarios = path.join(pastaOperacao, `usuarios-${marca}.json`);
  let totalUsuarios: number;
  let hashUsuarios: string;
  {
    const cliente = await conectar();
    try {
      await cliente.query('BEGIN READ ONLY');
      const usuarios = await lerUsuariosDoBanco(cliente);
      const total = Number(
        (await cliente.query<{ n: string }>('SELECT count(*) AS n FROM seguranca.usuario')).rows[0].n,
      );
      await cliente.query('COMMIT');
      if (usuarios.usuarios.length !== total) throw new ErroRecriacao('A exportação não trouxe todos os usuários.');
      const conteudo = `${JSON.stringify(usuarios, null, 2)}\n`;
      await gravarExclusivo(arquivoUsuarios, conteudo);
      totalUsuarios = total;
      hashUsuarios = sha256(conteudo);
    } finally {
      await cliente.end();
    }
  }
  await registrar(`Passo 3 concluído: ${totalUsuarios} usuário(s) exportado(s), SHA-256 ${hashUsuarios}.`);
  await concluir(3);

  let passo = 4;
  let inicioIndisponibilidade: number | null = null;
  let arquivada = false;
  let bancoAlterado = false;
  const resultadoBase = () => ({
    pastaOperacao,
    arquivoLog: path.join(pastaOperacao, 'recriar-banco.log'),
    usuarios: totalUsuarios,
    hashDump,
    hashUsuarios,
    indisponibilidadeMs: inicioIndisponibilidade === null ? null : Date.now() - inicioIndisponibilidade,
  });
  try {
    // Passo 4: parada.
    if (
      !(await interacao.confirmar(
        'Passo 4: o SisDoc ficará indisponível. Digite PARAR para parar os serviços: ',
        'PARAR',
      ))
    ) {
      await registrar('Cancelado no passo 4 pelo administrador; nada foi alterado.');
      return { situacao: 'falhou', ...resultadoBase(), falha: 'Cancelado pelo administrador antes da parada.' };
    }
    inicioIndisponibilidade = Date.now();
    await opcoes.servicos.parar();
    await registrar('Passo 4 concluído: serviços parados.');
    await concluir(4);

    // Passo 5: esvaziar o banco (mesmo nome, dono e privilégios).
    passo = 5;
    if (
      !(await interacao.confirmar(
        `Passo 5: TODO o conteúdo do banco ${provisionamento.nome} será apagado (o backup já foi verificado). ` +
          `Digite APAGAR ${provisionamento.nome} para continuar: `,
        `APAGAR ${provisionamento.nome}`,
      ))
    ) {
      throw new ErroRecriacao('Cancelado pelo administrador no passo 5.');
    }
    bancoAlterado = true;
    {
      const cliente = await conectar();
      try {
        await esvaziarBanco(cliente);
      } finally {
        await cliente.end();
      }
    }
    await registrar('Passo 5 concluído: banco vazio; dono e papel do aplicativo preservados.');
    await concluir(5);

    // Passo 6: arquivar a instalação atual (a pasta da operação vai junto).
    passo = 6;
    if (
      !(await interacao.confirmar(
        `Passo 6: a pasta ${raiz} será renomeada para ${raizArquivada}. Digite ARQUIVAR: `,
        'ARQUIVAR',
      ))
    ) {
      throw new ErroRecriacao('Cancelado pelo administrador no passo 6.');
    }
    await rename(raiz, raizArquivada);
    arquivada = true;
    pastaOperacao = path.join(raizArquivada, 'backup', nomeOperacao);
    await registrar(`Passo 6 concluído: instalação anterior arquivada em ${raizArquivada}.`);
    await concluir(6);

    // Passo 7: setup oficial com os usuários exportados.
    passo = 7;
    await instalar({
      raiz,
      porta: configuracao.porta,
      banco: {
        porta: provisionamento.porta,
        nome: provisionamento.nome,
        migrador: provisionamento.proprietario.usuario,
        senhaMigrador: provisionamento.proprietario.senha,
        usuario: configuracao.banco.usuario,
        senha: configuracao.banco.senha,
      },
      origemPublica: configuracao.proxy.origemPublica,
      contaServico: opcoes.contaServico,
      listaSenhas: configuracao.seguranca.listaSenhas,
      ...(configuracao.processos ? { processos: configuracao.processos } : {}),
      usuarios: { arquivo: path.join(pastaOperacao, path.basename(arquivoUsuarios)), sha256: hashUsuarios },
    });
    await registrar('Passo 7 concluído: instalação nova criada com os usuários preservados e chaves novas.');
    await concluir(7);

    // Passo 8: serviços de volta.
    passo = 8;
    await opcoes.servicos.iniciar();
    await (opcoes.verificarSaude ?? verificarSaudePadrao)(
      configuracao.porta,
      configuracao.proxy.origemPublica,
      interacao,
    );
    const indisponibilidadeMs = Date.now() - inicioIndisponibilidade;
    await registrar(
      `Passo 8 concluído: serviços no ar; indisponibilidade de ${Math.round(indisponibilidadeMs / 1000)} s.`,
    );
    await concluir(8);

    // Passo 9: verificação final.
    passo = 9;
    {
      const cliente = await conectar();
      try {
        const pessoas = Number(
          (await cliente.query<{ n: string }>('SELECT count(*) AS n FROM nucleo.pessoa')).rows[0].n,
        );
        const usuarios = Number(
          (await cliente.query<{ n: string }>('SELECT count(*) AS n FROM seguranca.usuario')).rows[0].n,
        );
        const esperadas = await tabelasDoEsquema();
        const existentes = new Set(
          (
            await cliente.query<{ nome: string }>(
              `
          SELECT n.nspname || '.' || c.relname AS nome FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE c.relkind IN ('r', 'p') AND n.nspname = ANY($1::text[])
             AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')`,
              [[...new Set([...esperadas].map((nome) => nome.split('.')[0]))]],
            )
          ).rows.map((linha) => linha.nome),
        );
        const diferenca = [...esperadas]
          .filter((nome) => !existentes.has(nome))
          .concat([...existentes].filter((nome) => !esperadas.has(nome)));
        if (pessoas !== 0) throw new ErroRecriacao('O banco novo deveria começar sem servidores.');
        if (usuarios !== totalUsuarios) throw new ErroRecriacao('O banco novo não tem todos os usuários exportados.');
        if (diferenca.length)
          throw new ErroRecriacao(`A estrutura não confere com o esquema: ${diferenca.slice(0, 5).join(', ')}.`);
      } finally {
        await cliente.end();
      }
    }
    if (
      !(await interacao.confirmar(
        `Entre no SisDoc (${configuracao.proxy.origemPublica}) com o seu usuário e a sua senha de sempre e digite OK se o login funcionou: `,
        'OK',
      ))
    ) {
      throw new ErroRecriacao('O login de teste do operador não foi confirmado.');
    }
    await registrar(
      `Passo 9 concluído: 0 servidores, ${totalUsuarios} usuário(s), estrutura igual ao esquema, login confirmado.`,
    );
    await concluir(9);
    await copyFile(
      path.join(pastaOperacao, 'recriar-banco.log'),
      path.join(raiz, 'logs', `recriar-banco-${marca}.log`),
    ).catch(() => undefined);
    return { situacao: 'concluida', ...resultadoBase(), indisponibilidadeMs };
  } catch (erro) {
    const falha = erro instanceof ErroRecriacao ? erro.message : `Falha inesperada no passo ${passo}.`;
    await registrar(`Falha no passo ${passo}: ${falha}`);
    const reverter = await interacao.confirmar(
      'Digite REVERTER para restaurar o banco e a instalação anteriores (Enter sai sem reverter): ',
      'REVERTER',
    );
    if (!reverter) {
      await registrar('Reversão recusada; siga a reversão manual de docs/OPERACAO.md.');
      return { situacao: 'falhou', ...resultadoBase(), falha };
    }
    try {
      await reverterTroca({
        opcoes,
        raiz,
        raizArquivada,
        arquivada,
        bancoAlterado,
        dump,
        contagens,
        hashCaddy,
        copiaCaddy: () => path.join(pastaOperacao, 'config-anterior', 'Caddyfile'),
        conectar,
        pg,
        registrar,
        ajustarPasta: (nova) => {
          pastaOperacao = nova;
        },
        nomeOperacao,
        marca,
      });
    } catch (erroReversao) {
      const motivo = erroReversao instanceof ErroRecriacao ? erroReversao.message : 'falha inesperada';
      await registrar(`A reversão automática parou (${motivo}); siga a reversão manual de docs/OPERACAO.md.`);
      return { situacao: 'falhou', ...resultadoBase(), falha: `${falha} Reversão incompleta: ${motivo}` };
    }
    return { situacao: 'revertida', ...resultadoBase(), falha };
  }
}

interface ContextoReversao {
  opcoes: OpcoesRecriacao;
  raiz: string;
  raizArquivada: string;
  arquivada: boolean;
  bancoAlterado: boolean;
  dump: string;
  contagens: Map<string, number>;
  hashCaddy: string;
  copiaCaddy: () => string;
  conectar: () => Promise<Client>;
  pg: FerramentasPg;
  registrar: (texto: string) => Promise<void>;
  ajustarPasta: (nova: string) => void;
  nomeOperacao: string;
  marca: string;
}

/** Reversão: serviços parados, banco restaurado do dump, instalação e Caddyfile anteriores de volta. */
async function reverterTroca(contexto: ContextoReversao): Promise<void> {
  const { opcoes, provisionamento } = { opcoes: contexto.opcoes, provisionamento: contexto.opcoes.provisionamento };
  await opcoes.servicos.parar().catch(() => undefined);
  await contexto.registrar('Reversão: serviços parados.');
  if (contexto.bancoAlterado) {
    // O dump do passo 1 está na pasta da operação, que acompanha a instalação arquivada.
    const dump = contexto.arquivada
      ? path.join(contexto.raizArquivada, 'backup', contexto.nomeOperacao, path.basename(contexto.dump))
      : contexto.dump;
    const cliente = await contexto.conectar();
    try {
      await esvaziarBanco(cliente);
    } finally {
      await cliente.end();
    }
    await contexto.pg.executar(
      'pg_restore',
      [
        '-h',
        provisionamento.host,
        '-p',
        String(provisionamento.porta),
        '-U',
        provisionamento.proprietario.usuario,
        '-d',
        provisionamento.nome,
        '--single-transaction',
        '--exit-on-error',
        dump,
      ],
      provisionamento.proprietario.senha,
    );
    const conferencia = await contexto.conectar();
    try {
      const divergente = compararContagens(contexto.contagens, await contarLinhas(conferencia));
      if (divergente) throw new ErroRecriacao(`O banco restaurado divergiu do backup na tabela ${divergente}.`);
    } finally {
      await conferencia.end();
    }
    await contexto.registrar('Reversão: banco restaurado do backup do passo 1 e conferido por contagem de linhas.');
  }
  if (contexto.arquivada) {
    if (await existe(contexto.raiz)) {
      await rename(contexto.raiz, `${contexto.raiz}-falha-${contexto.marca}`);
    }
    await rename(contexto.raizArquivada, contexto.raiz);
    contexto.ajustarPasta(path.join(contexto.raiz, 'backup', contexto.nomeOperacao));
    await contexto.registrar('Reversão: instalação anterior de volta no lugar.');
  }
  if ((await hashArquivo(opcoes.caddyfile).catch(() => '')) !== contexto.hashCaddy) {
    await copyFile(contexto.copiaCaddy(), opcoes.caddyfile);
    await contexto.registrar('Reversão: Caddyfile anterior restaurado.');
  }
  await contexto.registrar(
    'Reversão concluída. Para religar: volte o código ao commit anterior' +
      `${opcoes.commitAnterior ? ` (${opcoes.commitAnterior})` : ''}, rode npm ci e npm run build e suba os serviços (docs/OPERACAO.md).`,
  );
}
