import { BadRequestException, Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { iniciarSincronizacaoSchema, type SituacaoSincronizacao } from '@sisdoc/contratos';
import { ExigirAcao, exigirSessao, ipRequisicao, type RequisicaoAutenticada } from '../seguranca/guarda';
import { SincronizacaoService } from './sincronizacao';

/** Pull da API externa: situação (todos os perfis) e pull manual (administrador). O resultado de cada pull
 * com mudanças aparece como carga `canal=api` em /admin/cargas, com relatório e desfazer. */
@Controller()
export class SincronizacaoController {
  constructor(private readonly sincronizacao: SincronizacaoService) {}

  @ExigirAcao('administrar_sincronizacao')
  @Post('admin/sincronizacoes')
  @HttpCode(202)
  iniciar(@Body() corpo: unknown, @Req() req: RequisicaoAutenticada): Promise<SituacaoSincronizacao> {
    const dados = iniciarSincronizacaoSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Informe o tipo do pull: completa ou incremental.');
    return this.sincronizacao.iniciar(exigirSessao(req), ipRequisicao(req), dados.data.tipo);
  }

  @ExigirAcao('consultar_situacao_sincronizacao')
  @Get('sincronizacao/situacao')
  situacao(@Req() req: RequisicaoAutenticada): Promise<SituacaoSincronizacao> {
    return this.sincronizacao.situacao(exigirSessao(req));
  }
}
