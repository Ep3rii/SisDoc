import type {
  PaginaConferidosDof,
  PaginaCoordenadoresDof,
  PaginaEncaminhamentosDof,
  PaginaRascunhosDof,
} from '@sisdoc/contratos';
import { transacao } from '../../banco';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { papeisPermitidos } from '../../seguranca/permissoes';
import { confirmarSessao } from '../../seguranca/sessao-transacao';
import type { LinhaRascunho } from '../contexto-dof';
import type { DependenciasRascunho } from './dependencias-rascunho';

type LinhaListagem = Pick<
  LinhaRascunho,
  'id' | 'pessoa_id' | 'vinculo_id' | 'nome' | 'matricula' | 'revisao' | 'atualizado_em'
>;

type LinhaEncaminhado = LinhaListagem & {
  tipo: 'DOF' | 'DTC_IPAM' | 'DTC_COMISSIONADO' | 'DTC_INSS';
  autor_nome: string;
  encaminhado_em: Date;
};

type LinhaConferido = LinhaListagem & {
  autor_nome: string;
  conferido_por_nome: string;
  conferido_em: Date;
  fonte_selecionada_alterada: boolean;
};

type Pagina<I> = { itens: I[]; proximoCursor: string | null };

const SQL_RASCUNHOS = `
        SELECT d.id, d.pessoa_id, d.vinculo_id, p.nome, v.matricula, d.revisao, d.atualizado_em
        FROM documentos.documento d
        JOIN nucleo.pessoa p ON p.id = d.pessoa_id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        WHERE d.tipo = 'DOF' AND d.status = 'rascunho'
          AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x
            WHERE x.documento_id = d.id AND x.status = 'pendente')
          AND ($1::uuid IS NULL OR d.id > $1::uuid)
          ORDER BY d.id LIMIT $2
      `;

const SQL_COORDENADORES = `
        SELECT id, nome, matricula FROM seguranca.usuario
        WHERE ativo AND papel = 'coordenador' AND id <> $1
          AND ($2::uuid IS NULL OR id > $2::uuid)
        ORDER BY id LIMIT $3
      `;

// Fatia 3: a fila inclui DTCs encaminhadas (contracts/dtc-encaminhamento-e-devolucao.md §4).
const SQL_ENCAMINHADOS = `
        SELECT d.id, d.tipo, d.pessoa_id, d.vinculo_id, p.nome, v.matricula, d.revisao, d.atualizado_em,
          u.nome AS autor_nome, e.encaminhado_em
        FROM documentos.encaminhamento_dof e
        JOIN documentos.documento d ON d.id = e.documento_id
        JOIN nucleo.pessoa p ON p.id = d.pessoa_id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        JOIN seguranca.usuario u ON u.id = d.criado_por
        WHERE e.destinatario_id = $1 AND e.recolhido_em IS NULL
          AND d.status = 'rascunho'
          AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x
            WHERE x.documento_id = d.id AND x.status = 'pendente')
          AND ($2::uuid IS NULL OR d.id > $2::uuid)
        ORDER BY d.id LIMIT $3
      `;

const SQL_CONFERIDOS = `
        SELECT d.id, d.pessoa_id, d.vinculo_id, p.nome, v.matricula, d.revisao, d.atualizado_em,
          autor.nome AS autor_nome, conferente.nome AS conferido_por_nome, c.conferido_em,
          (c.revisao_pessoa <> p.revisao_fonte OR c.revisao_vinculo <> v.revisao_fonte) AS fonte_selecionada_alterada
        FROM documentos.documento d
        JOIN nucleo.pessoa p ON p.id = d.pessoa_id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        JOIN documentos.conferencia_dof c ON c.documento_id = d.id AND c.revisao_documento = d.revisao
        JOIN seguranca.usuario autor ON autor.id = d.criado_por
        JOIN seguranca.usuario conferente ON conferente.id = c.conferido_por
        WHERE d.tipo = 'DOF' AND d.status = 'conferido'
          AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x
            WHERE x.documento_id = d.id AND x.status = 'pendente')
          AND (d.criado_por = $1 OR EXISTS (
            SELECT 1 FROM documentos.encaminhamento_dof e
            JOIN seguranca.usuario u ON u.id = e.destinatario_id
            WHERE e.documento_id = d.id AND e.destinatario_id = $1 AND e.recolhido_em IS NULL
              AND u.ativo AND u.papel = 'coordenador'
          ) OR ($4::boolean AND c.conferido_por = d.criado_por AND NOT EXISTS (
            SELECT 1 FROM documentos.encaminhamento_dof e WHERE e.documento_id = d.id AND e.recolhido_em IS NULL
          )))
          AND ($2::uuid IS NULL OR d.id > $2::uuid)
        ORDER BY d.id LIMIT $3
      `;

