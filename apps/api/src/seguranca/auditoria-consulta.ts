// Consulta filtrada da auditoria e exportação em CSV (fatia 9; contracts/auditoria.md §1-§2; research.md R9).
// Sem índice em `em` nem em `acao` (e sem mudar o esquema): usuário → auditoria_usuario_data; matrícula do servidor e
// documento → auditoria_pessoa_data; só período (com ou sem ação) → limites de `id` achados por busca binária na PK,
// com 1 dia de folga, e o filtro exato por `em`. A transação usa `SET LOCAL statement_timeout = '5s'`.
// Nunca devolve `detalhes` nem `ip`; o alvo vem como rótulo ("DOF N° 12P/2026", "matrícula 15-1").
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import {
  fraseAuditoria,
  interpretarNumeroEmissao,
  ROTULOS_DTC,
  type FiltrosConsultaAuditoria,
  type ItemAuditoria,
  type TipoDtc,
} from '@sisdoc/contratos';
import { DatabaseError, type PoolClient } from 'pg';
import { z } from 'zod';

export const MENSAGEM_CONSULTA_LENTA = 'A consulta demorou demais; reduza o período.';
export const LIMITE_EXPORTACAO = 10000;

type LinhaEvento = {
  id: string;
  usuario_id: string | null;
  acao: string;
  entidade: string;
  entidade_id: string | null;
  pessoa_id: string | null;
  em: Date;
  usuario_nome: string | null;
  usuario_matricula: string | null;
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

const rotuloTipo = (tipo: string) => (tipo === 'DOF' ? 'DOF' : (ROTULOS_DTC[tipo as TipoDtc] ?? tipo));

/**
 * Primeiro `id` existente cujo evento tem `em >= limite`, pela busca binária na PK. Os ids crescem com o tempo
 * (`em` = início da transação); a folga de 1 dia aplicada pelo chamador cobre transações longas.
 */
async function primeiroIdDesde(cliente: PoolClient, limite: string, menor: bigint, maior: bigint): Promise<bigint> {
  let baixo = menor;
  let alto = maior + 1n;
  while (baixo < alto) {
    const meio = baixo + (alto - baixo) / 2n;
    const linha = (
      await cliente.query<{ ok: boolean }>(
        'SELECT em >= $2::timestamptz AS ok FROM seguranca.auditoria WHERE id >= $1 ORDER BY id LIMIT 1',
        [meio.toString(), limite],
      )
    ).rows[0];
    if (!linha || linha.ok) alto = meio;
    else baixo = meio + 1n;
  }
  return baixo;
}

/** Limites `[inicio, fim)` de id para o período, com 1 dia de folga de cada lado. */
async function limitesDoPeriodo(
  cliente: PoolClient,
  de: string,
  ate: string,
): Promise<{ inicio: bigint; fim: bigint } | null> {
  const extremos = (
    await cliente.query<{ menor: string | null; maior: string | null; desde: string; antes: string }>(
      `
    SELECT min(id)::text AS menor, max(id)::text AS maior,
      ((($1::date)::timestamp AT TIME ZONE 'America/Sao_Paulo') - interval '1 day')::text AS desde,
      ((($2::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo') + interval '1 day')::text AS antes
    FROM seguranca.auditoria
  `,
      [de, ate],
    )
  ).rows[0];
  if (extremos.menor === null || extremos.maior === null) return null;
  const menor = BigInt(extremos.menor);
  const maior = BigInt(extremos.maior);
  return {
    inicio: await primeiroIdDesde(cliente, extremos.desde, menor, maior),
    fim: await primeiroIdDesde(cliente, extremos.antes, menor, maior),
  };
}

/** Pessoas, documentos e emissões do filtro de documento (UUID de documento ou de emissão, ou número). */
async function alvosDoDocumento(cliente: PoolClient, documento: string): Promise<{ pessoas: string[]; ids: string[] }> {
  let linhas: Array<{ documento_id: string; emissao_id: string | null; pessoa_id: string }>;
  if (z.uuid().safeParse(documento).success) {
    linhas = (
      await cliente.query<{ documento_id: string; emissao_id: string | null; pessoa_id: string }>(
        `
      SELECT d.id AS documento_id, e.id AS emissao_id, d.pessoa_id FROM documentos.documento d
      LEFT JOIN documentos.emissao e ON e.documento_id = d.id WHERE d.id = $1
      UNION
      SELECT d.id, e.id, d.pessoa_id FROM documentos.emissao e JOIN documentos.documento d ON d.id = e.documento_id WHERE e.id = $1
    `,
        [documento],
      )
    ).rows;
  } else {
    const numero = interpretarNumeroEmissao(documento);
    if (!numero) return { pessoas: [], ids: [] };
    linhas = (
      await cliente.query<{ documento_id: string; emissao_id: string | null; pessoa_id: string }>(
        `
      SELECT d.id AS documento_id, e.id AS emissao_id, d.pessoa_id FROM documentos.emissao e
      JOIN documentos.documento d ON d.id = e.documento_id
      WHERE e.numero = $1 AND ($2::int IS NULL OR e.ano = $2) AND (NOT $3::boolean OR e.tipo = 'DOF')
    `,
        [numero.numero, numero.ano, numero.somenteDof],
      )
    ).rows;
  }
  return {
    pessoas: [...new Set(linhas.map((linha) => linha.pessoa_id))],
    ids: [...new Set(linhas.flatMap((linha) => [linha.documento_id, ...(linha.emissao_id ? [linha.emissao_id] : [])]))],
  };
}

/** Rótulos legíveis dos alvos da página, sem nome de servidor (documento, emissão, vínculo, pessoa, usuário). */
async function alvos(cliente: PoolClient, linhas: readonly LinhaEvento[]): Promise<Map<string, ItemAuditoria['alvo']>> {
  const comId = linhas.filter((linha) => linha.entidade_id !== null);
  const ids = [...new Set(comId.map((linha) => linha.entidade_id!))];
  const pessoas = [...new Set(linhas.flatMap((linha) => (linha.pessoa_id ? [linha.pessoa_id] : [])))];
  // Uma consulta por vez: o PoolClient está numa transação, e consultas simultâneas no mesmo cliente
  // estão obsoletas no pg 8 e deixam de funcionar no pg@9.
  type Documento = { id: string; tipo: string; numero: string | null };
  type Emissao = { id: string; tipo: string; numero: string };
  type Vinculo = { id: string; matricula: string; numero_vinculo: number };
  type VinculoPessoa = { pessoa_id: string; matricula: string; numero_vinculo: number };
  type Usuario = { id: string; matricula: string };
  let documentos: Documento[] = [];
  let emissoes: Emissao[] = [];
  let vinculos: Vinculo[] = [];
  let porPessoa: VinculoPessoa[] = [];
  let usuarios: Usuario[] = [];
  if (ids.length) {
    documentos = (
      await cliente.query<Documento>(
        `
      SELECT d.id, d.tipo, e.numero_formatado AS numero FROM documentos.documento d
      LEFT JOIN documentos.emissao e ON e.documento_id = d.id WHERE d.id = ANY($1::uuid[])`,
        [ids],
      )
    ).rows;
    emissoes = (
      await cliente.query<Emissao>(
        'SELECT id, tipo, numero_formatado AS numero FROM documentos.emissao WHERE id = ANY($1::uuid[])',
        [ids],
      )
    ).rows;
    vinculos = (
      await cliente.query<Vinculo>(
        'SELECT id, matricula, numero_vinculo FROM nucleo.vinculo WHERE id = ANY($1::uuid[])',
        [ids],
      )
    ).rows;
    usuarios = (
      await cliente.query<Usuario>('SELECT id, matricula FROM seguranca.usuario WHERE id = ANY($1::uuid[])', [ids])
    ).rows;
  }
  if (pessoas.length) {
    porPessoa = (
      await cliente.query<VinculoPessoa>(
        `
      SELECT DISTINCT ON (pessoa_id) pessoa_id, matricula, numero_vinculo FROM nucleo.vinculo
      WHERE pessoa_id = ANY($1::uuid[]) ORDER BY pessoa_id, matricula, numero_vinculo`,
        [pessoas],
      )
    ).rows;
  }
  const doc = new Map(documentos.map((linha) => [linha.id, linha]));
  const emi = new Map(emissoes.map((linha) => [linha.id, linha]));
  const vin = new Map(vinculos.map((linha) => [linha.id, linha]));
  const pes = new Map(porPessoa.map((linha) => [linha.pessoa_id, linha]));
  const usu = new Map(usuarios.map((linha) => [linha.id, linha]));
  const mapa = new Map<string, ItemAuditoria['alvo']>();
  for (const linha of linhas) {
    const id = linha.entidade_id;
    let alvo: ItemAuditoria['alvo'] = null;
    if (linha.entidade === 'documento' && id) {
      const achado = doc.get(id);
      alvo = {
        tipo: 'documento',
        rotulo: achado ? `${rotuloTipo(achado.tipo)} ${achado.numero ?? 'ainda sem número'}` : 'documento excluído',
      };
    } else if (linha.entidade === 'emissao' && id) {
      const achado = emi.get(id);
      alvo = { tipo: 'emissao', rotulo: achado ? `${rotuloTipo(achado.tipo)} ${achado.numero}` : 'emissão excluída' };
    } else if (linha.entidade === 'usuario' && id) {
      const achado = usu.get(id);
      alvo = { tipo: 'usuario', rotulo: achado ? `usuário ${achado.matricula}` : null };
    } else if (linha.entidade === 'carga') {
      alvo = { tipo: 'carga', rotulo: null };
    } else if (id && vin.has(id)) {
      const achado = vin.get(id)!;
      alvo = { tipo: 'pessoa', rotulo: `matrícula ${achado.matricula}-${achado.numero_vinculo}` };
    } else if (linha.pessoa_id) {
      const achado = pes.get(linha.pessoa_id);
      alvo = { tipo: 'pessoa', rotulo: achado ? `matrícula ${achado.matricula}-${achado.numero_vinculo}` : null };
    }
    mapa.set(linha.id, alvo);
  }
  return mapa;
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
  const vazio: ItemAuditoria[] = [];
  let usuarioId: string | null = null;
  if (filtros.usuario) {
    usuarioId =
      (
        await cliente.query<{ id: string }>(
          'SELECT id FROM seguranca.usuario WHERE upper(btrim(matricula)) = upper(btrim($1::text))',
          [filtros.usuario],
        )
      ).rows[0]?.id ?? null;
    if (!usuarioId) return vazio;
  }
  let pessoasMatricula: string[] | null = null;
  if (filtros.matricula) {
    pessoasMatricula = (
      await cliente.query<{ pessoa_id: string }>(
        'SELECT pessoa_id FROM nucleo.matricula WHERE matricula = $1 OR matricula_2 = $1',
        [filtros.matricula],
      )
    ).rows.map((linha) => linha.pessoa_id);
    if (!pessoasMatricula.length) return vazio;
  }
  let documento: { pessoas: string[]; ids: string[] } | null = null;
  if (filtros.documento) {
    documento = await alvosDoDocumento(cliente, filtros.documento);
    if (!documento.ids.length) return vazio;
  }
  const porIndice = Boolean(usuarioId || pessoasMatricula || documento);
  let limites: { inicio: bigint; fim: bigint } | null = null;
  if (!porIndice && filtros.de && filtros.ate) {
    limites = await limitesDoPeriodo(cliente, filtros.de, filtros.ate);
    if (!limites) return vazio;
  }
  const condicaoCursor = !cursor
    ? ''
    : porIndice
      ? 'AND (a.em, a.id) < (SELECT c.em, c.id FROM seguranca.auditoria c WHERE c.id = $11::bigint)'
      : 'AND a.id < $11::bigint';
  const resultado = await cliente.query<LinhaEvento>(
    `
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
  `,
    [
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
    ],
  );
  const rotulos = await alvos(cliente, resultado.rows);
  return resultado.rows.map((linha) => {
    const alvo = rotulos.get(linha.id) ?? null;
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
  });
}

/** Data e hora em São Paulo, "dd/mm/aaaa hh:mm:ss". */
export function dataHoraSaoPaulo(valor: Date): string {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(valor)
      .map((parte) => [parte.type, parte.value]),
  );
  return `${partes.day}/${partes.month}/${partes.year} ${partes.hour}:${partes.minute}:${partes.second}`;
}

