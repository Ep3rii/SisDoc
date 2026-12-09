import { listaDocumentosSchema, type ConsultaListaDocumentos, type ListaDocumentos } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { transacao } from '../banco';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos, perfilPermiteAcao } from '../seguranca/permissoes';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import {
  camposDaFila,
  colunasModelo,
  lateralUltimaDevolucao,
  parametrosModelo,
  type FatosFila,
} from './fila-documentos';
import { consultaRetornosDocumentos } from './interacoes';

type ItemComFatos = ListaDocumentos['itens'][number] & { _fatos: FatosFila };

const colunas = {
  nome: 'nome',
  matricula: 'matricula',
  autor: 'autor_nome',
  situacao: 'situacao',
  atualizadoEm: 'atualizado_em',
} as const;

/**
 * Classificação dos documentos ativos (fatia 8, T133; research.md R8): uma linha por documento em rascunho ou conferido,
 * com a situação da lista (`rascunhos`, `encaminhadas`, `devolvidas`, `conferidas`), o encaminhamento ativo, a
 * conferência vigente de DOF e DTC e se a fonte mudou depois dela. Exclusões pendentes ficam de fora. Compartilhada por
 * `GET /documentos/lista` e `GET /pendencias`, para que a lista e os cartões do Início nunca divirjam. `filtro` é
 * um trecho `AND ...` acrescentado ao WHERE (com os parâmetros de quem chama).
 */
export function sqlClassificados(filtro = ''): string {
  return `
      SELECT d.id, d.pessoa_id, d.vinculo_id, d.tipo, p.nome, v.matricula, v.numero_vinculo, autor.nome AS autor_nome,
        d.criado_por, d.revisao, d.atualizado_em, e.destinatario_id, e.encaminhado_em, e.encaminhado_por, destinatario.nome AS destinatario_nome,
        c.conferido_em, c.conferido_por,
        -- Conferência vigente de DOF ou DTC (fatia 5): quem, quando e se a fonte mudou depois dela.
        COALESCE(c.conferido_por, cd.conferido_por) AS conf_por, COALESCE(c.conferido_em, cd.conferido_em) AS conf_em,
        COALESCE(conferente.nome, conferente_dtc.nome) AS conf_nome,
        COALESCE(c.revisao_pessoa <> p.revisao_fonte OR c.revisao_vinculo <> v.revisao_fonte,
          cd.revisao_pessoa <> p.revisao_fonte OR cd.revisao_vinculo <> v.revisao_fonte) AS conf_fonte_alterada,
        CASE WHEN d.status = 'conferido' THEN 'conferidas'
          WHEN e.documento_id IS NOT NULL THEN 'encaminhadas'
          WHEN r.em IS NOT NULL AND d.atualizado_em <= r.em THEN 'devolvidas'
          ELSE 'rascunhos' END AS situacao
      FROM documentos.documento d
      JOIN nucleo.pessoa p ON p.id = d.pessoa_id
      JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
      JOIN seguranca.usuario autor ON autor.id = d.criado_por
      LEFT JOIN documentos.encaminhamento_dof e ON e.documento_id = d.id AND e.recolhido_em IS NULL
      LEFT JOIN seguranca.usuario destinatario ON destinatario.id = e.destinatario_id
      LEFT JOIN (${consultaRetornosDocumentos}) r ON r.documento_id = d.id
      LEFT JOIN documentos.conferencia_dof c ON c.documento_id = d.id AND c.revisao_documento = d.revisao AND d.tipo = 'DOF'
      LEFT JOIN seguranca.usuario conferente ON conferente.id = c.conferido_por
      LEFT JOIN documentos.conferencia_dtc cd ON cd.documento_id = d.id AND cd.revisao_documento = d.revisao AND d.tipo <> 'DOF'
      LEFT JOIN seguranca.usuario conferente_dtc ON conferente_dtc.id = cd.conferido_por
      WHERE d.status IN ('rascunho', 'conferido')
        ${filtro}
        AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x WHERE x.documento_id = d.id AND x.status = 'pendente')`;
}

/**
 * Visibilidade de uma linha de `sqlClassificados` para a sessão (`usuario`, `admin` e `coordenador` são os
 * parâmetros de quem chama): a mesma das abas de `GET /documentos/lista`.
 */
