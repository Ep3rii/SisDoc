// Progresso por planilha e fase (spec 003, FR-043, SC-009): lido pela tela a cada 5 s. No financeiro, os anos
// somam na mesma linha da planilha.
import type { ClienteSql } from '../preparo/escritor-preparo';

export type Progresso = {
  planilha: string;
  fase: string;
  linhasTotal: number;
  linhasFeitas: number;
  lotesFeitos: number;
};

export async function registrarProgresso(cliente: ClienteSql, cargaId: string, progresso: Progresso): Promise<void> {
  await cliente.query(
    `INSERT INTO importacao.carga_progresso
            (carga_id, planilha, fase, linhas_total, linhas_feitas, lotes_total, lotes_feitos, atualizado_em)
     VALUES ($1, $2, $3, $4, $5, $6, $6, now())
     ON CONFLICT (carga_id, planilha, fase) DO UPDATE
        SET linhas_total = EXCLUDED.linhas_total, linhas_feitas = EXCLUDED.linhas_feitas,
            lotes_total = EXCLUDED.lotes_total, lotes_feitos = EXCLUDED.lotes_feitos, atualizado_em = now()`,
    [
      cargaId,
      progresso.planilha,
      progresso.fase,
      Math.max(progresso.linhasTotal, progresso.linhasFeitas),
      progresso.linhasFeitas,
      progresso.lotesFeitos,
    ],
  );
}

/** Linhas, bytes e SHA-256 do arquivo lido (US1 cena 1; conferência com o manifesto). */
export async function registrarArquivoLido(
  cliente: ClienteSql,
  cargaId: string,
  nome: string,
  resumo: { linhas: number; bytes: number; sha256: string },
): Promise<void> {
  await cliente.query(
    `UPDATE importacao.carga_arquivo SET linhas = $3, bytes = $4, sha256 = $5 WHERE carga_id = $1 AND nome = $2`,
    [cargaId, nome, resumo.linhas, resumo.bytes, resumo.sha256],
  );
}

/** Linhas lidas por planilha (as demais contagens entram nas fatias 3 a 5). */
export async function registrarLidas(
  cliente: ClienteSql,
  cargaId: string,
  planilha: string,
  lidas: number,
): Promise<void> {
  await cliente.query(
    `INSERT INTO importacao.carga_contagem (carga_id, planilha, lidas) VALUES ($1, $2, $3)
     ON CONFLICT (carga_id, planilha) DO UPDATE SET lidas = EXCLUDED.lidas`,
    [cargaId, planilha, lidas],
  );
}
