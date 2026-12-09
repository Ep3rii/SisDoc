import { BadRequestException, Controller, Get, Query, Req } from '@nestjs/common';
import { paginaUuidQuerySchema, notificacoesDeclaracoesSchema, retornosDeclaracoesSchema } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import { transacao } from '../banco';
import { confirmarSessao } from '../seguranca/sessao-transacao';
import { papeisPermitidos, perfilPermiteAcao } from '../seguranca/permissoes';
import { ExigirAcao, exigirSessao, ipRequisicao, type RequisicaoAutenticada } from '../seguranca/guarda';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';

export const consultaRetornosDocumentos = `SELECT documento_id, max(em) AS em FROM (
  SELECT documento_id, recolhido_em AS em FROM documentos.encaminhamento_dof
    WHERE recolhido_em IS NOT NULL AND recolhido_por <> encaminhado_por
  UNION ALL SELECT documento_id, devolvido_em AS em FROM documentos.devolucao_conferido_dof
  UNION ALL SELECT documento_id, devolvido_em AS em FROM documentos.devolucao_conferido_dtc
) r GROUP BY documento_id`;
const retornos = consultaRetornosDocumentos;
const acessiveis = `d.status = 'rascunho' AND d.criado_por = $1
  AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x WHERE x.documento_id = d.id AND x.status = 'pendente')`;

export class InteracoesService {
  constructor(private readonly banco: Pool) {}

  async notificacoes(sessao: SessaoAutenticada, ip: string) {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
      // O admin só consulta documentos: não recebe encaminhamentos nem devoluções (fatia 2).
      if (!perfilPermiteAcao(sessao.usuario.papel, 'editar_rascunho')) {
        await auditarConsultaFuncional(cliente, sessao, 'notificacoes_consultadas', 'documento', null, null, ip);
        return notificacoesDeclaracoesSchema.parse({ encaminhados: 0, retornos: 0 });
      }
      const resultado = await cliente.query<{ encaminhados: string; retornos: string }>(
        `
        SELECT
          (SELECT count(DISTINCT d.id) FROM documentos.documento d
            JOIN documentos.encaminhamento_dof e ON e.documento_id = d.id
            WHERE d.status = 'rascunho' AND e.recolhido_em IS NULL
              AND e.destinatario_id = $1 AND $2::boolean
              AND NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x WHERE x.documento_id = d.id AND x.status = 'pendente')) AS encaminhados,
          (SELECT count(*) FROM documentos.documento d JOIN (${retornos}) r ON r.documento_id = d.id
            WHERE ${acessiveis} AND d.atualizado_em <= r.em
              AND NOT EXISTS (SELECT 1 FROM documentos.encaminhamento_dof e WHERE e.documento_id = d.id AND e.recolhido_em IS NULL)) AS retornos`,
        [sessao.usuario.id, perfilPermiteAcao(sessao.usuario.papel, 'receber_encaminhamento')],
      );
      await auditarConsultaFuncional(cliente, sessao, 'notificacoes_consultadas', 'documento', null, null, ip);
      return notificacoesDeclaracoesSchema.parse({
        encaminhados: Number(resultado.rows[0].encaminhados),
        retornos: Number(resultado.rows[0].retornos),
      });
    });
  }

  async retornos(sessao: SessaoAutenticada, ip: string, limite: number, cursor?: string) {
    return transacao(this.banco, async (cliente) => {
      await confirmarSessao(cliente, sessao, papeisPermitidos('consultar_documentos'));
      const resultado = await cliente.query<{ id: string; tipo: string; nome: string; matricula: string; em: Date }>(
        `
        SELECT d.id, d.tipo, p.nome, v.matricula, r.em FROM documentos.documento d
          JOIN (${retornos}) r ON r.documento_id = d.id
          JOIN nucleo.pessoa p ON p.id = d.pessoa_id JOIN nucleo.vinculo v ON v.id = d.vinculo_id
        WHERE ${acessiveis} AND d.atualizado_em <= r.em
          AND NOT EXISTS (SELECT 1 FROM documentos.encaminhamento_dof e WHERE e.documento_id = d.id AND e.recolhido_em IS NULL)
          AND ($2::uuid IS NULL OR d.id > $2) ORDER BY d.id LIMIT $3`,
        [sessao.usuario.id, cursor ?? null, limite + 1],
      );
      await auditarConsultaFuncional(cliente, sessao, 'retornos_listados', 'documento', null, null, ip);
      return retornosDeclaracoesSchema.parse({
        itens: resultado.rows.slice(0, limite).map(({ em, ...linha }) => ({ ...linha, devolvidoEm: em.toISOString() })),
        proximoCursor: resultado.rows.length > limite ? resultado.rows[limite - 1].id : null,
      });
    });
  }
}

@Controller()
export class InteracoesController {
  constructor(private readonly interacoes: InteracoesService) {}
  @ExigirAcao('consultar_documentos')
  @Get('notificacoes/declaracoes')
  notificacoes(@Req() req: RequisicaoAutenticada) {
    return this.interacoes.notificacoes(exigirSessao(req), ipRequisicao(req));
  }
  @ExigirAcao('consultar_documentos')
  @Get('notificacoes/retornos')
  retornos(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada) {
    const dados = paginaUuidQuerySchema.safeParse(consulta);
    if (!dados.success) throw new BadRequestException('Paginação inválida.');
    return this.interacoes.retornos(exigirSessao(req), ipRequisicao(req), dados.data.limite, dados.data.cursor);
  }
}
