import { BadRequestException } from '@nestjs/common';
import {
  cpfSchema,
  type interpretarNumeroEmissao,
  normalizarNomeBusca,
  paginaEmissoesSchema,
  type ConsultaEmissoes,
  type PaginaEmissoes,
} from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { perfilPermiteAcao } from '../seguranca/permissoes';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import type { Tentativa } from './resultado-transacao';
import { consultaSituacao, itemEmissao, tiposPorGrupo, type LinhaSituacao } from './situacao-emissao';

/** Busca `GET /emissoes` já validada fora da transação: escopo, número interpretado, tipos e nomes dos filtros. */
export type PedidoBuscaEmissoes = {
  consulta: ConsultaEmissoes;
  todos: boolean;
  numero: ReturnType<typeof interpretarNumeroEmissao>;
  tipos: string[];
  filtros: string[];
};
type PessoasDoTermo = { pessoas: string[]; pessoasMatricula: string[]; matriculas: string[] };

const SQL_PESSOAS_DO_TERMO = `
      SELECT p.id FROM nucleo.pessoa p
      WHERE ($1::text IS NOT NULL AND p.nome_busca LIKE $1 ESCAPE '#') OR ($2::bytea IS NOT NULL AND p.cpf_hash = $2)
      LIMIT 1001
    `;

const SQL_BUSCA_EMISSOES = `
        ${consultaSituacao.replace(
          'SELECT e.id,',
          `SELECT EXISTS (SELECT 1 FROM documentos.exclusao_documento x
          WHERE x.documento_id = d.id AND x.status = 'pendente') AS exclusao_pendente, e.id,`,
        )}
        WHERE e.tipo = ANY($1::text[])
          AND ($2::boolean OR d.criado_por = $3 OR e.emitido_por = $3)
          AND ($4::text IS NULL OR d.status = $4)
          AND ($5::bigint IS NULL OR e.numero = $5)
          AND ($6::int IS NULL OR e.ano = $6)
          AND ($7::date IS NULL OR e.emitido_em >= ($7::date)::timestamp AT TIME ZONE 'America/Sao_Paulo')
          AND ($8::date IS NULL OR e.emitido_em < ($8::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')
          AND (NOT $9::boolean OR d.pessoa_id = ANY($10::uuid[])
            OR (d.pessoa_id = ANY($11::uuid[]) AND v.matricula = ANY($12::text[])))
          AND ($13::boolean OR NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x
            WHERE x.documento_id = d.id AND x.status = 'pendente'))
          AND ($14::uuid IS NULL OR (e.emitido_em, e.id) < (SELECT r.emitido_em, r.id FROM documentos.emissao r WHERE r.id = $14::uuid))
        ORDER BY e.emitido_em DESC, e.id DESC LIMIT $15
      `;

/** Só os nomes dos filtros usados vão para a auditoria, nunca os valores. */
export function filtrosUsados(consulta: ConsultaEmissoes): string[] {
  return [
    consulta.grupo ? 'grupo' : null,
    consulta.tipo ? 'tipo' : null,
    consulta.situacao ? 'situacao' : null,
    consulta.numero ? 'numero' : null,
    consulta.q !== undefined ? 'termo' : null,
    consulta.de || consulta.ate ? 'periodo' : null,
  ].filter((nome): nome is string => nome !== null);
}

/** Tipo pedido, os do grupo ou todos; um número no formato exclusivo da DOF restringe à DOF. */
export function tiposDaBusca(consulta: ConsultaEmissoes, numero: PedidoBuscaEmissoes['numero']): string[] {
  return (
    consulta.tipo
      ? [consulta.tipo]
      : consulta.grupo
        ? [...tiposPorGrupo[consulta.grupo]]
        : [...tiposPorGrupo.DOF, ...tiposPorGrupo.DTC]
  ).filter((tipo) => !numero?.somenteDof || tipo === 'DOF');
}

