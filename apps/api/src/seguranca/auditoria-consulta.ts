// Consulta filtrada da auditoria (fatia 9; contracts/auditoria.md §1-§2; research.md R9). A exportação em CSV fica em
// auditoria-exportacao.ts e a busca binária dos limites de `id` em auditoria-periodo.ts.
// Sem índice em `em` nem em `acao` (e sem mudar o esquema): usuário → auditoria_usuario_data; matrícula do servidor e
// documento → auditoria_pessoa_data; só período (com ou sem ação) → limites de `id` achados por busca binária na PK,
// com 1 dia de folga, e o filtro exato por `em`. A transação usa `SET LOCAL statement_timeout = '5s'`.
// Nunca devolve `detalhes` nem `ip`; o alvo vem como rótulo ("DOF N° 12P/2026", "matrícula 15-1").
import { ServiceUnavailableException } from '@nestjs/common';
import { fraseAuditoria, type FiltrosConsultaAuditoria, type ItemAuditoria } from '@sisdoc/contratos';
import { DatabaseError, type PoolClient } from 'pg';
import { alvosDoDocumento, rotulosDosAlvos, type LinhaEvento } from './auditoria-alvos';
import { limitesDoPeriodo } from './auditoria-periodo';

export const MENSAGEM_CONSULTA_LENTA = 'A consulta demorou demais; reduza o período.';

/** Filtros traduzidos para os parâmetros da consulta; porIndice diz se a ordem segue os índices por usuário/pessoa. */
type FiltrosResolvidos = {
  usuarioId: string | null;
  pessoasMatricula: string[] | null;
  documento: { pessoas: string[]; ids: string[] } | null;
  limites: { inicio: bigint; fim: bigint } | null;
  porIndice: boolean;
};

/** Nomes dos filtros usados, na ordem fixa, para a auditoria da própria consulta (nunca os valores). */
export function nomesFiltros(filtros: FiltrosConsultaAuditoria): string[] {
  return [
    filtros.usuario ? 'usuario' : null,
    filtros.acao ? 'acao' : null,
    filtros.documento ? 'documento' : null,
    filtros.matricula ? 'matricula' : null,
    filtros.de || filtros.ate ? 'periodo' : null,
  ].filter((nome): nome is string => nome !== null);
}

/** `statement_timeout` estourado vira 503 com a frase do contrato; o resto segue. */
export function traduzirTempoEsgotado(erro: unknown): never {
  if (erro instanceof DatabaseError && erro.code === '57014')
    throw new ServiceUnavailableException(MENSAGEM_CONSULTA_LENTA);
  throw erro;
}

async function usuarioDoFiltro(cliente: PoolClient, matricula: string): Promise<string | null> {
  const resultado = await cliente.query<{ id: string }>(
    'SELECT id FROM seguranca.usuario WHERE upper(btrim(matricula)) = upper(btrim($1::text))',
    [matricula],
  );
  return resultado.rows[0]?.id ?? null;
}

async function pessoasDaMatricula(cliente: PoolClient, matricula: string): Promise<string[]> {
  const resultado = await cliente.query<{ pessoa_id: string }>(
    'SELECT pessoa_id FROM nucleo.matricula WHERE matricula = $1 OR matricula_2 = $1',
    [matricula],
  );
  return resultado.rows.map((linha) => linha.pessoa_id);
}

/** Resolve os filtros na ordem usuário, matrícula, documento, período; null quando algum não acha nada. */
async function resolverFiltros(
  cliente: PoolClient,
  filtros: FiltrosConsultaAuditoria,
): Promise<FiltrosResolvidos | null> {
  const usuarioId = filtros.usuario ? await usuarioDoFiltro(cliente, filtros.usuario) : null;
  if (filtros.usuario && !usuarioId) return null;
  const pessoasMatricula = filtros.matricula ? await pessoasDaMatricula(cliente, filtros.matricula) : null;
  if (pessoasMatricula && !pessoasMatricula.length) return null;
  const documento = filtros.documento ? await alvosDoDocumento(cliente, filtros.documento) : null;
  if (documento && !documento.ids.length) return null;
  const porIndice = Boolean(usuarioId || pessoasMatricula || documento);
  if (porIndice || !filtros.de || !filtros.ate) {
    return { usuarioId, pessoasMatricula, documento, limites: null, porIndice };
  }
  const limites = await limitesDoPeriodo(cliente, filtros.de, filtros.ate);
  if (!limites) return null;
  return { usuarioId, pessoasMatricula, documento, limites, porIndice };
}

