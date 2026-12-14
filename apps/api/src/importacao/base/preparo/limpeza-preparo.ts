// Esvaziamento do preparo (spec 003, R5; FR-067): no início de cada conferência, ao fim da gravação, no
// descarte, na recusa e na interrupção. O preparo é único porque só uma importação roda por vez (R14).
import { NOMES_PLANILHAS } from '@sisdoc/contratos';
import type { ClienteSql } from './escritor-preparo';

const TRUNCATE = `TRUNCATE ${NOMES_PLANILHAS.map((nome) => `preparo.${nome}`).join(', ')}`;

export async function esvaziarPreparo(cliente: ClienteSql): Promise<void> {
  await cliente.query(TRUNCATE);
}