/** As consultas trazem `limite + 1` linhas: a sobra só indica que há próxima página, a partir do último item exibido. */
export function paginarPorUuid<L extends { id: string }, I>(
  linhas: L[],
  limite: number,
  mapear: (linha: L) => I,
): Pagina<I> {
  return {
    itens: linhas.slice(0, limite).map((linha) => mapear(linha)),
    proximoCursor: linhas.length > limite ? linhas[limite - 1].id : null,
  };
}

function itemRascunho(linha: LinhaListagem): PaginaRascunhosDof['itens'][number] {
  return {
    id: linha.id,
    pessoaId: linha.pessoa_id,
    vinculoId: linha.vinculo_id,
    nome: linha.nome,
    matricula: linha.matricula,
    revisao: linha.revisao,
    atualizadoEm: linha.atualizado_em.toISOString(),
  };
}

function itemEncaminhado(linha: LinhaEncaminhado): PaginaEncaminhamentosDof['itens'][number] {
  return {
    id: linha.id,
    tipo: linha.tipo,
    pessoaId: linha.pessoa_id,
    vinculoId: linha.vinculo_id,
    nome: linha.nome,
    matricula: linha.matricula,
    revisao: linha.revisao,
    atualizadoEm: linha.atualizado_em.toISOString(),
    autorNome: linha.autor_nome,
    encaminhadoEm: linha.encaminhado_em.toISOString(),
  };
}

function itemConferido(linha: LinhaConferido): PaginaConferidosDof['itens'][number] {
  return {
    id: linha.id,
    pessoaId: linha.pessoa_id,
    vinculoId: linha.vinculo_id,
    nome: linha.nome,
    matricula: linha.matricula,
    revisao: linha.revisao,
    atualizadoEm: linha.atualizado_em.toISOString(),
    autorNome: linha.autor_nome,
    conferidoPorNome: linha.conferido_por_nome,
    conferidoEm: linha.conferido_em.toISOString(),
    fonteSelecionadaAlterada: linha.fonte_selecionada_alterada,
  };
}

/** Pagina rascunhos autorizados por UUID, ocultando exclusões pendentes e auditando a consulta. */
export function listarRascunhos(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  limite: number,
  cursor?: string,
): Promise<PaginaRascunhosDof> {
  return transacao(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
    const consulta = await cliente.query<LinhaListagem>(SQL_RASCUNHOS, [cursor ?? null, limite + 1]);
    await auditarConsultaFuncional(cliente, sessao, 'rascunhos_listados', 'documento', null, null, ip);
    return paginarPorUuid(consulta.rows, limite, itemRascunho);
  });
}

/** Lista somente coordenadores ativos elegíveis a encaminhamento, excluindo o próprio usuário. */
export function listarCoordenadores(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  limite: number,
  cursor?: string,
): Promise<PaginaCoordenadoresDof> {
  return transacao(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('editar_rascunho'));
    const consulta = await cliente.query<{ id: string; nome: string; matricula: string }>(SQL_COORDENADORES, [
      sessao.usuario.id,
      cursor ?? null,
      limite + 1,
    ]);
    await auditarConsultaFuncional(cliente, sessao, 'coordenadores_listados', 'usuario', null, null, ip);
    return paginarPorUuid(consulta.rows, limite, (linha) => linha);
  });
}

/** Pagina encaminhamentos ativos acessíveis ao destinatário ou à revisão administrativa. */
export function listarEncaminhados(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  limite: number,
  cursor?: string,
): Promise<PaginaEncaminhamentosDof> {
  return transacao(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('receber_encaminhamento'));
    const consulta = await cliente.query<LinhaEncaminhado>(SQL_ENCAMINHADOS, [
      sessao.usuario.id,
      cursor ?? null,
      limite + 1,
    ]);
    await auditarConsultaFuncional(cliente, sessao, 'encaminhamentos_listados', 'documento', null, null, ip);
    return paginarPorUuid(consulta.rows, limite, itemEncaminhado);
  });
}

/** Pagina conferências disponíveis para emissão, respeitando autoria, destinatário e acesso administrativo. */
export function listarConferidos(
  dependencias: DependenciasRascunho,
  sessao: SessaoAutenticada,
  ip: string,
  limite: number,
  cursor?: string,
): Promise<PaginaConferidosDof> {
  return transacao(dependencias.banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('conferir'));
    const consulta = await cliente.query<LinhaConferido>(SQL_CONFERIDOS, [
      sessao.usuario.id,
      cursor ?? null,
      limite + 1,
      sessao.usuario.papel === 'coordenador',
    ]);
    await auditarConsultaFuncional(cliente, sessao, 'conferidos_dof_listados', 'documento', null, null, ip);
    return paginarPorUuid(consulta.rows, limite, itemConferido);
  });
}
