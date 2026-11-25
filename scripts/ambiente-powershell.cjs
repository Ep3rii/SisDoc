'use strict';

/**
 * Ambiente para chamar o Windows PowerShell 5.1 (powershell.exe) a partir do Node.
 *
 * Quando o processo pai foi iniciado pelo PowerShell 7 (pwsh, padrão no GitHub Actions e comum em
 * estações), o PSModulePath herdado aponta para módulos do pwsh e o 5.1 deixa de carregar módulos
 * nativos como Microsoft.PowerShell.Security (Get-Acl). Sem a variável, o 5.1 usa o caminho padrão.
 */
function ambientePowerShell(extra = {}) {
  const ambiente = { ...process.env, ...extra };
  for (const chave of Object.keys(ambiente)) {
    if (chave.toLowerCase() === 'psmodulepath') delete ambiente[chave];
  }
  return ambiente;
}

module.exports = { ambientePowerShell };
