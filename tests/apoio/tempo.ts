/**
 * Limites de tempo dos testes de desempenho.
 *
 * Os limites reais (200 ms na prévia, 1 s na busca etc.) valem para o servidor de Produção e são
 * conferidos à risca localmente. Os runners compartilhados da integração contínua são várias vezes
 * mais lentos e variáveis; lá (variável CI definida) o limite é multiplicado para que o CI detecte
 * regressões grosseiras sem falhar por oscilação de hardware.
 */
export const FATOR_TEMPO_CI = 4;

export function limiteTempo(milissegundos: number): number {
  return process.env.CI ? milissegundos * FATOR_TEMPO_CI : milissegundos;
}

/** Verdadeiro nos runners da integração contínua, onde latência sob carga não é representativa do servidor. */
export const EM_CI = Boolean(process.env.CI);
