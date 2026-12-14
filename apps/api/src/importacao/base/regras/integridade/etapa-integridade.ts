// Etapa (c) do cruzamento interno: integridade entre tabelas e cascata (spec 003, FR-022, FR-027; R7, R9).
// A cascata roda antes de cada nível de referências: a linha cujo pai foi rejeitado aponta a causa raiz dele, e
// só a órfã de verdade recebe a K8, K10, K12, K13, K14 ou K15.
import type { ClienteSql } from '../../preparo/escritor-preparo';
import { propagarCascata } from '../cascata';
import { aplicarRegrasSql } from '../regra-sql';
import {
  REGRAS_AVISOS_INTEGRIDADE,
  REGRAS_FILHAS,
  REGRAS_REFERENCIAS,
  REGRAS_VINCULO_PESSOA,
} from './regras-integridade-sql';

export async function etapaIntegridade(cliente: ClienteSql, cargaId: string): Promise<void> {
  for (const nivel of [REGRAS_VINCULO_PESSOA, REGRAS_FILHAS, REGRAS_REFERENCIAS]) {
    await propagarCascata(cliente);
    await aplicarRegrasSql(cliente, cargaId, nivel);
  }
  await propagarCascata(cliente);
  await aplicarRegrasSql(cliente, cargaId, REGRAS_AVISOS_INTEGRIDADE);
}
