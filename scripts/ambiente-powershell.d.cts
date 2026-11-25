/** Ambiente do processo atual sem PSModulePath, mais as variáveis extras, para chamar o powershell.exe. */
export function ambientePowerShell(extra?: Record<string, string>): NodeJS.ProcessEnv;