/** Pessoas (e matrículas) do termo `q`, pelas regras de `/servidores`: nome atual, CPF (HMAC) e matrícula ou matrícula 2. */
async function pessoasDoTermo(
  cliente: PoolClient,
  protetor: ProtetorDados,
  consulta: ConsultaEmissoes,
): Promise<PessoasDoTermo> {
  const termo = consulta.q ?? '';
  const nome = normalizarNomeBusca(termo);
  const cpf = cpfSchema.safeParse(termo);
  const padraoNome =
    (consulta.tipoBusca === 'nome' || !consulta.tipoBusca) && nome.length >= 3
      ? `%${nome.replace(/[#%_]/g, '#$&')}%`
      : null;
  const cpfHash =
    (consulta.tipoBusca === 'cpf' || !consulta.tipoBusca) && cpf.success ? protetor.hashCpf(cpf.data) : null;
  const matricula =
    (consulta.tipoBusca === 'matricula' || !consulta.tipoBusca) && termo.length <= 15 ? termo.trim() : null;
  const pessoas =
    padraoNome || cpfHash
      ? (await cliente.query<{ id: string }>(SQL_PESSOAS_DO_TERMO, [padraoNome, cpfHash])).rows.map((linha) => linha.id)
      : [];
  if (pessoas.length > 1000)
    throw new BadRequestException('O termo encontrou servidores demais; detalhe o nome ou use CPF ou matrícula.');
  const porMatricula = matricula
    ? (
        await cliente.query<{ matricula: string; pessoa_id: string }>(
          'SELECT m.matricula, m.pessoa_id FROM nucleo.matricula m WHERE m.matricula = $1 OR m.matricula_2 = $1',
          [matricula],
        )
      ).rows
    : [];
  return {
    pessoas,
    pessoasMatricula: porMatricula.map((linha) => linha.pessoa_id),
    matriculas: porMatricula.map((linha) => linha.matricula),
  };
}

/**
 * Corpo da transação da busca: audita primeiro (só os nomes dos filtros), depois recusa cursor inexistente, resolve o
 * termo e lê uma linha além do limite para saber se há próxima página.
 */
export async function buscarPaginaEmissoes(
  cliente: PoolClient,
  contexto: { sessao: SessaoAutenticada; ip: string; protetor: ProtetorDados },
  pedido: PedidoBuscaEmissoes,
): Promise<Tentativa<PaginaEmissoes>> {
  const { sessao, ip, protetor } = contexto;
  const { consulta, todos, numero, tipos, filtros } = pedido;
  await auditarConsultaFuncional(
    cliente,
    sessao,
    todos ? 'historico_geral_consultado' : 'historico_consultado',
    'emissao',
    null,
    null,
    ip,
    { filtros },
  );
  if (consulta.cursor) {
    const existe = await cliente.query('SELECT 1 FROM documentos.emissao WHERE id = $1', [consulta.cursor]);
    if (!existe.rowCount) return { falha: { tipo: 'conflito', mensagem: 'A lista mudou; recomece a busca.' } };
  }
  const termo = consulta.q !== undefined ? await pessoasDoTermo(cliente, protetor, consulta) : null;
  if (termo && !termo.pessoas.length && !termo.pessoasMatricula.length) {
    return { valor: { itens: [], proximoCursor: null } };
  }
  const verExclusao = perfilPermiteAcao(sessao.usuario.papel, 'administrar_documentos');
  const linhas = await cliente.query<LinhaSituacao & { exclusao_pendente: boolean }>(SQL_BUSCA_EMISSOES, [
    tipos,
    todos,
    sessao.usuario.id,
    consulta.situacao ?? null,
    numero?.numero ?? null,
    numero?.ano ?? null,
    consulta.de ?? null,
    consulta.ate ?? null,
    termo !== null,
    termo?.pessoas ?? [],
    termo?.pessoasMatricula ?? [],
    termo?.matriculas ?? [],
    verExclusao,
    consulta.cursor ?? null,
    consulta.limite + 1,
  ]);
  const itens = linhas.rows
    .slice(0, consulta.limite)
    .map((linha) => itemEmissao(sessao, linha, linha.exclusao_pendente));
  return {
    valor: paginaEmissoesSchema.parse({
      itens,
      proximoCursor: linhas.rows.length > consulta.limite ? itens[itens.length - 1].emissaoId : null,
    }),
  };
}
