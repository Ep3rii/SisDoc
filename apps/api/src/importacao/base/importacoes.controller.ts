// Rotas da importação da base de 18 tabelas (spec 003, contracts/importacoes-api.md, seções 1 a 3, 5 e 6).
// Só o administrador (`administrar_importacao`; FR-062).
import { BadRequestException, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import {
  envioImportacaoConsultaSchema,
  listaImportacoesConsultaSchema,
  type CargaBaseDetalhe,
  type PaginaImportacoes,
  type RespostaAcaoImportacao,
  type RespostaEnvioImportacao,
} from '@sisdoc/contratos';
import { z } from 'zod';
import { ExigirAcao, exigirSessao, ipRequisicao, type RequisicaoAutenticada } from '../../seguranca/guarda';
import { ImportacoesService, type Solicitante } from './importacoes.service';

function idDaImportacao(id: string): string {
  if (!z.uuid().safeParse(id).success) throw new BadRequestException('Importação inválida.');
  return id;
}

function solicitante(req: RequisicaoAutenticada): Solicitante {
  return { sessao: exigirSessao(req), ip: ipRequisicao(req) };
}

@Controller('admin/importacoes')
export class ImportacoesController {
  constructor(private readonly importacoes: ImportacoesService) {}

  @ExigirAcao('administrar_importacao')
  @Post()
  @HttpCode(202)
  enviar(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<RespostaEnvioImportacao> {
    const dados = envioImportacaoConsultaSchema.safeParse(consulta);
    if (!dados.success) throw new BadRequestException('Informe a data de corte no formato AAAA-MM-DD.');
    return this.importacoes.enviar(solicitante(req), req, dados.data.dataCorte);
  }

  @ExigirAcao('administrar_importacao')
  @Get()
  listar(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<PaginaImportacoes> {
    const dados = listaImportacoesConsultaSchema.safeParse(consulta);
    if (!dados.success) throw new BadRequestException('Consulta inválida; o limite máximo é 50.');
    return this.importacoes.listar(solicitante(req), dados.data);
  }

  @ExigirAcao('administrar_importacao')
  @Get(':id')
  detalhar(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<CargaBaseDetalhe> {
    return this.importacoes.detalhar(solicitante(req), idDaImportacao(id));
  }

  @ExigirAcao('administrar_importacao')
  @Post(':id/cancelar')
  @HttpCode(202)
  cancelar(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<RespostaAcaoImportacao> {
    return this.importacoes.cancelar(solicitante(req), idDaImportacao(id));
  }

  @ExigirAcao('administrar_importacao')
  @Post(':id/descartar')
  @HttpCode(200)
  descartar(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<RespostaAcaoImportacao> {
    return this.importacoes.descartar(solicitante(req), idDaImportacao(id));
  }
}
