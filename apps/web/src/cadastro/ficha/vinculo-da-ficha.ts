import type { FichaServidor } from '@sisdoc/contratos';

export type MatriculaDaFicha = FichaServidor['matriculas'][number];
export type VinculoDaFicha = MatriculaDaFicha['vinculos'][number];

/** A matrícula e o vínculo do endereço na ficha lida; `null` se o vínculo não está nela. */
export function vinculoDaFicha(
  ficha: FichaServidor,
  vinculoId: string,
): { matricula: MatriculaDaFicha; vinculo: VinculoDaFicha } | null {
  const matricula = ficha.matriculas.find((item) => item.vinculos.some((vinculo) => vinculo.id === vinculoId));
  const vinculo = matricula?.vinculos.find((item) => item.id === vinculoId);
  if (!matricula || !vinculo) return null;
  return { matricula, vinculo };
}
