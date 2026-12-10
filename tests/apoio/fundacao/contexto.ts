/** Contexto que uma fase devolve para a seguinte: o resultado resolvido da função da fase. */
export type SaidaDe<Fase extends (...argumentos: never[]) => Promise<unknown>> = Awaited<ReturnType<Fase>>;
