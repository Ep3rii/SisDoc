// Uma importação por vez (spec 003, FR-046, R14): o índice único parcial `carga_ativa_unica` recusa a segunda
// carga ativa; a API responde 409 com a carga em andamento.
import type { CargaAtiva } from '@sisdoc/contratos';
import type { ClienteSql } from '../preparo/escritor-preparo';

export function violouExclusividade(erro: unknown): boolean {
  const { code, constraint } = (erro ?? {}) as { code?: unknown; constraint?: unknown };
  return code === '23505' && constraint === 'carga_ativa_unica';
}

/** Carga conferindo, gravando ou desfazendo, se houver. */
export async function cargaAtiva(cliente: ClienteSql): Promise<CargaAtiva | null> {
  const resultado = (await cliente.query(
    `SELECT id, situacao, fase FROM importacao.carga
      WHERE situacao IN ('conferindo', 'gravando', 'desfazendo')
      LIMIT 1`,
  )) as { rows: CargaAtiva[] };
  return resultado.rows[0] ?? null;
}
