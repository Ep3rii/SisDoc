// Documentos de uma pessoa na ficha do servidor, com o que a sessão pode abrir e a falha do PDF.
import { NotFoundException } from '@nestjs/common';
import { documentosServidorSchema, type DocumentosServidor } from '@sisdoc/contratos';
import { transacao } from '../banco';
import { MAXIMO_TENTATIVAS_PDF } from '../documentos/processador-pdf-emissao';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { papeisPermitidos, perfilPermiteAcao } from '../seguranca/permissoes';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import type { DependenciasServidores } from './dependencias-servidores';

type ItemDocumentoServidor = DocumentosServidor['itens'][number];

type LinhaDocumentoServidor = {
  id: string;
  vinculo_id: string;
  matricula: string;
  numero_vinculo: number;
  tipo: ItemDocumentoServidor['tipo'];
  situacao: ItemDocumentoServidor['situacao'];
  atualizado_em: Date;
  numero: string | null;
  emissao_id: string | null;
  abrivel: boolean;
  falha_pdf: ItemDocumentoServidor['falhaPdf'];
};

const SQL_DOCUMENTOS_SERVIDOR = `
        WITH pagina AS (
        SELECT d.id, d.vinculo_id, v.matricula, v.numero_vinculo, d.tipo, d.atualizado_em, d.status, d.criado_por, d.revisao,
          CASE WHEN d.status = 'rascunho' AND EXISTS (
            SELECT 1 FROM documentos.encaminhamento_dof x WHERE x.documento_id = d.id AND x.recolhido_em IS NULL
          ) THEN 'encaminhado' ELSE d.status END AS situacao,
          e.numero_formatado AS numero, e.id AS emissao_id
        FROM documentos.documento d
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id AND v.pessoa_id = d.pessoa_id
        LEFT JOIN documentos.emissao e ON e.documento_id = d.id
        WHERE d.pessoa_id = $1 AND ($2::uuid IS NULL OR d.id > $2)
          AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x WHERE x.documento_id = d.id AND x.status = 'pendente')
          AND (
            d.status = 'rascunho'
            OR (d.status = 'conferido' AND (d.criado_por = $3 OR $4::boolean
              OR (d.tipo <> 'DOF' AND $5::boolean)
              OR EXISTS (SELECT 1 FROM documentos.encaminhamento_dof x
                JOIN seguranca.usuario u ON u.id = x.destinatario_id
                WHERE x.documento_id = d.id AND x.destinatario_id = $3 AND x.recolhido_em IS NULL
                  AND u.ativo AND u.papel IN ('coordenador', 'admin'))))
            OR (d.status IN ('emitido', 'cancelado') AND e.id IS NOT NULL
              AND EXISTS (SELECT 1 FROM documentos.emissao_aprovacao a WHERE a.emissao_id = e.id)
              AND (d.criado_por = $3 OR e.emitido_por = $3 OR $5::boolean))
          )
        ORDER BY d.id LIMIT $6
        )
        -- Fatia 5 (revisão): só nos itens da página, se a sessão abre o item e a falha do PDF da emissão.
        -- abrivel do não emitido = a mesma visibilidade de GET /documentos/lista (lista-documentos.ts, visiveis),
        -- pela aba em que o item cai; assim a ficha só oferece abrir o que a lista desta sessão mostra.
        SELECT pagina.id, pagina.vinculo_id, pagina.matricula, pagina.numero_vinculo, pagina.tipo, pagina.atualizado_em,
          pagina.situacao, pagina.numero, pagina.emissao_id,
          CASE
            WHEN pagina.status IN ('emitido', 'cancelado') THEN pagina.emissao_id IS NOT NULL
            WHEN pagina.status = 'conferido' AND pagina.tipo <> 'DOF' THEN pagina.criado_por = $3 OR $4::boolean OR $7::boolean
            WHEN pagina.status = 'conferido' THEN c.conferido_em IS NOT NULL AND (pagina.criado_por = $3 OR $4::boolean
              OR (enc.destinatario_id = $3 AND $7::boolean)
              OR ($7::boolean AND c.conferido_por = pagina.criado_por AND enc.destinatario_id IS NULL))
            WHEN enc.documento_id IS NOT NULL THEN pagina.criado_por = $3 OR $4::boolean OR (enc.destinatario_id = $3 AND $7::boolean)
            WHEN EXISTS (SELECT 1 FROM documentos.encaminhamento_dof x WHERE x.documento_id = pagina.id
                AND x.recolhido_em IS NOT NULL AND x.recolhido_por <> x.encaminhado_por AND x.recolhido_em >= pagina.atualizado_em)
              OR EXISTS (SELECT 1 FROM documentos.devolucao_conferido_dof x WHERE x.documento_id = pagina.id
                AND x.devolvido_em >= pagina.atualizado_em)
              OR EXISTS (SELECT 1 FROM documentos.devolucao_conferido_dtc x WHERE x.documento_id = pagina.id
                AND x.devolvido_em >= pagina.atualizado_em)
              THEN pagina.criado_por = $3 OR $4::boolean
            ELSE pagina.criado_por = $3 OR $4::boolean OR $7::boolean
          END AS abrivel,
          CASE WHEN j.status = 'falhou' THEN CASE WHEN j.erro_sanitizado IS NOT NULL AND j.tentativas >= $8
            THEN 'persistente' ELSE 'nova_tentativa' END END AS falha_pdf
        FROM pagina
        LEFT JOIN documentos.encaminhamento_dof enc ON enc.documento_id = pagina.id AND enc.recolhido_em IS NULL
        LEFT JOIN documentos.conferencia_dof c ON c.documento_id = pagina.id AND pagina.tipo = 'DOF'
          AND c.revisao_documento = pagina.revisao
        LEFT JOIN documentos.job_pdf j ON j.emissao_id = pagina.emissao_id
        ORDER BY pagina.id
      `;

