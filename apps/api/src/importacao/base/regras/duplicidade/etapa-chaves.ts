// Etapa (b) do cruzamento interno: chaves e duplicidade (spec 003, FR-022; research.md R7).
import { PLANILHAS_BASE } from '@sisdoc/contratos';
import type { ClienteSql } from '../../preparo/escritor-preparo';
import { atualizarEstatisticasPreparo } from '../../preparo/estatisticas-preparo';
import { aplicarRegrasSql } from '../regra-sql';
import { preencherChaves } from './chaves-tabelas';
import { REGRAS_CHAVES, REGRAS_G4, REGRAS_K17 } from './regras-chaves-sql';

export async function etapaChaves(cliente: ClienteSql, cargaId: string): Promise<void> {
  await aplicarRegrasSql(cliente, cargaId, REGRAS_G4);
  await aplicarRegrasSql(cliente, cargaId, REGRAS_CHAVES);
  for (const { nome } of PLANILHAS_BASE) await preencherChaves(cliente, nome);
  // A chave acabou de ser preenchida: sem estatísticas novas, o planejador a vê vazia e escolhe junções lentas.
  await atualizarEstatisticasPreparo(cliente);
  await aplicarRegrasSql(cliente, cargaId, REGRAS_K17);
}