export function regraVisibilidade(usuario: string, admin: string, coordenador: string): string {
  return `CASE
            WHEN situacao = 'rascunhos' THEN criado_por = ${usuario} OR ${admin}::boolean OR ${coordenador}::boolean
            WHEN situacao = 'devolvidas' THEN criado_por = ${usuario} OR ${admin}::boolean
            WHEN situacao = 'encaminhadas' THEN criado_por = ${usuario} OR ${admin}::boolean OR (destinatario_id = ${usuario} AND ${coordenador}::boolean)
            WHEN tipo <> 'DOF' THEN criado_por = ${usuario} OR ${admin}::boolean OR ${coordenador}::boolean
            ELSE conferido_em IS NOT NULL AND (criado_por = ${usuario} OR ${admin}::boolean OR (destinatario_id = ${usuario} AND ${coordenador}::boolean)
              OR (${coordenador}::boolean AND conferido_por = criado_por AND destinatario_id IS NULL))
          END`;
}

/**
 * Regra de linha de "Emitir" (sem a matriz, que quem chama acrescenta): no conferido, o autor, o destinatário ou, na
 * DOF conferida pelo próprio autor sem encaminhamento, quem a vê; na DTC conferida sem encaminhamento a outro; no
 * encaminhado, só o destinatário; no rascunho, o autor (contracts/permissoes-e-emissao.md §2).
 */
export function regraLinhaEmitir(usuario: string): string {
  return `CASE
                WHEN situacao = 'conferidas' AND tipo <> 'DOF' THEN destinatario_id IS NULL OR destinatario_id = ${usuario} OR criado_por = ${usuario}
                WHEN situacao = 'conferidas' THEN criado_por = ${usuario} OR destinatario_id = ${usuario}
                  OR (conferido_por = criado_por AND destinatario_id IS NULL)
                WHEN situacao = 'encaminhadas' THEN destinatario_id = ${usuario} AND criado_por <> ${usuario}
                ELSE criado_por = ${usuario} END`;
}

/** Usuário da sessão e os papéis admin e coordenador: os três parâmetros de `regraVisibilidade`, nessa ordem. */
export function parametrosVisibilidade(sessao: SessaoAutenticada): [string, boolean, boolean] {
  return [sessao.usuario.id, sessao.usuario.papel === 'admin', sessao.usuario.papel === 'coordenador'];
}

/**
 * Contagens e página num só snapshot, com os mesmos predicados de autorização. As posições $1..$17 são as de
 * `parametrosListaDocumentos`; a ordenação se repete dentro do jsonb_agg para manter a ordem da página.
 */
