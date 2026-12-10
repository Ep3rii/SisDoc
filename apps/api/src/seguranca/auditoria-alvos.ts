// Alvos da auditoria: o filtro por documento (UUID ou número) e os rótulos legíveis dos alvos de cada evento,
// sem nome de servidor ("DOF N° 12P/2026", "matrícula 15-1", "usuário 123").
import { interpretarNumeroEmissao, ROTULOS_DTC, type ItemAuditoria, type TipoDtc } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { z } from 'zod';

export type LinhaEvento = {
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

type AlvoEvento = ItemAuditoria['alvo'];
type LinhaDocumentoAlvo = { documento_id: string; emissao_id: string | null; pessoa_id: string };
type Documento = { id: string; tipo: string; numero: string | null };
type Emissao = { id: string; tipo: string; numero: string };
type Vinculo = { id: string; matricula: string; numero_vinculo: number };
type VinculoPessoa = { pessoa_id: string; matricula: string; numero_vinculo: number };
type Usuario = { id: string; matricula: string };

type IndicesAlvos = {
  documentos: Map<string, Documento>;
  emissoes: Map<string, Emissao>;
  vinculos: Map<string, Vinculo>;
  vinculosPorPessoa: Map<string, VinculoPessoa>;
  usuarios: Map<string, Usuario>;
};

const rotuloTipo = (tipo: string): string => (tipo === 'DOF' ? 'DOF' : (ROTULOS_DTC[tipo as TipoDtc] ?? tipo));

async function linhasDoDocumentoPorUuid(cliente: PoolClient, documento: string): Promise<LinhaDocumentoAlvo[]> {
  const resultado = await cliente.query<LinhaDocumentoAlvo>(
    `
      SELECT d.id AS documento_id, e.id AS emissao_id, d.pessoa_id FROM documentos.documento d
      LEFT JOIN documentos.emissao e ON e.documento_id = d.id WHERE d.id = $1
      UNION
      SELECT d.id, e.id, d.pessoa_id FROM documentos.emissao e JOIN documentos.documento d ON d.id = e.documento_id WHERE e.id = $1
    `,
    [documento],
  );
  return resultado.rows;
}

/** Linhas do número de emissão informado; número que não se interpreta não acha nada. */
async function linhasDoDocumentoPorNumero(cliente: PoolClient, documento: string): Promise<LinhaDocumentoAlvo[]> {
  const numero = interpretarNumeroEmissao(documento);
  if (!numero) return [];
  const resultado = await cliente.query<LinhaDocumentoAlvo>(
    `
      SELECT d.id AS documento_id, e.id AS emissao_id, d.pessoa_id FROM documentos.emissao e
      JOIN documentos.documento d ON d.id = e.documento_id
      WHERE e.numero = $1 AND ($2::int IS NULL OR e.ano = $2) AND (NOT $3::boolean OR e.tipo = 'DOF')
    `,
    [numero.numero, numero.ano, numero.somenteDof],
  );
  return resultado.rows;
}

/** Pessoas, documentos e emissões do filtro de documento (UUID de documento ou de emissão, ou número). */
export async function alvosDoDocumento(
  cliente: PoolClient,
  documento: string,
): Promise<{ pessoas: string[]; ids: string[] }> {
  const linhas = z.uuid().safeParse(documento).success
    ? await linhasDoDocumentoPorUuid(cliente, documento)
    : await linhasDoDocumentoPorNumero(cliente, documento);
  return {
    pessoas: [...new Set(linhas.map((linha) => linha.pessoa_id))],
    ids: [...new Set(linhas.flatMap((linha) => [linha.documento_id, ...(linha.emissao_id ? [linha.emissao_id] : [])]))],
  };
}

/**
 * Documentos, emissões, vínculos e usuários dos ids da página. Uma consulta por vez: o PoolClient está numa
 * transação, e consultas simultâneas no mesmo cliente estão obsoletas no pg 8 e deixam de funcionar no pg@9.
 */
async function lerAlvosPorId(
  cliente: PoolClient,
  ids: string[],
): Promise<{ documentos: Documento[]; emissoes: Emissao[]; vinculos: Vinculo[]; usuarios: Usuario[] }> {
  if (!ids.length) return { documentos: [], emissoes: [], vinculos: [], usuarios: [] };
  const documentos = await cliente.query<Documento>(
    `
      SELECT d.id, d.tipo, e.numero_formatado AS numero FROM documentos.documento d
      LEFT JOIN documentos.emissao e ON e.documento_id = d.id WHERE d.id = ANY($1::uuid[])`,
    [ids],
  );
  const emissoes = await cliente.query<Emissao>(
    'SELECT id, tipo, numero_formatado AS numero FROM documentos.emissao WHERE id = ANY($1::uuid[])',
    [ids],
  );
  const vinculos = await cliente.query<Vinculo>(
    'SELECT id, matricula, numero_vinculo FROM nucleo.vinculo WHERE id = ANY($1::uuid[])',
    [ids],
  );
  const usuarios = await cliente.query<Usuario>(
    'SELECT id, matricula FROM seguranca.usuario WHERE id = ANY($1::uuid[])',
    [ids],
  );
  return { documentos: documentos.rows, emissoes: emissoes.rows, vinculos: vinculos.rows, usuarios: usuarios.rows };
}

/** Primeiro vínculo (por matrícula e número) de cada pessoa. */
async function lerVinculosPorPessoa(cliente: PoolClient, pessoas: string[]): Promise<VinculoPessoa[]> {
  if (!pessoas.length) return [];
  const resultado = await cliente.query<VinculoPessoa>(
    `
      SELECT DISTINCT ON (pessoa_id) pessoa_id, matricula, numero_vinculo FROM nucleo.vinculo
      WHERE pessoa_id = ANY($1::uuid[]) ORDER BY pessoa_id, matricula, numero_vinculo`,
    [pessoas],
  );
  return resultado.rows;
}

function rotuloMatricula(vinculo: { matricula: string; numero_vinculo: number }): string {
  return `matrícula ${vinculo.matricula}-${vinculo.numero_vinculo}`;
}

/**
 * Alvo de um evento, pela precedência: documento, emissão e usuário (com id), carga, vínculo achado pelo id,
 * pessoa do evento; documento ou emissão sem id caem nas regras seguintes.
 */
function alvoDoEvento(linha: LinhaEvento, indices: IndicesAlvos): AlvoEvento {
  const id = linha.entidade_id;
  if (linha.entidade === 'documento' && id) {
    const achado = indices.documentos.get(id);
    return {
      tipo: 'documento',
      rotulo: achado ? `${rotuloTipo(achado.tipo)} ${achado.numero ?? 'ainda sem número'}` : 'documento excluído',
    };
  }
  if (linha.entidade === 'emissao' && id) {
    const achado = indices.emissoes.get(id);
    return { tipo: 'emissao', rotulo: achado ? `${rotuloTipo(achado.tipo)} ${achado.numero}` : 'emissão excluída' };
  }
  if (linha.entidade === 'usuario' && id) {
    const achado = indices.usuarios.get(id);
    return { tipo: 'usuario', rotulo: achado ? `usuário ${achado.matricula}` : null };
  }
  if (linha.entidade === 'carga') return { tipo: 'carga', rotulo: null };
  const vinculo = id ? indices.vinculos.get(id) : undefined;
  if (vinculo) return { tipo: 'pessoa', rotulo: rotuloMatricula(vinculo) };
  if (!linha.pessoa_id) return null;
  const achado = indices.vinculosPorPessoa.get(linha.pessoa_id);
  return { tipo: 'pessoa', rotulo: achado ? rotuloMatricula(achado) : null };
}

/** Rótulos legíveis dos alvos da página, sem nome de servidor (documento, emissão, vínculo, pessoa, usuário). */
export async function rotulosDosAlvos(
  cliente: PoolClient,
  linhas: readonly LinhaEvento[],
): Promise<Map<string, AlvoEvento>> {
  const ids = [...new Set(linhas.flatMap((linha) => (linha.entidade_id !== null ? [linha.entidade_id] : [])))];
  const pessoas = [...new Set(linhas.flatMap((linha) => (linha.pessoa_id ? [linha.pessoa_id] : [])))];
  const porId = await lerAlvosPorId(cliente, ids);
  const porPessoa = await lerVinculosPorPessoa(cliente, pessoas);
  const indices: IndicesAlvos = {
    documentos: new Map(porId.documentos.map((linha) => [linha.id, linha])),
    emissoes: new Map(porId.emissoes.map((linha) => [linha.id, linha])),
    vinculos: new Map(porId.vinculos.map((linha) => [linha.id, linha])),
    vinculosPorPessoa: new Map(porPessoa.map((linha) => [linha.pessoa_id, linha])),
    usuarios: new Map(porId.usuarios.map((linha) => [linha.id, linha])),
  };
  return new Map(linhas.map((linha) => [linha.id, alvoDoEvento(linha, indices)]));
}
