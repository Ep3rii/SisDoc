import type { ConsultaDtc, PaginaDtc, TipoDtc } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { perfilPermiteAcao } from '../../seguranca/permissoes';
import {
  camposDaFila,
  colunasModelo,
  lateralUltimaDevolucao,
  parametrosModelo,
  type FatosFila,
} from '../fila-documentos';
import type { Tentativa } from '../resultado-transacao';
import type { ContextoOperacaoDtc } from './dependencias-dtc';
import { TIPOS_DTC } from './linha-dtc';
import { acoesDtc } from './regras-dtc';

type LinhaPaginaDtc = {
  id: string;
  tipo: TipoDtc;
  nome: string;
  matricula: string;
  status: 'rascunho' | 'conferido';
  revisao: number;
  atualizado_em: Date;
  autor_nome: string;
  criado_por: string;
} & FatosFila;

type ContextoFila = Parameters<typeof camposDaFila>[1];

const SQL_PAGINA_DTC = `
        -- Primeiro a página (até 50, já ordenada); só depois os fatos da fatia 5 sobre essas linhas, como em
        -- GET /documentos/lista: o lateral da última devolução e a aprovação do modelo não rodam por documento visível.
        WITH pagina AS (
          SELECT d.id, d.atualizado_em FROM documentos.documento d
          WHERE d.tipo = ANY($1::text[]) AND d.status = $2
            AND (d.criado_por = $3 OR $4::boolean OR (d.status = 'rascunho' AND $5::boolean))
            AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x
              WHERE x.documento_id = d.id AND x.status = 'pendente')
          ORDER BY d.atualizado_em DESC, d.id LIMIT 50
        )
        SELECT d.id, d.tipo, p.nome, v.matricula, d.status, d.revisao, d.atualizado_em, autor.nome AS autor_nome, d.criado_por,
          e.destinatario_id, e.encaminhado_em, destinatario.nome AS destinatario_nome,
          -- Fatia 5 (contracts/listas-documentos.md §2): mesmos campos de GET /documentos/lista, sem decifrar o motivo.
          -- A data da última devolução (lateral) é a mesma de consultaRetornosDocumentos (max por documento).
          CASE WHEN d.status = 'conferido' THEN 'conferidas' WHEN e.id IS NOT NULL THEN 'encaminhadas'
            WHEN devolucao.devolvido_em IS NOT NULL AND d.atualizado_em <= devolucao.devolvido_em THEN 'devolvidas'
            ELSE 'rascunhos' END AS situacao,
          devolucao.devolvido_por_nome, devolucao.devolvido_em,
          cd.conferido_por, conferente.nome AS conferido_por_nome, cd.conferido_em,
          (cd.revisao_pessoa <> p.revisao_fonte OR cd.revisao_vinculo <> v.revisao_fonte) AS fonte_alterada,
          ${colunasModelo('$6', '$7', '$8', '$9')}
        FROM pagina
        JOIN documentos.documento d ON d.id = pagina.id
        JOIN nucleo.pessoa p ON p.id = d.pessoa_id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        JOIN seguranca.usuario autor ON autor.id = d.criado_por
        LEFT JOIN documentos.encaminhamento_dof e ON e.documento_id = d.id AND e.recolhido_em IS NULL
        LEFT JOIN seguranca.usuario destinatario ON destinatario.id = e.destinatario_id
        LEFT JOIN documentos.conferencia_dtc cd ON cd.documento_id = d.id AND cd.revisao_documento = d.revisao AND d.status = 'conferido'
        LEFT JOIN seguranca.usuario conferente ON conferente.id = cd.conferido_por
        ${lateralUltimaDevolucao}
        ORDER BY pagina.atualizado_em DESC, pagina.id
      `;

/** Até 50 documentos visíveis ao perfil, sem as exclusões pendentes. */
async function consultarPaginaDtc(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  consulta: ConsultaDtc,
): Promise<LinhaPaginaDtc[]> {
  const linhas = await cliente.query<LinhaPaginaDtc>(SQL_PAGINA_DTC, [
    consulta.tipo ? [consulta.tipo] : TIPOS_DTC,
    consulta.estado,
    sessao.usuario.id,
    sessao.usuario.papel === 'coordenador' || sessao.usuario.papel === 'admin',
    consulta.estado === 'rascunho',
    ...parametrosModelo(),
  ]);
  return linhas.rows;
}

function apresentarItemDtc(
  sessao: SessaoAutenticada,
  linha: LinhaPaginaDtc,
  contexto: ContextoFila,
): PaginaDtc['itens'][number] {
  const acoes = acoesDtc(sessao, linha);
  return {
    id: linha.id,
    tipo: linha.tipo,
    nome: linha.nome,
    matricula: linha.matricula,
    status: linha.status,
    revisao: linha.revisao,
    atualizadoEm: linha.atualizado_em.toISOString(),
    autorNome: linha.autor_nome,
    acoes,
    ...camposDaFila(linha, contexto, acoes.emitir),
  };
}

/** Lista até 50 documentos visíveis, excluindo exclusões pendentes e auditando a consulta. */
export async function listarDtc(contexto: ContextoOperacaoDtc, consulta: ConsultaDtc): Promise<Tentativa<PaginaDtc>> {
  const { cliente, sessao, ip } = contexto;
  const linhas = await consultarPaginaDtc(cliente, sessao, consulta);
  await auditarConsultaFuncional(cliente, sessao, 'dtc_listadas', 'documento', null, null, ip);
  const contextoFila = {
    usuarioId: sessao.usuario.id,
    podeEmitirPerfil: perfilPermiteAcao(sessao.usuario.papel, 'emitir'),
  };
  return { valor: { itens: linhas.map((linha) => apresentarItemDtc(sessao, linha, contextoFila)) } };
}
