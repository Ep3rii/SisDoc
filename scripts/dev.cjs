#!/usr/bin/env node
// Ambiente local de desenvolvimento (Windows e Linux), sem administrador, serviços ou Caddy.
//
//   npm run dev                 prepara na primeira vez e inicia PostgreSQL + API + proxy HTTPS
//   npm run dev -- --sem-build  não recompila mesmo com fontes mais novas que o build
//
// Na primeira execução: PostgreSQL 16 descartável (embedded-postgres), papéis e banco vazios,
// lista de senhas de desenvolvimento, certificado autoassinado (openssl) e o instalador real
// (apps/api/dist/setup/instalador.js) gerando a configuração. Nada disso toca a instalação
// operacional (%ProgramData%\SisDoc ou /var/lib/sisdoc) nem os serviços do sistema.
//
// Variáveis opcionais: SISDOC_DEV_RAIZ (pasta do ambiente), SISDOC_DEV_PORTA_PROXY (8443),
// SISDOC_DEV_PORTA_API (3543), SISDOC_DEV_PORTA_BANCO (54329).
// Nunca use este script na Produção: os dados e credenciais aqui são de desenvolvimento.
'use strict';

const { execFileSync, spawn, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { ambientePowerShell } = require('./ambiente-powershell.cjs');
const { pathToFileURL } = require('node:url');

const windows = process.platform === 'win32';
// eslint-disable-next-line no-control-regex -- o PostgreSQL embutido exige caminho ASCII; a faixa \x00-\x7f é intencional
const ascii = (valor) => !/[^\x00-\x7f]/.test(valor);
const log = (mensagem) => process.stdout.write(`[dev] ${mensagem}\n`);

function falhar(mensagem) {
  process.stderr.write(`[dev] ${mensagem}\n`);
  process.exit(1);
}

/** O PostgreSQL embutido exige caminhos ASCII; no Windows usa-se o nome curto 8.3 (como nos testes). */
function caminhoCurto(diretorio) {
  return execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:SISDOC_PASTA_CURTA).ShortPath',
    ],
    { encoding: 'utf8', windowsHide: true, env: ambientePowerShell({ SISDOC_PASTA_CURTA: diretorio }) },
  ).trim();
}

function reexecutarSeNecessario() {
  const repositorio = path.resolve(__dirname, '..');
  if (ascii(repositorio) || process.env.SISDOC_DEV_REEXECUTADO) return;
  if (!windows) falhar('O checkout precisa estar num caminho ASCII (exigência do PostgreSQL embutido).');
  const curto = caminhoCurto(repositorio);
  if (!ascii(curto)) falhar('Não foi possível obter o caminho curto (8.3) do checkout; mova-o para um caminho ASCII.');
  const filho = spawnSync(
    process.execPath,
    ['--preserve-symlinks', path.join(curto, 'scripts', 'dev.cjs'), ...process.argv.slice(2)],
    {
      cwd: curto,
      stdio: 'inherit',
      env: { ...process.env, SISDOC_DEV_REEXECUTADO: '1' },
    },
  );
  process.exit(filho.status ?? 1);
}

const REPO = path.resolve(__dirname, '..');
const PORTA_PROXY = Number(process.env.SISDOC_DEV_PORTA_PROXY || 8443);
const PORTA_API = Number(process.env.SISDOC_DEV_PORTA_API || 3543);
const PORTA_BANCO = Number(process.env.SISDOC_DEV_PORTA_BANCO || 54329);
const ORIGEM = `https://localhost:${PORTA_PROXY}`;

/** Fora do perfil (o instalador recusa raízes dentro dele) e em caminho ASCII. */
function raizDev() {
  if (process.env.SISDOC_DEV_RAIZ) return path.resolve(process.env.SISDOC_DEV_RAIZ);
  if (windows) return path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'SisDoc-dev');
  return path.join('/var/tmp', `sisdoc-dev-${os.userInfo().username}`);
}

const RAIZ = raizDev();
const P = {
  estado: path.join(RAIZ, 'dev.json'),
  banco: path.join(RAIZ, 'postgres'),
  logBanco: path.join(RAIZ, 'postgres.log'),
  senhas: path.join(RAIZ, 'senhas-comuns.txt'),
  tls: path.join(RAIZ, 'tls'),
  instalacao: path.join(RAIZ, 'instalacao'),
  config: path.join(RAIZ, 'instalacao', 'config', 'aplicacao.json'),
};

