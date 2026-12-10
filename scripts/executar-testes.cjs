const { execFileSync, spawnSync } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { ambientePowerShell } = require('./ambiente-powershell.cjs');
const { validarDestinos } = require('./isolar-testes.cjs');

// eslint-disable-next-line no-control-regex -- o PostgreSQL embutido exige caminho ASCII; a faixa \x00-\x7f é intencional
const ascii = (caminho) => !/[^\x00-\x7f]/.test(caminho);

/**
 * PostgreSQL temporário exige caminhos ASCII. No Windows, um caminho com Unicode é trocado pelo
 * nome curto 8.3; nos demais sistemas o caminho é usado como está e precisa já ser ASCII.
 */
function caminhoCompativel(diretorio) {
  const absoluto = path.resolve(diretorio);
  if (process.platform !== 'win32' || ascii(absoluto)) return absoluto;
  try {
    return execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:SISDOC_PASTA_CURTA).ShortPath',
      ],
      {
        encoding: 'utf8',
        windowsHide: true,
        env: ambientePowerShell({ SISDOC_PASTA_CURTA: absoluto }),
      },
    ).trim();
  } catch {
    throw new Error('Não foi possível obter o caminho curto Windows para os testes.');
  }
}

try {
  const repositorio = caminhoCompativel(process.cwd());
  const temporario = caminhoCompativel(process.env.SISDOC_TEST_TEMP || os.tmpdir());
  if ([repositorio, temporario].some((item) => !path.isAbsolute(item) || !ascii(item))) {
    throw new Error(
      'Os testes de PostgreSQL exigem caminhos ASCII (ou 8.3 no Windows) para o checkout e a pasta temporária. ' +
        'Escolha uma raiz compatível ou defina SISDOC_TEST_TEMP.',
    );
  }
  const env = { ...process.env };
  validarDestinos(repositorio, temporario, env.SISDOC_CONFIG);
  delete env.SISDOC_CONFIG;
  for (const nome of Object.keys(env)) {
    if (/^PG[A-Z_]/i.test(nome)) delete env[nome];
  }
  const resultado = spawnSync(
    process.execPath,
    [path.join(repositorio, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...process.argv.slice(2)],
    {
      cwd: repositorio,
      env: {
        ...env,
        SISDOC_TEST_TEMP: temporario,
        // Caminhos inexistentes: um teste que dependa do padrão falha em vez de ler a instalação real.
        SISDOC_CONFIG: path.join(temporario, 'sisdoc-sem-configuracao-operacional.json'),
        SISDOC_PROVISIONAMENTO: path.join(temporario, 'sisdoc-sem-provisionamento-operacional.json'),
        TEMP: temporario,
        TMP: temporario,
        TMPDIR: temporario,
        NODE_OPTIONS: [process.env.NODE_OPTIONS, '--preserve-symlinks'].filter(Boolean).join(' '),
      },
      stdio: 'inherit',
    },
  );
  if (resultado.error) throw resultado.error;
  process.exitCode = resultado.status === null ? 1 : resultado.status;
} catch (erro) {
  process.stderr.write(`${erro instanceof Error ? erro.message : 'Falha ao iniciar os testes.'}\n`);
  process.exitCode = 1;
}
