const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ambientePowerShell } = require('./ambiente-powershell.cjs');
const { validarDestinos } = require('./isolar-testes.cjs');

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
  // Migração para o modelo de dados alvo (spec 000-baseline): suítes ainda não adaptadas ficam
  // listadas em tests/pendentes-baseline.json e são excluídas só enquanto estiverem na lista.
  // Arquivos pedidos explicitamente na linha de comando rodam mesmo se estiverem listados.
  const argumentos = process.argv.slice(2);
  const arquivoPendentes = path.join(repositorio, 'tests', 'pendentes-baseline.json');
  const pendentes = fs.existsSync(arquivoPendentes) ? JSON.parse(fs.readFileSync(arquivoPendentes, 'utf8')).suites : [];
  const pedidos = new Set(argumentos.filter((a) => !a.startsWith('-')).map((a) => a.replace(/\\/g, '/')));
  const excluidos = pendentes.filter((suite) => !pedidos.has(suite));
  if (excluidos.length) {
    process.stdout.write(`Suítes pendentes de migração (000-baseline), não executadas: ${excluidos.length}\n`);
    for (const suite of excluidos) process.stdout.write(`  - ${suite}\n`);
  }
  const resultado = spawnSync(
    process.execPath,
    [path.join(repositorio, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...argumentos,
      ...excluidos.flatMap((suite) => ['--exclude', suite])],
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