function sqlEventos(condicaoCursor: string, porIndice: boolean): string {
  return `
    SELECT a.id::text, a.usuario_id, a.acao, a.entidade, a.entidade_id, a.pessoa_id, a.em,
      u.nome AS usuario_nome, u.matricula AS usuario_matricula
    FROM seguranca.auditoria a
    LEFT JOIN seguranca.usuario u ON u.id = a.usuario_id
    WHERE ($1::uuid IS NULL OR a.usuario_id = $1)
      AND ($2::uuid[] IS NULL OR a.pessoa_id = ANY($2::uuid[]))
      AND ($3::uuid[] IS NULL OR (a.pessoa_id = ANY($3::uuid[]) AND a.entidade_id = ANY($4::uuid[])))
      AND ($5::text IS NULL OR a.acao = $5)
      AND ($6::date IS NULL OR a.em >= ($6::date)::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND ($7::date IS NULL OR a.em < ($7::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND ($8::bigint IS NULL OR a.id >= $8::bigint) AND ($9::bigint IS NULL OR a.id < $9::bigint)
      ${condicaoCursor}
    ORDER BY ${porIndice ? 'a.em DESC, a.id DESC' : 'a.id DESC'}
    LIMIT $10
  `;
}

function condicaoDoCursor(cursor: string | undefined, porIndice: boolean): string {
  if (!cursor) return '';
  return porIndice
    ? 'AND (a.em, a.id) < (SELECT c.em, c.id FROM seguranca.auditoria c WHERE c.id = $11::bigint)'
    : 'AND a.id < $11::bigint';
}

function itemDoEvento(linha: LinhaEvento, alvo: ItemAuditoria['alvo']): ItemAuditoria {
  return {
    id: linha.id,
    em: linha.em.toISOString(),
    acao: linha.acao,
    frase: fraseAuditoria(linha.acao, alvo?.rotulo ?? null),
    entidade: linha.entidade,
    // Máscara atual: só o alvo administrativo (usuário) aparece.
    entidadeId: linha.entidade === 'usuario' ? linha.entidade_id : null,
    usuarioId: linha.usuario_id,
    usuarioNome: linha.usuario_nome,
    usuarioMatricula: linha.usuario_matricula,
    alvo,
  };
}

/**
 * Eventos filtrados, até `limite` linhas (+1 para saber se há mais). Com usuário, matrícula ou documento, a ordem é
 * `em DESC, id DESC` (índices por usuário e por pessoa); só com período ou sem filtro, `id DESC` (PK).
 */
export async function consultarEventos(
  cliente: PoolClient,
  filtros: FiltrosConsultaAuditoria,
  limite: number,
  cursor?: string,
): Promise<ItemAuditoria[]> {
  await cliente.query("SET LOCAL statement_timeout = '5s'");
  const resolvidos = await resolverFiltros(cliente, filtros);
  if (!resolvidos) return [];
  const { usuarioId, pessoasMatricula, documento, limites, porIndice } = resolvidos;
  const resultado = await cliente.query<LinhaEvento>(sqlEventos(condicaoDoCursor(cursor, porIndice), porIndice), [
    usuarioId,
    pessoasMatricula,
    documento?.pessoas ?? null,
    documento?.ids ?? null,
    filtros.acao ?? null,
    filtros.de ?? null,
    filtros.ate ?? null,
    limites?.inicio.toString() ?? null,
    limites?.fim.toString() ?? null,
    limite + 1,
    ...(cursor ? [cursor] : []),
  ]);
  const rotulos = await rotulosDosAlvos(cliente, resultado.rows);
  return resultado.rows.map((linha) => itemDoEvento(linha, rotulos.get(linha.id) ?? null));
}