/** Nome do arquivo da exportação, "auditoria-AAAAMMDD-HHMMSS.csv", no horário de São Paulo. */
export function nomeArquivoExportacao(agora: Date): string {
  const [data, hora] = dataHoraSaoPaulo(agora).split(' ');
  const [dia, mes, ano] = data.split('/');
  return `auditoria-${ano}${mes}${dia}-${hora.replaceAll(':', '')}.csv`;
}

/** Célula que começa como fórmula de planilha (=, +, -, @) é prefixada com "'" (injeção de CSV). */
export function celulaSegura(valor: string): string {
  return /^[=+\-@]/.test(valor) ? `'${valor}` : valor;
}

/** Linhas do CSV: Data, Usuário, Matrícula do usuário, Ação, Alvo. Acima de 10.000 linhas, 400. */
export function linhasCsv(itens: readonly ItemAuditoria[]): string[][] {
  if (itens.length > LIMITE_EXPORTACAO) throw new BadRequestException('Reduza o período: o limite é 10.000 linhas.');
  return [
    ['Data', 'Usuário', 'Matrícula do usuário', 'Ação', 'Alvo'],
    ...itens.map((item) =>
      [
        dataHoraSaoPaulo(new Date(item.em)),
        item.usuarioNome ?? 'Não identificado',
        item.usuarioMatricula ?? '',
        item.frase,
        item.alvo?.rotulo ?? '',
      ].map(celulaSegura),
    ),
  ];
}