function sqlListaDocumentos(consulta: ConsultaListaDocumentos): string {
  return `
        WITH classificados AS (${sqlClassificados(`AND (($1 = 'DOF' AND d.tipo = 'DOF') OR ($1 = 'DTC' AND d.tipo IN ('DTC_IPAM','DTC_COMISSIONADO','DTC_INSS')))
            AND ($2::text IS NULL OR d.tipo = $2)`)}
        ), visiveis AS (
          SELECT * FROM classificados WHERE ${regraVisibilidade('$3', '$4', '$5')}
        ), contagens AS (
          SELECT count(*) FILTER (WHERE situacao = 'rascunhos')::int AS rascunhos,
            count(*) FILTER (WHERE situacao = 'encaminhadas')::int AS encaminhadas,
            count(*) FILTER (WHERE situacao = 'devolvidas')::int AS devolvidas,
            count(*) FILTER (WHERE situacao = 'conferidas')::int AS conferidas FROM visiveis
        ), pagina AS (
          SELECT * FROM visiveis WHERE situacao = $6
          ORDER BY ${colunas[consulta.ordem]} ${consulta.direcao === 'asc' ? 'ASC' : 'DESC'}, id ASC
          LIMIT $7 OFFSET $8
        ), fatos AS (
          -- Só os itens da página: aprovação do modelo, regra vigente, processo e última devolução (sem motivo).
          SELECT pagina.*, devolucao.devolvido_por_nome, devolucao.devolvido_em, ${colunasModelo('$14', '$15', '$16', '$17')}
          FROM pagina JOIN documentos.documento d ON d.id = pagina.id
          ${lateralUltimaDevolucao}
        )
        SELECT jsonb_build_object(
          'itens', COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id', id, 'pessoaId', pessoa_id, 'vinculoId', vinculo_id, 'tipo', tipo,
            'nome', nome, 'matricula', matricula, 'numeroVinculo', numero_vinculo, 'autorNome', autor_nome,
            'situacao', situacao, 'revisao', revisao,
            'somenteLeitura', $4::boolean OR (situacao = 'encaminhadas' AND criado_por <> $3),
            'atualizadoEm', to_char(atualizado_em AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            -- Ações = matriz ($10-$13, perfilPermiteAcao) e regra de linha (contracts/listas-documentos.md §1);
            -- para o admin a matriz nega todas. Fatia 3: a DTC também tem encaminhamento; com ele aberto, só o
            -- destinatário confere ou devolve; no rascunho, o autor só retira o encaminhamento; conferida, o autor
            -- também emite, como na DOF (decisão de 29/11/2026). Fatia 8: COALESCE porque a comparação com o
            -- destinatário nulo dava null (500 na lista do coordenador com rascunho alheio sem encaminhamento).
            'acoes', jsonb_build_object(
              'editar', $10::boolean AND situacao IN ('rascunhos', 'devolvidas'),
              'conferir', COALESCE($11::boolean AND situacao <> 'conferidas' AND CASE
                WHEN tipo = 'DOF' THEN criado_por = $3 OR ($5::boolean AND destinatario_id = $3)
                WHEN situacao = 'encaminhadas' THEN $5::boolean AND destinatario_id = $3
                ELSE criado_por = $3 OR $5::boolean END, false),
              'devolver', COALESCE($12::boolean AND ((situacao = 'encaminhadas' AND destinatario_id = $3 AND criado_por <> $3)
                OR (situacao = 'conferidas' AND CASE
                  WHEN tipo = 'DOF' THEN criado_por = $3 OR destinatario_id = $3
                    OR (conferido_por = criado_por AND destinatario_id IS NULL)
                  ELSE destinatario_id IS NULL OR destinatario_id = $3 END)), false),
              'emitir', COALESCE($13::boolean AND ${regraLinhaEmitir('$3')}, false),
              'retirarEncaminhamento', $10::boolean AND situacao = 'encaminhadas' AND criado_por = $3),
            -- Fatos internos da fatia 5; convertidos em campos do contrato antes da resposta (fila-documentos.ts).
            '_fatos', jsonb_build_object('situacao', situacao, 'criado_por', criado_por, 'destinatario_id', destinatario_id,
              'destinatario_nome', destinatario_nome, 'encaminhado_em', encaminhado_em,
              'devolvido_por_nome', devolvido_por_nome, 'devolvido_em', devolvido_em,
              'conferido_por', conf_por, 'conferido_por_nome', conf_nome, 'conferido_em', conf_em,
              'fonte_alterada', conf_fonte_alterada, 'modelo_aprovado', modelo_aprovado, 'regra_atual', regra_atual,
              'processo_ausente', processo_ausente)
          ) ORDER BY ${colunas[consulta.ordem]} ${consulta.direcao === 'asc' ? 'ASC' : 'DESC'}, id ASC) FROM fatos), '[]'::jsonb),
          'contagens', (SELECT to_jsonb(contagens) FROM contagens),
          'pagina', $9::int,
          'total', (SELECT count(*)::int FROM visiveis WHERE situacao = $6),
          'totalPaginas', (SELECT ceil(count(*)::numeric / $7)::int FROM visiveis WHERE situacao = $6)
        ) AS dados`;
}

function parametrosListaDocumentos(sessao: SessaoAutenticada, consulta: ConsultaListaDocumentos): unknown[] {
  return [
    consulta.grupo,
    consulta.tipo ?? null,
    ...parametrosVisibilidade(sessao),
    consulta.aba,
    consulta.limite,
    (consulta.pagina - 1) * consulta.limite,
    consulta.pagina,
    perfilPermiteAcao(sessao.usuario.papel, 'editar_rascunho'),
    perfilPermiteAcao(sessao.usuario.papel, 'conferir'),
    perfilPermiteAcao(sessao.usuario.papel, 'receber_encaminhamento'),
    perfilPermiteAcao(sessao.usuario.papel, 'emitir'),
    ...parametrosModelo(),
  ];
}

export class ListaDocumentosService {
  constructor(private readonly banco: Pool) {}

  async listar(sessao: SessaoAutenticada, ip: string, consulta: ConsultaListaDocumentos): Promise<ListaDocumentos> {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
      const resultado = await cliente.query<{ dados: unknown }>(
        sqlListaDocumentos(consulta),
        parametrosListaDocumentos(sessao, consulta),
      );
      await auditarConsultaFuncional(cliente, sessao, 'lista_documentos_consultada', 'documento', null, null, ip);
      const dados = resultado.rows[0].dados as Omit<ListaDocumentos, 'itens'> & { itens: ItemComFatos[] };
      const contexto = {
        usuarioId: sessao.usuario.id,
        podeEmitirPerfil: perfilPermiteAcao(sessao.usuario.papel, 'emitir'),
      };
      return listaDocumentosSchema.parse({
        ...dados,
        itens: dados.itens.map(({ _fatos, ...item }) => ({
          ...item,
          ...camposDaFila(_fatos, contexto, item.acoes.emitir),
        })),
      });
    });
  }
}
