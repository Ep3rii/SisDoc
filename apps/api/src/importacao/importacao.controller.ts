import { BadRequestException, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { tabelaCargaSchema } from '@sisdoc/contratos';
import { z } from 'zod';
import { ExigirAcao, exigirSessao, ipRequisicao, type RequisicaoAutenticada } from '../seguranca/guarda';
import { lerCorpoBruto } from './corpo-arquivo';
import { ImportacaoService } from './importacao';

const envioSchema = z.strictObject({
  modo: z.enum(['validar', 'gravar']),
  modoCarga: z.enum(['incremental', 'completa']).default('incremental'),
  tabela: tabelaCargaSchema.optional(),
  aba: z.string().min(1).max(200).optional(),
  validacao: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});

const paginaSchema = z.strictObject({
  limite: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.iso.datetime().optional(),
});

/** Importação única pelo canal arquivo (spec 000-baseline). */
@Controller('admin/cargas')
export class ImportacaoController {
  constructor(private readonly importacao: ImportacaoService) {}

  @ExigirAcao('administrar_importacao')
  @Post('abas')
  @HttpCode(200)
  async abas(@Req() req: RequisicaoAutenticada) {
    return this.importacao.abas(exigirSessao(req), await lerCorpoBruto(req));
  }

  @ExigirAcao('administrar_importacao')
  @Post()
  @HttpCode(200)
  async enviar(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada) {
    const dados = envioSchema.safeParse(consulta);
    if (!dados.success)
      throw new BadRequestException(
        'Informe modo validar ou gravar, modo da carga e, se for um único arquivo, a tabela.',
      );
    return this.importacao.enviar(exigirSessao(req), ipRequisicao(req), dados.data, await lerCorpoBruto(req));
  }

  @ExigirAcao('administrar_importacao')
  @Get()
  listar(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada) {
    const dados = paginaSchema.safeParse(consulta);
    if (!dados.success) throw new BadRequestException('Paginação inválida; o limite máximo é 50.');
    return this.importacao.listar(exigirSessao(req), ipRequisicao(req), dados.data.limite, dados.data.cursor);
  }

  @ExigirAcao('administrar_importacao')
  @Get(':id/ocorrencias')
  ocorrencias(@Param('id') id: string, @Req() req: RequisicaoAutenticada) {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Carga inválida.');
    return this.importacao.ocorrencias(exigirSessao(req), id);
  }

  @ExigirAcao('administrar_importacao')
  @Post(':id/desfazer')
  @HttpCode(200)
  desfazer(@Param('id') id: string, @Req() req: RequisicaoAutenticada) {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Carga inválida.');
    return this.importacao.desfazer(exigirSessao(req), ipRequisicao(req), id);
  }
}