function verificarAmbiente() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major !== 24) falhar(`Node.js 24 é exigido (atual: ${process.versions.node}). Veja .nvmrc.`);
  if (!['win32', 'linux'].includes(process.platform) || process.arch !== 'x64')
    falhar('Suportado apenas em Windows ou Linux x64.');
  if (!ascii(RAIZ)) falhar(`A pasta do ambiente precisa ser ASCII: ${RAIZ}. Defina SISDOC_DEV_RAIZ.`);
  if (!fs.existsSync(path.join(REPO, 'node_modules', 'embedded-postgres')))
    falhar('Dependências ausentes: execute npm ci.');
  const instalacaoReal = windows
    ? path.join(process.env.ProgramData || 'C:\\ProgramData', 'SisDoc')
    : '/var/lib/sisdoc';
  const relativo = path.relative(instalacaoReal, RAIZ);
  if (!relativo.startsWith('..') && !path.isAbsolute(relativo))
    falhar('A pasta do ambiente não pode ficar dentro da instalação operacional.');
}

/** Data de modificação mais recente sob um diretório (ignorando node_modules e dist). */
function maisRecente(diretorio) {
  let maior = 0;
  if (!fs.existsSync(diretorio)) return maior;
  for (const item of fs.readdirSync(diretorio, { withFileTypes: true })) {
    if (item.name === 'node_modules' || item.name === 'dist') continue;
    const alvo = path.join(diretorio, item.name);
    maior = Math.max(maior, item.isDirectory() ? maisRecente(alvo) : fs.statSync(alvo).mtimeMs);
  }
  return maior;
}

function compilarSeNecessario() {
  const saida = path.join(REPO, 'apps', 'api', 'dist', 'main.js');
  const web = path.join(REPO, 'apps', 'web', 'dist');
  const existe = fs.existsSync(saida) && fs.existsSync(web);
  if (existe && process.argv.includes('--sem-build')) return;
  const fontes = Math.max(
    ...['apps/api', 'apps/web', 'packages/contratos', 'packages/calculo', 'packages/templates'].map((pasta) =>
      maisRecente(path.join(REPO, pasta)),
    ),
  );
  if (existe && fs.statSync(saida).mtimeMs >= fontes && fs.statSync(web).mtimeMs >= fontes) return;
  log('Compilando (npm run build)...');
  const r = spawnSync('npm run build', { cwd: REPO, stdio: 'inherit', shell: true });
  if (r.status !== 0) falhar('O build falhou.');
  const agora = new Date();
  fs.utimesSync(saida, agora, agora);
  fs.utimesSync(web, agora, agora);
}

const senha = () => crypto.randomBytes(18).toString('base64url');

function lerEstado() {
  try {
    return JSON.parse(fs.readFileSync(P.estado, 'utf8'));
  } catch {
    return null;
  }
}

function gravarEstado(estado) {
  fs.writeFileSync(P.estado, `${JSON.stringify(estado, null, 2)}\n`, { mode: 0o600 });
}

function localizarOpenssl() {
  const candidatos = ['openssl'];
  if (windows) {
    for (const base of [
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
    ]) {
      if (base)
        candidatos.push(
          path.join(base, 'Git', 'usr', 'bin', 'openssl.exe'),
          path.join(base, 'Git', 'mingw64', 'bin', 'openssl.exe'),
        );
    }
  }
  for (const c of candidatos) {
    const r = spawnSync(c, ['version'], { windowsHide: true });
    if (!r.error && r.status === 0) return c;
  }
  return null;
}

function gerarCertificado() {
  const cert = path.join(P.tls, 'localhost.crt');
  const chave = path.join(P.tls, 'localhost.key');
  if (fs.existsSync(cert) && fs.existsSync(chave)) return { cert, chave };
  const openssl = localizarOpenssl();
  if (!openssl) falhar('OpenSSL não encontrado (Git for Windows já o traz; no Linux instale o pacote openssl).');
  fs.mkdirSync(P.tls, { recursive: true, mode: 0o700 });
  const r = spawnSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      '825',
      '-keyout',
      chave,
      '-out',
      cert,
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
    ],
    {
      windowsHide: true,
      encoding: 'utf8',
      // Impede o MSYS (OpenSSL do Git for Windows) de converter "/CN=..." em caminho.
      env: { ...process.env, MSYS_NO_PATHCONV: '1', MSYS2_ARG_CONV_EXCL: '*' },
    },
  );
  if (r.status !== 0) falhar(`Falha ao gerar o certificado de desenvolvimento: ${r.stderr}`);
  return { cert, chave };
}

const SENHAS_COMUNS = [
  '123456',
  '123456789',
  '12345678',
  'password',
  'qwerty',
  '1234567890',
  '111111',
  '123123',
  'abc123',
  'senha',
  'senha123',
  'senha1234',
  'admin',
  'admin123',
  'administrador',
  'sisdoc',
  'sisdoc123',
  'prefeitura',
  'saoluis',
  'semad',
  'iloveyou',
  'mudar123',
  'trocar123',
  '1q2w3e4r',
  'qwerty123',
];

