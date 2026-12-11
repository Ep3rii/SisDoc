import type { z } from 'zod';

/**
 * Mensagem de uma regra própria do contrato (validação `custom`: períodos, janelas, datas), nunca o valor
 * recebido; sem ela, a mensagem padrão da rota.
 */
export function mensagemPersonalizada(erro: z.ZodError, padrao: string): string {
  return erro.issues.find((problema) => problema.code === 'custom')?.message ?? padrao;
}
