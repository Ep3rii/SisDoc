// Desfazer uma carga da importação única (spec 000-baseline, FR-019): usa a imagem anterior
// registrada em importacao.carga_alteracao, sem campo de origem.
import type { TabelaCarga } from '@sisdoc/contratos';
import type { ClientBase } from 'pg';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import { contextoImagemAnterior, desserializar } from './carga/imagem-anterior';
import type { Linha } from './carga/linhas-nucleo';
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

type ContagemRollback = { removidos: number; restaurados: number };

/**
 * Alterações desta carga que uma carga posterior, ainda gravada, também alterou: enquanto houver
 * alguma, a carga não pode ser desfeita. Compartilhada pela listagem (pode_desfazer) e pelo rollback;
 * `carga` e `inicio` são expressões SQL (coluna correlacionada ou parâmetro).
 */
export function sqlAlteracoesSobrepostas(carga: string, inicio: string): string {
  return `FROM importacao.carga_alteracao propria
    JOIN importacao.carga_alteracao posterior ON posterior.tabela = propria.tabela AND posterior.chave = propria.chave
    JOIN importacao.carga outra ON outra.id = posterior.carga_id
    WHERE propria.carga_id = ${carga} AND outra.id <> ${carga} AND outra.situacao = 'gravada' AND outra.iniciada_em > ${inicio}`;
}

/** Desfaz a carga se nenhuma carga posterior, ainda gravada, alterou os mesmos registros. */
export async function desfazerCarga(
  cliente: ClientBase,
  protetor: ProtetorDados,
  cargaId: string,
): Promise<ResultadoRollback> {
  await conferirCargaDesfazivel(cliente, cargaId);
  const alteracoes = await cliente.query<Alteracao>(
    'SELECT id::text, tabela, chave, acao, anterior_cifrado FROM importacao.carga_alteracao WHERE carga_id = $1 ORDER BY id DESC',
    [cargaId],
  );
  let contagem: ContagemRollback;
  try {
    contagem = await aplicarAlteracoes(cliente, protetor, cargaId, alteracoes.rows);
  } catch (erro) {
    throw erroDeRestricao(erro);
  }
  await cliente.query("UPDATE importacao.carga SET situacao = 'desfeita', desfeita_em = now() WHERE id = $1", [
    cargaId,
  ]);
  return { cargaId, removidos: contagem.removidos, restaurados: contagem.restaurados };
}

/** Trava a importação e a carga; recusa carga inexistente, não gravada ou já sobreposta por carga posterior. */
async function conferirCargaDesfazivel(cliente: ClientBase, cargaId: string): Promise<void> {
  await cliente.query('SELECT pg_advisory_xact_lock($1, $2)', [...CHAVE_BLOQUEIO_IMPORTACAO]);
  const carga = await cliente.query<{ situacao: string; iniciada_em: Date }>(
    'SELECT situacao, iniciada_em FROM importacao.carga WHERE id = $1 FOR UPDATE',
    [cargaId],
  );
  if (!carga.rows[0]) throw new ErroImportacao('Carga não encontrada.');
  if (carga.rows[0].situacao !== 'gravada') throw new ErroImportacao('Só uma carga gravada pode ser desfeita.');
  // A regra da sobreposição é a mesma do pode_desfazer da listagem (sqlAlteracoesSobrepostas).
  const conflitos = await cliente.query<{ total: number }>(
    `SELECT count(*)::int AS total ${sqlAlteracoesSobrepostas('$1', '$2')}`,
    [cargaId, carga.rows[0].iniciada_em],
  );
  if (conflitos.rows[0].total > 0) {
    throw new ErroImportacao(
      `Não é possível desfazer: ${conflitos.rows[0].total} registro(s) foram alterados por carga posterior. Desfaça antes as cargas mais recentes.`,
    );
  }
}

/** Processa as alterações em sequência, na ordem recebida (da mais recente para a mais antiga). */
async function aplicarAlteracoes(
  cliente: ClientBase,
  protetor: ProtetorDados,
  cargaId: string,
  alteracoes: Alteracao[],
): Promise<ContagemRollback> {
  const contagem: ContagemRollback = { removidos: 0, restaurados: 0 };
  for (const alteracao of alteracoes) {
    if (alteracao.acao === 'incluido') {
      contagem.removidos += await removerIncluido(cliente, alteracao);
      continue;
    }
    contagem.restaurados += await restaurarAnterior(cliente, protetor, cargaId, alteracao);
  }
  return contagem;
}

function filtroPorChaves(chaves: readonly string[]): string {
  return chaves.map((chave, indice) => `${chave} = $${indice + 1}`).join(' AND ');
}

async function removerIncluido(cliente: ClientBase, alteracao: Alteracao): Promise<number> {
  const chaves = CHAVES_FISICAS[alteracao.tabela];
  const valoresChave = chaves.map((chave) => alteracao.chave[chave]);
  const resultado = await cliente.query(
    `DELETE FROM nucleo.${alteracao.tabela} WHERE ${filtroPorChaves(chaves)}`,
    valoresChave,
  );
  return resultado.rowCount ?? 0;
}

async function restaurarAnterior(
  cliente: ClientBase,
  protetor: ProtetorDados,
  cargaId: string,
  alteracao: Alteracao,
): Promise<number> {
  const chaves = CHAVES_FISICAS[alteracao.tabela];
  const valoresChave = chaves.map((chave) => alteracao.chave[chave]);
  const anterior = imagemAnterior(protetor, cargaId, alteracao);
  const colunas = Object.keys(anterior).filter((coluna) => !chaves.includes(coluna));
  const atribuicoes = colunas.map((coluna, indice) => `${coluna} = $${chaves.length + indice + 1}`).join(', ');
  const resultado = await cliente.query(
    `UPDATE nucleo.${alteracao.tabela} SET ${atribuicoes} WHERE ${filtroPorChaves(chaves)}`,
    [...valoresChave, ...colunas.map((coluna) => anterior[coluna])],
  );
  return resultado.rowCount ?? 0;
}

/** O contexto da cifra usa o id da carga, e não o da alteração. */
function imagemAnterior(protetor: ProtetorDados, cargaId: string, alteracao: Alteracao): Linha {
  if (!alteracao.anterior_cifrado) throw new ErroImportacao('Imagem anterior ausente; a carga não pode ser desfeita.');
  return desserializar(protetor.decifrar(alteracao.anterior_cifrado, contextoImagemAnterior(cargaId)).toString('utf8'));
}

/** Traduz violações de restrição do banco em mensagens de domínio; os demais erros seguem como estão. */
function erroDeRestricao(erro: unknown): unknown {
  if (erro instanceof Error && 'code' in erro && erro.code === '23503') {
    return new ErroImportacao('Não é possível desfazer: há documentos ou registros que dependem de dados desta carga.');
  }
  // Valor único (ex.: matrícula 2) que esta carga liberou e uma carga posterior passou a usar.
  if (erro instanceof Error && 'code' in erro && erro.code === '23505') {
    return new ErroImportacao(
      'Não é possível desfazer: um valor que esta carga alterou (por exemplo, a matrícula 2) já está em uso em outro registro. Desfaça antes a carga mais recente ou corrija na origem.',
    );
  }
  return erro;
}