async function carregarEmbeddedPostgres() {
  const modulo = await import(
    pathToFileURL(path.join(REPO, 'node_modules', 'embedded-postgres', 'dist', 'index.js')).href
  );
  return modulo.default;
}

/** Inicia o PostgreSQL; no Windows via pg_ctl (como os testes), nos demais via start(). */
async function iniciarBanco(postgres) {
  if (!windows) {
    await postgres.start();
    return () => postgres.stop();
  }
  const { pg_ctl } = await import(
    pathToFileURL(path.join(REPO, 'node_modules', '@embedded-postgres', 'windows-x64', 'dist', 'index.js')).href
  );
  const controlar = (args) => {
    const r = spawnSync(pg_ctl, args, { stdio: 'ignore', windowsHide: true, timeout: 40000 });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`pg_ctl terminou com código ${r.status}; veja ${P.logBanco}.`);
  };
  controlar([
    '-D',
    P.banco,
    '-w',
    '-t',
    '30',
    '-l',
    P.logBanco,
    '-o',
    `-p ${PORTA_BANCO} -c listen_addresses=127.0.0.1`,
    'start',
  ]);
  return async () => controlar(['-D', P.banco, '-m', 'fast', '-w', 'stop']);
}

function portaLivre(porta) {
  return new Promise((resolve) => {
    const s = net
      .createServer()
      .once('error', () => resolve(false))
      .once('listening', () => s.close(() => resolve(true)));
    s.listen(porta, '127.0.0.1');
  });
}

async function prepararPrimeiraVez(EmbeddedPostgres) {
  log(`Preparando o ambiente de desenvolvimento em ${RAIZ} (somente na primeira vez)...`);
  fs.mkdirSync(RAIZ, { recursive: true, mode: 0o700 });
  const estado = {
    aviso: 'Credenciais de DESENVOLVIMENTO geradas por scripts/dev.cjs. Não reutilize em Produção.',
    portas: { proxy: PORTA_PROXY, api: PORTA_API, banco: PORTA_BANCO },
    superusuario: senha(),
    proprietario: senha(),
    aplicativo: senha(),
    administrador: { matricula: 'admin', nome: 'Administrador de Desenvolvimento', senhaInicial: `Dev-${senha()}` },
  };
  fs.writeFileSync(P.senhas, `${SENHAS_COMUNS.join('\n')}\n`);
  const postgres = new EmbeddedPostgres({
    databaseDir: P.banco,
    user: 'postgres',
    password: estado.superusuario,
    port: PORTA_BANCO,
    persistent: true,
    authMethod: 'scram-sha-256',
    initdbFlags: ['--encoding=UTF8'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
    onLog: () => {},
  });
  await postgres.initialise();
  const parar = await iniciarBanco(postgres);
  try {
    const cliente = postgres.getPgClient();
    await cliente.connect();
    await cliente.query(`CREATE ROLE sisdoc_proprietario LOGIN PASSWORD '${estado.proprietario}'`);
    await cliente.query(`CREATE ROLE sisdoc_app LOGIN PASSWORD '${estado.aplicativo}'`);
    await cliente.query('CREATE DATABASE sisdoc OWNER sisdoc_proprietario');
    await cliente.end();
    const { instalar } = require(path.join(REPO, 'apps', 'api', 'dist', 'setup', 'instalador.js'));
    await instalar({
      raiz: P.instalacao,
      porta: PORTA_API,
      banco: {
        porta: PORTA_BANCO,
        nome: 'sisdoc',
        migrador: 'sisdoc_proprietario',
        senhaMigrador: estado.proprietario,
        usuario: 'sisdoc_app',
        senha: estado.aplicativo,
      },
      origemPublica: ORIGEM,
      // Windows: LocalService (SID distinto do usuário, que mantém controle total). Linux: o próprio usuário.
      contaServico: windows ? 'S-1-5-19' : os.userInfo().username,
      listaSenhas: P.senhas,
      administrador: {
        matricula: estado.administrador.matricula,
        nome: estado.administrador.nome,
        senha: estado.administrador.senhaInicial,
      },
    });
    fs.writeFileSync(
      path.join(RAIZ, 'provisionamento.json'),
      `${JSON.stringify(
        {
          host: '127.0.0.1',
          porta: PORTA_BANCO,
          nome: 'sisdoc',
          proprietario: { usuario: 'sisdoc_proprietario', senha: estado.proprietario },
          aplicativo: { usuario: 'sisdoc_app', senha: estado.aplicativo },
        },
        null,
        2,
      )}\n`,
      { mode: 0o600 },
    );
    gravarEstado(estado);
    log('Ambiente criado.');
    return { estado, primeiraVez: true, postgres, parar };
  } catch (erro) {
    await parar().catch(() => {});
    throw erro;
  }
}

/** Proxy HTTPS mínimo no papel do Caddy: TLS, Host preservado e IP do cliente em X-Forwarded-For. */
function iniciarProxy({ cert, chave }) {
  const servidor = https.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(chave) }, (req, res) => {
    const cabecalhos = {
      ...req.headers,
      'x-forwarded-for': req.socket.remoteAddress,
      'x-forwarded-proto': 'https',
      'x-forwarded-host': req.headers.host,
    };
    const destino = http.request(
      { host: '127.0.0.1', port: PORTA_API, method: req.method, path: req.url, headers: cabecalhos },
      (resposta) => {
        res.writeHead(resposta.statusCode, resposta.rawHeaders);
        resposta.pipe(res);
      },
    );
    destino.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('API indisponível (ainda iniciando ou encerrada).');
    });
    req.pipe(destino);
  });
  return new Promise((resolve, reject) => {
    servidor.once('error', reject);
    servidor.listen(PORTA_PROXY, '127.0.0.1', () => resolve(servidor));
  });
}

