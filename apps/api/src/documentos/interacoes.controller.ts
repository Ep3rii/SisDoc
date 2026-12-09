import { BadRequestException, Controller, Get, Query, Req } from '@nestjs/common';
import { paginaUuidQuerySchema } from '@sisdoc/contratos';
import { ExigirAcao, exigirSessao, ipRequisicao, type RequisicaoAutenticada } from '../seguranca/guarda';
import { InteracoesService, type NotificacoesDeclaracoes, type RetornosDeclaracoes } from './interacoes';

@Controller()
export class InteracoesController {
  constructor(private readonly interacoes: InteracoesService) {}
  @ExigirAcao('consultar_documentos')
  @Get('notificacoes/declaracoes')
  notificacoes(@Req() req: RequisicaoAutenticada): Promise<NotificacoesDeclaracoes> {
    return this.interacoes.notificacoes(exigirSessao(req), ipRequisicao(req));
  }
  @ExigirAcao('consultar_documentos')
  @Get('notificacoes/retornos')
  retornos(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<RetornosDeclaracoes> {
    const dados = paginaUuidQuerySchema.safeParse(consulta);
    if (!dados.success) throw new BadRequestException('Paginação inválida.');
    return this.interacoes.retornos(exigirSessao(req), ipRequisicao(req), dados.data.limite, dados.data.cursor);
  }
}
