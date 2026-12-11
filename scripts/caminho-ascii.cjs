'use strict';

const { execFileSync } = require('node:child_process');
const { ambientePowerShell } = require('./ambiente-powershell.cjs');

/**
 * Caminhos para o PostgreSQL embutido (desenvolvimento e testes), que exige caminho ASCII. No Windows, um caminho
 * com Unicode é trocado pelo nome curto 8.3; cada chamador decide quando pedir o nome curto e como tratar a falha.
 */

// eslint-disable-next-line no-control-regex -- o PostgreSQL embutido exige caminho ASCII; a faixa \x00-\x7f é intencional
const ascii = (caminho) => !/[^\x00-\x7f]/.test(caminho);

/** Nome curto 8.3 da pasta, pelo Scripting.FileSystemObject do Windows PowerShell; lança se o PowerShell falhar. */
function caminhoCurtoWindows(diretorio) {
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

module.exports = { ascii, caminhoCurtoWindows };