async function principal() {
  reexecutarSeNecessario();
  verificarAmbiente();
  compilarSeNecessario();
  for (const [nome, porta] of [
    ['proxy', PORTA_PROXY],
    ['API', PORTA_API],
    ['banco', PORTA_BANCO],
  ]) {
    if (!(await portaLivre(porta)))
      falhar(`Porta ${porta} (${nome}) ocupada; talvez o ambiente já esteja rodando em ${ORIGEM}.`);
  }
  const EmbeddedPostgres = await carregarEmbeddedPostgres();
  let contexto;
  const existente = lerEstado();
  if (existente && fs.existsSync(P.config)) {
    const postgres = new EmbeddedPostgres({
      databaseDir: P.banco,
      user: 'postgres',
      password: existente.superusuario,
      port: PORTA_BANCO,
      persistent: true,
      postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
      onLog: () => {},
    });
    log('Iniciando PostgreSQL...');
    contexto = { estado: existente, primeiraVez: false, parar: await iniciarBanco(postgres) };
  } else if (fs.existsSync(RAIZ) && fs.readdirSync(RAIZ).length > 0) {
    falhar(`${RAIZ} existe mas está incompleto (preparo interrompido). Apague a pasta e rode de novo.`);
  } else {
    contexto = await prepararPrimeiraVez(EmbeddedPostgres);
  }

  const tls = gerarCertificado();
  let encerrando = false;
  const api = spawn(process.execPath, [path.join(REPO, 'apps', 'api', 'dist', 'main.js')], {
    cwd: REPO,
    stdio: 'inherit',
    env: { ...process.env, SISDOC_CONFIG: P.config, SISDOC_PROVISIONAMENTO: path.join(RAIZ, 'provisionamento.json') },
  });
  const proxy = await iniciarProxy(tls);

  const encerrar = async (codigo) => {
    if (encerrando) return;
    encerrando = true;
    log('Encerrando...');
    proxy.close();
    if (api.exitCode === null) api.kill();
    await new Promise((r) => (api.exitCode !== null ? r() : api.once('exit', r)));
    try {
      await contexto.parar();
    } catch (erro) {
      process.stderr.write(`[dev] ${erro.message}\n`);
    }
    process.exit(codigo);
  };
  api.once('exit', (codigo) => {
    if (!encerrando) {
      process.stderr.write(`[dev] A API terminou (código ${codigo}).\n`);
      encerrar(1);
    }
  });
  process.on('SIGINT', () => encerrar(0));
  process.on('SIGTERM', () => encerrar(0));

  log('');
  log(`SisDoc (desenvolvimento) em ${ORIGEM}   — Ctrl+C encerra tudo`);
  log('O certificado é autoassinado: aceite o aviso do navegador uma vez.');
  if (contexto.primeiraVez) {
    log(
      `Login inicial: matrícula "${contexto.estado.administrador.matricula}", senha "${contexto.estado.administrador.senhaInicial}" (troca obrigatória no 1º acesso).`,
    );
  } else {
    log(`Credenciais iniciais e senhas do banco: ${P.estado}`);
  }
  log(`Para comandos de administração: SISDOC_CONFIG=${P.config}`);
}

principal().catch((erro) => falhar(erro instanceof Error ? erro.message : String(erro)));
