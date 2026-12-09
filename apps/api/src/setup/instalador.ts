import { randomBytes, randomUUID } from 'node:crypto';
import { execFile as execFileCallback } from 'node:child_process';
import { chmod, chown, mkdir, open, rmdir, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { z } from 'zod';
import { configuracaoProcessosSchema, configuracaoSchema, type Configuracao } from '@sisdoc/contratos';
import { caminhoReal, estaDentro, raizRepositorio } from '../configuracao';
import { aplicarEsquema } from '../esquema/esquema';
import { ErroPoliticaSenha, gerarHashSenha, verificarSenha } from '../seguranca/senhas';
import { type ArquivoUsuarios, ErroArquivoUsuarios, gravarUsuarios, lerArquivoUsuarios } from './arquivo-usuarios';

const execFile = promisify(execFileCallback);
const identificador = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
  .max(63);
const porta = z.number().int().min(1).max(65535);
const caminho = z.string().min(1);
const opcoesSchema = z
  .strictObject({
    raiz: caminho,
    porta,
    banco: z.strictObject({
      porta,
      nome: identificador,
      migrador: identificador,
      senhaMigrador: z.string().min(12),
      usuario: identificador,
      senha: z.string().min(12),
    }),
    /** Endereço HTTPS atendido pelo proxy (ex.: https://sisdoc.local); a API não termina TLS. */
    origemPublica: configuracaoSchema.shape.proxy.shape.origemPublica,
    /** Windows: SID da conta do serviço. Linux: nome do usuário do sistema que executa o serviço. */
    contaServico: z.string().trim().min(1).max(256),
    listaSenhas: caminho,
    processos: configuracaoProcessosSchema.optional(),
    /** Primeiro administrador; ausente quando os usuários vêm de um arquivo exportado. */
    administrador: z
      .strictObject({
        matricula: z.string().trim().min(1).max(100),
        nome: z.string().trim().min(3).max(200),
        senha: z.string().min(10).max(1024),
      })
      .optional(),
    /** Usuários preservados de outra instalação (``npm run exportar-usuarios``), com o SHA-256 conferido. */
    usuarios: z
      .strictObject({
        arquivo: caminho,
        sha256: z
          .string()
          .trim()
          .regex(/^[0-9a-fA-F]{64}$/),
      })
      .optional(),
  })
  .refine(
    (opcoes) => (opcoes.administrador === undefined) !== (opcoes.usuarios === undefined),
    'Informe o administrador ou o arquivo de usuários, e não os dois.',
  );

export type OpcoesInstalacao = z.input<typeof opcoesSchema>;

class ErroInstalacao extends Error {}

type Criado = { caminho: string; tipo: 'arquivo' | 'diretorio' };

function identificadorSql(valor: string): string {
  return `"${valor.replaceAll('"', '""')}"`;
}

async function caminhoExternoExistente(arquivo: string, repositorio: string): Promise<string> {
  if (!path.isAbsolute(arquivo)) {
    throw new ErroInstalacao('Os arquivos informados devem ter caminhos absolutos.');
  }
  let resolvido: string;
  try {
    resolvido = await caminhoReal(arquivo);
  } catch {
    throw new ErroInstalacao('Não foi possível localizar um dos arquivos externos informados.');
  }
  if (estaDentro(resolvido, repositorio)) {
    throw new ErroInstalacao('A lista de senhas deve ficar fora do repositório.');
  }
  return resolvido;
}

async function validarRaiz(raiz: string, repositorio: string): Promise<string> {
  if (!path.isAbsolute(raiz) || raiz.startsWith('\\\\')) {
    throw new ErroInstalacao('Informe uma raiz local absoluta para a nova instalação.');
  }
  const normalizada = path.resolve(raiz);
  if (normalizada === path.parse(normalizada).root) {
    throw new ErroInstalacao('A raiz de uma unidade não pode ser usada como instalação.');
  }
  let pai: string;
  try {
    pai = await caminhoReal(path.dirname(normalizada));
  } catch {
    throw new ErroInstalacao('O diretório pai da instalação não existe ou não está acessível.');
  }
  const destino = path.join(pai, path.basename(normalizada));
  if (estaDentro(destino, repositorio) || estaDentro(repositorio, destino)) {
    throw new ErroInstalacao('A instalação deve ficar fora do repositório e de seus diretórios ancestrais.');
  }
  let perfilReal: string;
  try {
    perfilReal = await caminhoReal(os.homedir());
  } catch {
    throw new ErroInstalacao('Não foi possível verificar a pasta pessoal do usuário.');
  }
  if (estaDentro(destino, perfilReal)) {
    throw new ErroInstalacao('Escolha uma raiz externa ao perfil pessoal do usuário.');
  }
  try {
    await caminhoReal(destino);
    throw new ErroInstalacao('A raiz da nova instalação já existe; nada será sobrescrito.');
  } catch (erro) {
    if (erro instanceof ErroInstalacao) throw erro;
    if (!(erro instanceof Error) || !('code' in erro) || erro.code !== 'ENOENT') {
      throw new ErroInstalacao('Não foi possível verificar a raiz da instalação.');
    }
  }
  return destino;
}

/** Permissões da instalação: só o instalador administra; a conta de serviço lê e grava apenas pdf/logs. */
type Permissoes = {
  raiz(diretorio: string): Promise<void>;
  subdiretorio(diretorio: string, nome: string): Promise<void>;
  arquivoConfiguracao(arquivo: string): Promise<void>;
};

/** Ferramentas do Windows por caminho absoluto: o PATH pode trazer homônimos (ex.: whoami do Git). */
const sistemaWindows = (programa: string) =>
  path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', programa);

const SUBDIRETORIOS = ['config', 'pdf', 'logs', 'backup', 'chromium'] as const;
const GRAVAVEIS_PELO_SERVICO = new Set<string>(['pdf', 'logs']);

async function sidAtual(): Promise<string> {
  let saida: string;
  try {
    ({ stdout: saida } = await execFile(sistemaWindows('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], {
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
    await execFile(sistemaWindows('icacls.exe'), [diretorio, ...argumentos], { windowsHide: true });
  } catch {
    throw new ErroInstalacao('Não foi possível aplicar as permissões Windows à instalação.');
  }
}

/** Windows: herança removida na raiz; instalador e SYSTEM com controle total; serviço com leitura (e modificação em pdf/logs). */
async function permissoesWindows(contaServico: string): Promise<Permissoes> {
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
async function permissoesPosix(contaServico: string): Promise<Permissoes> {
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

function prepararPermissoes(contaServico: string): Promise<Permissoes> {
  return process.platform === 'win32' ? permissoesWindows(contaServico) : permissoesPosix(contaServico);
}

async function criarDiretorios(raiz: string, permissoes: Permissoes, criados: Criado[]): Promise<void> {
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

async function limparCriados(criados: Criado[]): Promise<void> {
  for (const item of [...criados].reverse()) {
    if (item.tipo === 'arquivo') await unlink(item.caminho);
    else await rmdir(item.caminho);
  }
}

async function verificarBanco(cliente: Client, opcoes: z.infer<typeof opcoesSchema>): Promise<void> {
  const versao = await cliente.query<{ server_version_num: string }>('SHOW server_version_num');
  if (Math.floor(Number(versao.rows[0].server_version_num) / 10000) !== 16) {
    throw new ErroInstalacao('A instalação exige PostgreSQL 16.');
  }
  const endereco = await cliente.query<{ listen_addresses: string }>('SHOW listen_addresses');
  const enderecos = endereco.rows[0].listen_addresses.split(',').map((item) => item.trim().replaceAll("'", ''));
  if (enderecos.length === 0 || enderecos.some((item) => !['127.0.0.1', '::1', 'localhost'].includes(item))) {
    throw new ErroInstalacao('O PostgreSQL deve escutar somente em loopback.');
  }
  const dono = await cliente.query<{ dono: string; atual: string }>(
    'SELECT pg_get_userbyid(datdba) AS dono, current_user AS atual FROM pg_database WHERE datname = current_database()',
  );
  if (dono.rows[0].dono !== dono.rows[0].atual || dono.rows[0].atual !== opcoes.banco.migrador) {
    throw new ErroInstalacao('A credencial do papel proprietário deve ser dona do banco vazio.');
  }
  const papel = await cliente.query<{
    rolcanlogin: boolean;
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolreplication: boolean;
    rolbypassrls: boolean;
    membro: boolean;
    dono: boolean;
  }>(
    `SELECT r.rolcanlogin, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls,
            EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid) AS membro,
            EXISTS (SELECT 1 FROM pg_database d WHERE d.datname = current_database() AND d.datdba = r.oid) AS dono
       FROM pg_roles r WHERE r.rolname = $1`,
    [opcoes.banco.usuario],
  );
  const app = papel.rows[0];
  if (
    !app ||
    !app.rolcanlogin ||
    app.rolsuper ||
    app.rolcreatedb ||
    app.rolcreaterole ||
    app.rolreplication ||
    app.rolbypassrls ||
    app.membro ||
    app.dono
  ) {
    throw new ErroInstalacao(
      'A conta do aplicativo deve existir, permitir login e não ter privilégios administrativos ou associações a outros papéis.',
    );
  }
  const vazios = await cliente.query<{ vazio: boolean }>(
    `SELECT NOT EXISTS (
       SELECT 1 FROM pg_namespace n
       WHERE n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\'
         AND n.nspname NOT IN ('information_schema', 'public')
     ) AND NOT EXISTS (
       SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'
     ) AND NOT EXISTS (
       SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
     ) AND NOT EXISTS (
       SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public'
     ) AS vazio`,
  );
  if (!vazios.rows[0].vazio) {
    throw new ErroInstalacao('O banco escolhido não está vazio; nenhuma estrutura será alterada.');
  }
}

async function conectarAplicativo(opcoes: z.infer<typeof opcoesSchema>): Promise<void> {
  const conexao = {
    host: '127.0.0.1',
    port: opcoes.banco.porta,
    database: opcoes.banco.nome,
    user: opcoes.banco.usuario,
    connectionTimeoutMillis: 5000,
  };
  const cliente = new Client({ ...conexao, password: opcoes.banco.senha });
  try {
    await cliente.connect();
    await cliente.query('SELECT 1');
  } catch {
    throw new ErroInstalacao('Não foi possível conectar com a credencial do aplicativo.');
  } finally {
    await cliente.end();
  }
  const senhaIncorreta = new Client({ ...conexao, password: randomBytes(32).toString('hex') });
  try {
    await senhaIncorreta.connect();
    throw new ErroInstalacao('O PostgreSQL aceitou uma senha incorreta; configure autenticação por senha em loopback.');
  } catch (erro) {
    if (erro instanceof ErroInstalacao) throw erro;
    if (!(erro instanceof Error) || !('code' in erro) || erro.code !== '28P01') {
      throw new ErroInstalacao('Não foi possível verificar a autenticação por senha do PostgreSQL.');
    }
  } finally {
    await senhaIncorreta.end();
  }
}

export async function instalar(entrada: OpcoesInstalacao): Promise<string> {
  const resultado = opcoesSchema.safeParse(entrada);
  if (!resultado.success) throw new ErroInstalacao('Os parâmetros de instalação estão incompletos ou inválidos.');
  const opcoes = resultado.data;
  if (opcoes.banco.migrador === opcoes.banco.usuario) {
    throw new ErroInstalacao('As credenciais do proprietário e do aplicativo devem usar papéis distintos.');
  }
  const permissoes = await prepararPermissoes(opcoes.contaServico);
  const repositorio = await raizRepositorio();
  const raiz = await validarRaiz(opcoes.raiz, repositorio);
  const listaSenhas = await caminhoExternoExistente(opcoes.listaSenhas, repositorio);
  let senhaHash: string | null = null;
  let usuariosPreservados: ArquivoUsuarios | null = null;
  if (opcoes.administrador) {
    try {
      await verificarSenha(opcoes.administrador.senha, listaSenhas);
    } catch (erro) {
      if (erro instanceof ErroPoliticaSenha) throw new ErroInstalacao(erro.message);
      throw erro;
    }
    senhaHash = await gerarHashSenha(opcoes.administrador.senha);
  } else if (opcoes.usuarios) {
    try {
      usuariosPreservados = await lerArquivoUsuarios(opcoes.usuarios.arquivo, opcoes.usuarios.sha256);
    } catch (erro) {
      if (erro instanceof ErroArquivoUsuarios) throw new ErroInstalacao(erro.message);
      throw erro;
    }
  }
  await conectarAplicativo(opcoes);

  const cliente = new Client({
    host: '127.0.0.1',
    port: opcoes.banco.porta,
    database: opcoes.banco.nome,
    user: opcoes.banco.migrador,
    password: opcoes.banco.senhaMigrador,
    connectionTimeoutMillis: 5000,
  });
  try {
    await cliente.connect();
  } catch {
    await cliente.end();
    throw new ErroInstalacao('Não foi possível conectar com a credencial do papel proprietário.');
  }

  const criados: Criado[] = [];
  let transacaoAberta = false;
  let commitIniciado = false;
  try {
    await cliente.query('BEGIN');
    transacaoAberta = true;
    const bloqueio = await cliente.query<{ obtido: boolean }>(
      'SELECT pg_try_advisory_xact_lock($1, $2) AS obtido',
      [1936286820, 1],
    );
    if (!bloqueio.rows[0].obtido) throw new ErroInstalacao('Já existe outra instalação em andamento neste banco.');
    await verificarBanco(cliente, opcoes);
    await criarDiretorios(raiz, permissoes, criados);
    const papel = identificadorSql(opcoes.banco.usuario);
    const banco = identificadorSql(opcoes.banco.nome);
    await cliente.query(`REVOKE ALL ON DATABASE ${banco} FROM PUBLIC`);
    await cliente.query(`GRANT CONNECT ON DATABASE ${banco} TO ${papel}`);
    await aplicarEsquema(cliente, opcoes.banco.usuario);
    if (usuariosPreservados) {
      await gravarUsuarios(cliente, usuariosPreservados, randomUUID);
    } else if (opcoes.administrador && senhaHash) {
      await cliente.query(
        'INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel) VALUES ($1, $2, $3, $4, $5)',
        [randomUUID(), opcoes.administrador.matricula, opcoes.administrador.nome, senhaHash, 'admin'],
      );
    }

    const configuracao: Configuracao = configuracaoSchema.parse({
      porta: opcoes.porta,
      banco: {
        host: '127.0.0.1',
        porta: opcoes.banco.porta,
        nome: opcoes.banco.nome,
        usuario: opcoes.banco.usuario,
        senha: opcoes.banco.senha,
      },
      proxy: { origemPublica: opcoes.origemPublica },
      chaves: { cifra: randomBytes(32).toString('base64'), hmac: randomBytes(32).toString('base64') },
      seguranca: { listaSenhas },
      ...(opcoes.processos ? { processos: opcoes.processos } : {}),
    });
    const arquivo = path.join(raiz, 'config', 'aplicacao.json');
    const handle = await open(arquivo, 'wx', 0o600);
    criados.push({ caminho: arquivo, tipo: 'arquivo' });
    try {
      await handle.writeFile(`${JSON.stringify(configuracao, null, 2)}\n`, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await permissoes.arquivoConfiguracao(arquivo);
    commitIniciado = true;
    await cliente.query('COMMIT');
    transacaoAberta = false;
    return arquivo;
  } catch (erro) {
    let estadoIncerto = commitIniciado;
    if (transacaoAberta && !commitIniciado) {
      try {
        await cliente.query('ROLLBACK');
      } catch {
        estadoIncerto = true;
      }
    }
    if (!estadoIncerto) {
      try {
        await limparCriados(criados);
      } catch {
        throw new ErroInstalacao(
          'A instalação falhou e a limpeza dos arquivos criados não foi concluída; verifique a raiz informada.',
        );
      }
    }
    if (estadoIncerto) {
      throw new ErroInstalacao(
        'O estado do banco não pôde ser confirmado. Preserve a raiz e verifique a transação antes de tentar novamente.',
      );
    }
    if (erro instanceof ErroInstalacao) throw erro;
    throw new ErroInstalacao(
      'A instalação falhou. Verifique as permissões e a disponibilidade do banco e da raiz informada.',
    );
  } finally {
    await cliente.end();
  }
}
