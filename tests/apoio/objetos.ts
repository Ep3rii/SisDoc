/** Cópia rasa do objeto sem os campos dados; as demais chaves mantêm a ordem original. */
export function semCampos<T extends object, K extends keyof T>(objeto: T, campos: readonly K[]): Omit<T, K> {
  const copia: Partial<T> = { ...objeto };
  for (const campo of campos) delete copia[campo];
  return copia as Omit<T, K>;
}
