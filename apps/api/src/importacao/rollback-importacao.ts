// Desfazer uma carga da importação única (spec 000-baseline, FR-019): usa a imagem anterior
// registrada em importacao.carga_alteracao, sem campo de origem.
import type { TabelaCarga } from '@sisdoc/contratos';
import type { ClientBase } from 'pg';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import { desserializar } from './carga-nucleo';
import { CHAVE_BLOQUEIO_IMPORTACAO, ErroImportacao } from './estado-importacao';
import { CHAVES_FISICAS } from './tabelas-nucleo';

export type ResultadoRollback = { cargaId: string; removidos: number; restaurados: number };

type Alteracao = {
  id: string;
  tabela: TabelaCarga;
  chave: Record<string, unknown>;
  acao: 'incluido' | 'alterado';
  anterior_cifrado: Buffer | null;
};

/** Desfaz a carga se nenhuma carga posterior, ainda gravada, alterou os mesmos registros. */
export async function desfazerCarga(
  cliente: ClientBase,
  protetor: ProtetorDados,
  cargaId: string,
): Promise<ResultadoRollback> {
  await cliente.query('SELECT pg_advisory_xact_lock($1, $2)', [...CHAVE_BLOQUEIO_IMPORTACAO]);
  const carga = await cliente.query<{ situacao: string; iniciada_em: Date }>(
    'SELECT situacao, iniciada_em FROM importacao.carga WHERE id = $1 FOR UPDATE',
    [cargaId],
  );
  if (!carga.rows[0]) throw new ErroImportacao('Carga não encontrada.');
  if (carga.rows[0].situacao !== 'gravada') throw new ErroImportacao('Só uma carga gravada pode ser desfeita.');
  const conflitos = await cliente.query<{ total: number }>(
    `
    SELECT count(*)::int AS total
    FROM importacao.carga_alteracao propria
    JOIN importacao.carga_alteracao posterior ON posterior.tabela = propria.tabela AND posterior.chave = propria.chave
    JOIN importacao.carga outra ON outra.id = posterior.carga_id
    WHERE propria.carga_id = $1 AND outra.id <> $1 AND outra.situacao = 'gravada' AND outra.iniciada_em > $2`,
    [cargaId, carga.rows[0].iniciada_em],
  );
  if (conflitos.rows[0].total > 0) {
    throw new ErroImportacao(
      `Não é possível desfazer: ${conflitos.rows[0].total} registro(s) foram alterados por carga posterior. Desfaça antes as cargas mais recentes.`,
    );
  }
  const alteracoes = await cliente.query<Alteracao>(
    'SELECT id::text, tabela, chave, acao, anterior_cifrado FROM importacao.carga_alteracao WHERE carga_id = $1 ORDER BY id DESC',
    [cargaId],
  );
  let removidos = 0;
  let restaurados = 0;
  try {
    for (const alteracao of alteracoes.rows) {
      const chaves = CHAVES_FISICAS[alteracao.tabela];
      const filtro = chaves.map((chave, indice) => `${chave} = $${indice + 1}`).join(' AND ');
      const valoresChave = chaves.map((chave) => alteracao.chave[chave]);
      if (alteracao.acao === 'incluido') {
        removidos +=
          (await cliente.query(`DELETE FROM nucleo.${alteracao.tabela} WHERE ${filtro}`, valoresChave)).rowCount ?? 0;
        continue;
      }
      if (!alteracao.anterior_cifrado)
        throw new ErroImportacao('Imagem anterior ausente; a carga não pode ser desfeita.');
      const anterior = desserializar(
        protetor
          .decifrar(alteracao.anterior_cifrado, {
            schema: 'importacao',
            tabela: 'carga_alteracao',
            registroId: cargaId,
            campo: 'anterior_cifrado',
          })
          .toString('utf8'),
      );
      const colunas = Object.keys(anterior).filter((coluna) => !chaves.includes(coluna));
      const atribuicoes = colunas.map((coluna, indice) => `${coluna} = $${chaves.length + indice + 1}`).join(', ');
      restaurados +=
        (
          await cliente.query(`UPDATE nucleo.${alteracao.tabela} SET ${atribuicoes} WHERE ${filtro}`, [
            ...valoresChave,
            ...colunas.map((coluna) => anterior[coluna]),
          ])
        ).rowCount ?? 0;
    }
  } catch (erro) {
    if (erro instanceof Error && 'code' in erro && erro.code === '23503') {
      throw new ErroImportacao(
        'Não é possível desfazer: há documentos ou registros que dependem de dados desta carga.',
      );
    }
    // Valor único (ex.: matrícula 2) que esta carga liberou e uma carga posterior passou a usar.
    if (erro instanceof Error && 'code' in erro && erro.code === '23505') {
      throw new ErroImportacao(
        'Não é possível desfazer: um valor que esta carga alterou (por exemplo, a matrícula 2) já está em uso em outro registro. Desfaça antes a carga mais recente ou corrija na origem.',
      );
    }
    throw erro;
  }
  await cliente.query("UPDATE importacao.carga SET situacao = 'desfeita', desfeita_em = now() WHERE id = $1", [
    cargaId,
  ]);
  return { cargaId, removidos, restaurados };
}
