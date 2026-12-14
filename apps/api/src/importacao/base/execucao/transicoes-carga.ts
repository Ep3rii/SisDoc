// Transições da carga da base feitas pelo processo filho e pela API (spec 003, data-model.md, seção 7).
// Cada transição só vale a partir da situação esperada; quem chama sabe se ela aconteceu pelo retorno.
import type { ClienteSql } from '../preparo/escritor-preparo';

type Resultado = { rowCount?: number | null };

async function atualizar(cliente: ClienteSql, sql: string, parametros: unknown[]): Promise<boolean> {
  const resultado = (await cliente.query(sql, parametros)) as Resultado;
  return (resultado.rowCount ?? 0) > 0;
}

/** Conferência terminada sem recusa: o preparo fica cheio até a gravação ou o descarte. */
export function concluirConferencia(cliente: ClienteSql, cargaId: string): Promise<boolean> {
  return atualizar(
    cliente,
    `UPDATE importacao.carga SET situacao = 'conferida', fase = NULL, conferida_em = now(), pulso_em = now()
      WHERE id = $1 AND situacao = 'conferindo'`,
    [cargaId],
  );
}

/** Pacote recusado: a regra e o arquivo, sem dado pessoal (FR-004). */
export function recusarCarga(cliente: ClienteSql, cargaId: string, motivo: string): Promise<boolean> {
  return atualizar(
    cliente,
    `UPDATE importacao.carga SET situacao = 'recusada', fase = NULL, motivo_recusa = $2, concluida_em = now()
      WHERE id = $1 AND situacao = 'conferindo'`,
    [cargaId, motivo],
  );
}

export type MotivoDescarte = 'cancelada' | 'sem_mudancas' | 'substituida' | 'parada_do_servico';

/** Conferência descartada (em andamento ou já conferida). */
export function descartarCarga(
  cliente: ClienteSql,
  cargaId: string,
  motivo: MotivoDescarte,
  de: readonly ('conferindo' | 'conferida')[] = ['conferindo'],
): Promise<boolean> {
  return atualizar(
    cliente,
    `UPDATE importacao.carga SET situacao = 'descartada', fase = NULL, motivo_descarte = $2, concluida_em = now()
      WHERE id = $1 AND situacao = ANY($3::text[])`,
    [cargaId, motivo, de],
  );
}

/** Fase em curso da conferência, lida pela tela (contracts/importacoes-api.md, seção 3). */
export async function mudarFase(cliente: ClienteSql, cargaId: string, fase: string): Promise<void> {
  await cliente.query(`UPDATE importacao.carga SET fase = $2, pulso_em = now() WHERE id = $1`, [cargaId, fase]);
}
