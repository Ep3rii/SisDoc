// Gravação de uma carga apurada: núcleo, imagem anterior para desfazer e ocorrências.
import { TABELAS_CARGA, type TabelaCarga } from '@sisdoc/contratos';
import type { ClientBase } from 'pg';
import type { ProtetorDados } from '../../seguranca/protecao-dados';
import { CHAVES_FISICAS } from '../tabelas-nucleo';
import type { Apuracao, Plano } from './apuracao-carga';
import { contextoImagemAnterior, serializar } from './imagem-anterior';
import { paraJson, type Linha } from './linhas-nucleo';
import type { OpcoesCarga } from './opcoes-carga';

/** Linhas por INSERT/UPDATE. */
const LOTE_GRAVACAO = 500;

async function emLotes<T>(itens: T[], executar: (lote: T[]) => Promise<void>): Promise<void> {
  for (let inicio = 0; inicio < itens.length; inicio += LOTE_GRAVACAO)
    await executar(itens.slice(inicio, inicio + LOTE_GRAVACAO));
}

async function inserir(cliente: ClientBase, esquemaTabela: string, linhas: Linha[]): Promise<void> {
  if (!linhas.length) return;
  const colunas = Object.keys(linhas[0]);
  await emLotes(linhas, async (lote) => {
    await cliente.query(
      `INSERT INTO ${esquemaTabela} (${colunas.join(', ')})
      SELECT ${colunas.join(', ')} FROM json_populate_recordset(NULL::${esquemaTabela}, $1::json)`,
      [JSON.stringify(lote.map(paraJson))],
    );
  });
}

async function atualizar(cliente: ClientBase, tabela: TabelaCarga, linhas: Linha[]): Promise<void> {
  if (!linhas.length) return;
  const chaves = CHAVES_FISICAS[tabela];
  const colunas = Object.keys(linhas[0]).filter((coluna) => !chaves.includes(coluna));
  const atribuicao =
    colunas.length === 1
      ? `${colunas[0]} = s.${colunas[0]}`
      : `(${colunas.join(', ')}) = (${colunas.map((coluna) => `s.${coluna}`).join(', ')})`;
  await emLotes(linhas, async (lote) => {
    await cliente.query(
      `UPDATE nucleo.${tabela} AS d SET ${atribuicao}
      FROM json_populate_recordset(NULL::nucleo.${tabela}, $1::json) AS s
      WHERE ${chaves.map((chave) => `d.${chave} = s.${chave}`).join(' AND ')}`,
      [JSON.stringify(lote.map(paraJson))],
    );
  });
}

function chaveDe(tabela: TabelaCarga, linha: Linha): Linha {
  return Object.fromEntries(CHAVES_FISICAS[tabela].map((chave) => [chave, linha[chave]]));
}

/**
 * Registros de carga_alteracao: incluídos com a chave da linha nova; alterados com a chave e a
 * imagem da linha lida do banco, que o rollback e a checagem de conflito comparam como estão.
 */
function alteracoesDaTabela(tabela: TabelaCarga, plano: Plano, cargaId: string, protetor: ProtetorDados): Linha[] {
  const incluidos = plano.incluir.map((nova) => ({
    carga_id: cargaId,
    tabela,
    chave: chaveDe(tabela, nova),
    acao: 'incluido',
    anterior_cifrado: null,
  }));
  const alterados = plano.alterar.map(({ anterior }) => ({
    carga_id: cargaId,
    tabela,
    chave: chaveDe(tabela, anterior),
    acao: 'alterado',
    anterior_cifrado: protetor.cifrar(Buffer.from(serializar(anterior), 'utf8'), contextoImagemAnterior(cargaId)),
  }));
  return [...incluidos, ...alterados];
}

export async function gravarCarga(
  cliente: ClientBase,
  protetor: ProtetorDados,
  cargaId: string,
  opcoes: OpcoesCarga,
  apuracao: Apuracao,
): Promise<void> {
  await cliente.query(
    `INSERT INTO importacao.carga (id, canal, modo, usuario_id, hash_pacote, situacao, contagens)
    VALUES ($1, $2, $3, $4, $5, 'validada', $6::jsonb)`,
    [cargaId, opcoes.canal, opcoes.modo, opcoes.usuarioId, opcoes.hashPacote, JSON.stringify(apuracao.contagens)],
  );
  const alteracoes: Linha[] = [];
  for (const tabela of TABELAS_CARGA) {
    const plano = apuracao.planos[tabela];
    await inserir(cliente, `nucleo.${tabela}`, plano.incluir);
    await atualizar(
      cliente,
      tabela,
      plano.alterar.map((item) => item.nova),
    );
    for (const alteracao of alteracoesDaTabela(tabela, plano, cargaId, protetor)) alteracoes.push(alteracao);
  }
  await inserir(cliente, 'importacao.carga_alteracao', alteracoes);
  await inserir(
    cliente,
    'importacao.carga_ocorrencia',
    apuracao.ocorrencias.map((o) => ({ carga_id: cargaId, ...o })),
  );
  await cliente.query("UPDATE importacao.carga SET situacao = 'gravada', concluida_em = now() WHERE id = $1", [
    cargaId,
  ]);
}