/** Os oito parâmetros da consulta, na numeração $1..$8 usada no SQL. */
function parametrosDocumentos(
  sessao: SessaoAutenticada,
  pessoaId: string,
  limite: number,
  cursor: string | undefined,
): unknown[] {
  return [
    pessoaId,
    cursor ?? null,
    sessao.usuario.id,
    sessao.usuario.papel === 'admin',
    perfilPermiteAcao(sessao.usuario.papel, 'historico_terceiros'),
    limite + 1,
    sessao.usuario.papel === 'coordenador',
    MAXIMO_TENTATIVAS_PDF,
  ];
}

function itemDocumentoServidor(linha: LinhaDocumentoServidor): ItemDocumentoServidor {
  return {
    id: linha.id,
    vinculoId: linha.vinculo_id,
    matricula: linha.matricula,
    numeroVinculo: linha.numero_vinculo,
    tipo: linha.tipo,
    situacao: linha.situacao,
    atualizadoEm: linha.atualizado_em.toISOString(),
    numero: linha.numero,
    emissaoId: linha.emissao_id,
    abrivel: linha.abrivel,
    falhaPdf: linha.falha_pdf,
  };
}

export async function documentosDoServidor(
  { banco }: DependenciasServidores,
  sessao: SessaoAutenticada,
  ip: string,
  pessoaId: string,
  limite: number,
  cursor?: string,
): Promise<DocumentosServidor> {
  return transacao(banco, async (cliente) => {
    await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
    const pessoa = await cliente.query('SELECT id FROM nucleo.pessoa WHERE id = $1', [pessoaId]);
    if (!pessoa.rowCount) throw new NotFoundException('Pessoa não encontrada.');
    const consulta = await cliente.query<LinhaDocumentoServidor>(
      SQL_DOCUMENTOS_SERVIDOR,
      parametrosDocumentos(sessao, pessoaId, limite, cursor),
    );
    await auditarConsultaFuncional(
      cliente,
      sessao,
      'documentos_servidor_consultados',
      'pessoa',
      pessoaId,
      pessoaId,
      ip,
    );
    return documentosServidorSchema.parse({
      itens: consulta.rows.slice(0, limite).map(itemDocumentoServidor),
      proximoCursor: consulta.rows.length > limite ? consulta.rows[limite - 1].id : null,
    });
  });
}
