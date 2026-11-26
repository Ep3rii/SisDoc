import { referenciaServidorQuerySchema } from '@sisdoc/contratos';

/** Os mocks das telas validam a consulta com o mesmo schema da API, para não aceitar tipos que a API recusa. */
export function consultaReferenciaValida(endereco: string): boolean {
  return referenciaServidorQuerySchema.safeParse(Object.fromEntries(new URL(endereco).searchParams)).success;
}
