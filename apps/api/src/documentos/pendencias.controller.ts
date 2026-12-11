import { BadRequestException, Controller, Get, Query, Req } from '@nestjs/common';
import {
  consultaRecentesSchema,
  recentesSchema,
  type PainelAdmin,
  type Pendencias,
  type Recentes,
} from '@sisdoc/contratos';
import { ExigirAcao, exigirSessao, ipRequisicao, type RequisicaoAutenticada } from '../seguranca/guarda';
import { PainelAdminService } from './painel-admin';
import { PendenciasService } from './pendencias';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** `item` da consulta: ausente, um só (texto) ou repetido (lista); qualquer outra forma é recusada. */
function itensDaConsulta(item: unknown): string[] {
  const lista = item === undefined ? [] : Array.isArray(item) ? item : [item];
  const dados = consultaRecentesSchema.safeParse(lista);
  if (!dados.success) throw new BadRequestException('Informe até 5 itens recentes, só por identificadores.');
  return [...new Set(dados.data)].filter((valor) =>
    valor
      .split(':')
      .slice(1)
      .every((parte) => UUID.test(parte)),
  );
}

@Controller()
export class PendenciasController {
  constructor(
    private readonly pendencias: PendenciasService,
    private readonly painelAdmin: PainelAdminService,
  ) {}

  @ExigirAcao('consultar_documentos')
  @Get('pendencias')
  listar(@Req() req: RequisicaoAutenticada): Promise<Pendencias> {
    return this.pendencias.pendencias(exigirSessao(req));
  }

  @ExigirAcao('consultar_documentos')
  @Get('recentes')
  recentes(@Query('item') item: unknown, @Req() req: RequisicaoAutenticada): Recentes | Promise<Recentes> {
    const itens = itensDaConsulta(item);
    if (!itens.length) {
      exigirSessao(req);
      return recentesSchema.parse({ itens: [], descartados: [] });
    }
    return this.pendencias.recentes(exigirSessao(req), ipRequisicao(req), itens);
  }

  @ExigirAcao('administrar_importacao')
  @Get('admin/painel')
  painel(@Req() req: RequisicaoAutenticada): Promise<PainelAdmin> {
    return this.painelAdmin.painel(exigirSessao(req));
  }
}
