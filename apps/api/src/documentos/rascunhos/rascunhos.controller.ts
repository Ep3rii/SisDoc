import type { ServerResponse } from 'node:http';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  atualizarBlocosDofSchema,
  atualizarProcessoDofSchema,
  atualizarRascunhoDofSchema,
  criarRascunhoDofSchema,
  conferirDofSchema,
  confirmarInicioDofSchema,
  devolverConferidoDofSchema,
  devolverRascunhoDofSchema,
  encaminharRascunhoDofSchema,
  paginaUuidQuerySchema,
  previaConferidaDofSchema,
  provaFonteDofSchema,
  recolherRascunhoDofSchema,
  consultaListaDocumentosSchema,
  salvarRascunhoDofSchema,
  type DadosFontePreviaDof,
  type ListaDocumentos,
  type PaginaConferidosDof,
  type PaginaCoordenadoresDof,
  type PaginaEncaminhamentosDof,
  type PaginaRascunhosDof,
  type PreconferenciaDof,
  type PreviaConferidaDof,
  type RascunhoDof,
  type ResultadoConferenciaDof,
  type ResultadoDevolucaoConferidoDof,
  type ResultadoDevolucaoDof,
  type ResultadoSalvarRascunhoDof,
  type UltimaDevolucaoDof,
} from '@sisdoc/contratos';
import { renderizarPreviaDof } from '@sisdoc/templates';
import { z } from 'zod';
import { ExigirAcao, exigirSessao, ipRequisicao, type RequisicaoAutenticada } from '../../seguranca/guarda';
import { RascunhosService } from './rascunhos';
import { ListaDocumentosService } from '../lista-documentos';

function idDocumento(valor: string): string {
  const resultado = z.uuid().safeParse(valor);
  if (!resultado.success) throw new BadRequestException('Identificador de rascunho inválido.');
  return resultado.data;
}

/** As quatro filas paginadas por UUID recusam a consulta com a mesma mensagem. */
function paginaDaConsulta(consulta: unknown): z.infer<typeof paginaUuidQuerySchema> {
  const dados = paginaUuidQuerySchema.safeParse(consulta);
  if (!dados.success) throw new BadRequestException('Paginação inválida; o limite máximo é 50.');
  return dados.data;
}

function responderPrevia(resposta: ServerResponse, html: string, revisao: number): void {
  resposta.setHeader('Content-Type', 'text/html; charset=utf-8');
  resposta.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox",
  );
  resposta.setHeader('X-Sisdoc-Revisao', String(revisao));
  resposta.end(html);
}

@Controller('documentos')
export class RascunhosController {
  constructor(
    private readonly rascunhos: RascunhosService,
    private readonly lista: ListaDocumentosService,
  ) {}

  @ExigirAcao('consultar_documentos')
  @Get('lista')
  listarDocumentos(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<ListaDocumentos> {
    const dados = consultaListaDocumentosSchema.safeParse(consulta);
    if (!dados.success) throw new BadRequestException('Filtros ou ordenação de documentos inválidos.');
    return this.lista.listar(exigirSessao(req), ipRequisicao(req), dados.data);
  }

  @ExigirAcao('consultar_documentos')
  @Get()
  listar(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<PaginaRascunhosDof> {
    const { limite, cursor } = paginaDaConsulta(consulta);
    return this.rascunhos.listar(exigirSessao(req), ipRequisicao(req), limite, cursor);
  }

  @ExigirAcao('editar_rascunho')
  @Get('coordenadores')
  listarCoordenadores(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<PaginaCoordenadoresDof> {
    const { limite, cursor } = paginaDaConsulta(consulta);
    return this.rascunhos.listarCoordenadores(exigirSessao(req), ipRequisicao(req), limite, cursor);
  }

  @ExigirAcao('receber_encaminhamento')
  @Get('encaminhados')
  listarEncaminhados(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<PaginaEncaminhamentosDof> {
    const { limite, cursor } = paginaDaConsulta(consulta);
    return this.rascunhos.listarEncaminhados(exigirSessao(req), ipRequisicao(req), limite, cursor);
  }

  @ExigirAcao('conferir')
  @Get('conferidos')
  listarConferidos(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<PaginaConferidosDof> {
    const { limite, cursor } = paginaDaConsulta(consulta);
    return this.rascunhos.listarConferidos(exigirSessao(req), ipRequisicao(req), limite, cursor);
  }

  @ExigirAcao('consultar_documentos')
  @Get(':id')
  obter(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<RascunhoDof> {
    return this.rascunhos.obter(exigirSessao(req), ipRequisicao(req), idDocumento(id));
  }

  @ExigirAcao('consultar_documentos')
  @Get(':id/ultima-devolucao')
  ultimaDevolucao(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<UltimaDevolucaoDof> {
    return this.rascunhos.ultimaDevolucao(exigirSessao(req), ipRequisicao(req), idDocumento(id));
  }

  @ExigirAcao('consultar_documentos')
  @Get(':id/previa')
  async previa(
    @Param('id') id: string,
    @Req() req: RequisicaoAutenticada,
    @Res() resposta: ServerResponse,
  ): Promise<void> {
    const { conteudo, fonte } = await this.rascunhos.obterParaPrevia(
      exigirSessao(req),
      ipRequisicao(req),
      idDocumento(id),
    );
    responderPrevia(resposta, renderizarPreviaDof({ ...conteudo, fonte }), conteudo.revisao);
  }

  // Consulta da DOF conferida: leitura (o admin consulta documentos); a regra de linha fica no serviço.
  @ExigirAcao('consultar_documentos')
  @Get(':id/previa-conferida')
  async previaConferida(
    @Param('id') id: string,
    @Req() req: RequisicaoAutenticada,
    @Res() resposta: ServerResponse,
  ): Promise<void> {
    const { conteudo, fonte, fonteSelecionadaAlterada } = await this.rascunhos.obterParaPrevia(
      exigirSessao(req),
      ipRequisicao(req),
      idDocumento(id),
      'conferido',
    );
    if (fonteSelecionadaAlterada === null) throw new Error('DOF conferida sem registro correspondente.');
    responderPrevia(resposta, renderizarPreviaDof({ ...conteudo, fonte, fonteSelecionadaAlterada }), conteudo.revisao);
  }

  @ExigirAcao('consultar_documentos')
  @Get(':id/dados-previa-conferida')
  async dadosPreviaConferida(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<PreviaConferidaDof> {
    const { conteudo, fonte, fonteSelecionadaAlterada } = await this.rascunhos.obterParaPrevia(
      exigirSessao(req),
      ipRequisicao(req),
      idDocumento(id),
      'conferido',
    );
    return previaConferidaDofSchema.parse({
      documentoId: conteudo.id,
      revisao: conteudo.revisao,
      status: 'conferido',
      nome: conteudo.nome,
      matricula: conteudo.matricula,
      resultado: conteudo.resultado,
      blocos: conteudo.blocos,
      processo: conteudo.processo,
      fonte,
      fonteSelecionadaAlterada,
    });
  }

  @ExigirAcao('consultar_documentos')
  @Get(':id/dados-previa')
  async dadosPrevia(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<DadosFontePreviaDof> {
    const { fonte } = await this.rascunhos.obterParaPrevia(exigirSessao(req), ipRequisicao(req), idDocumento(id));
    return fonte;
  }

  @ExigirAcao('conferir')
  @Get(':id/preconferencia')
  verificarPreconferencia(
    @Param('id') id: string,
    @Headers('x-sisdoc-fonte-dof') cabecalho: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<PreconferenciaDof> {
    const prova = provaFonteDofSchema.optional().safeParse(cabecalho);
    if (!prova.success) throw new BadRequestException('Identificador da prévia inválido. Feche e reabra a prévia.');
    return this.rascunhos.verificarPreconferencia(exigirSessao(req), ipRequisicao(req), idDocumento(id), prova.data);
  }

  @ExigirAcao('conferir')
  @Post(':id/conferir')
  conferir(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<ResultadoConferenciaDof> {
    const dados = conferirDofSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Confira a revisão, a prévia, as pendências e a confirmação.');
    return this.rascunhos.conferir(exigirSessao(req), ipRequisicao(req), idDocumento(id), dados.data);
  }

  @ExigirAcao('receber_encaminhamento')
  @Post(':id/devolver-conferido')
  devolverConferido(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<ResultadoDevolucaoConferidoDof> {
    const dados = devolverConferidoDofSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Confira a revisão e informe o motivo da devolução.');
    return this.rascunhos.devolverConferido(exigirSessao(req), ipRequisicao(req), idDocumento(id), dados.data);
  }

  @ExigirAcao('criar_rascunho')
  @Post()
  criar(@Body() corpo: unknown, @Req() req: RequisicaoAutenticada): Promise<RascunhoDof> {
    const dados = criarRascunhoDofSchema.safeParse(corpo);
    if (!dados.success)
      throw new BadRequestException('Confira os dados do cálculo e informe o motivo dos lançamentos.');
    return this.rascunhos.criar(exigirSessao(req), ipRequisicao(req), dados.data);
  }

  @ExigirAcao('editar_rascunho')
  @Patch(':id')
  atualizar(@Param('id') id: string, @Body() corpo: unknown, @Req() req: RequisicaoAutenticada): Promise<RascunhoDof> {
    const dados = atualizarRascunhoDofSchema.safeParse(corpo);
    if (!dados.success)
      throw new BadRequestException('Confira a revisão, os dados do cálculo e o motivo da alteração.');
    return this.rascunhos.atualizar(exigirSessao(req), ipRequisicao(req), idDocumento(id), dados.data);
  }

  /** Gravação única do assistente (fatia 10; contracts/rascunho-dof-gravacao.md §2): 400 com a mensagem da validação. */
  @ExigirAcao('editar_rascunho')
  @Patch(':id/completo')
  salvarCompleto(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<ResultadoSalvarRascunhoDof> {
    const dados = salvarRascunhoDofSchema.safeParse(corpo);
    if (!dados.success) {
      throw new BadRequestException(
        dados.error.issues[0]?.message ?? 'Confira a revisão, as seções e o motivo da alteração.',
      );
    }
    return this.rascunhos.salvarCompleto(exigirSessao(req), ipRequisicao(req), idDocumento(id), dados.data);
  }

  @ExigirAcao('editar_rascunho')
  @Patch(':id/blocos')
  atualizarBlocos(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<RascunhoDof> {
    const dados = atualizarBlocosDofSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Confira a revisão, os blocos e o motivo da alteração.');
    return this.rascunhos.atualizarBlocos(exigirSessao(req), ipRequisicao(req), idDocumento(id), dados.data);
  }

  @ExigirAcao('editar_rascunho')
  @Patch(':id/processo')
  atualizarProcesso(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<RascunhoDof> {
    const dados = atualizarProcessoDofSchema.safeParse(corpo);
    if (!dados.success)
      throw new BadRequestException('Confira a revisão, o número do processo e o motivo da alteração.');
    return this.rascunhos.atualizarProcesso(exigirSessao(req), ipRequisicao(req), idDocumento(id), dados.data);
  }

  @ExigirAcao('editar_rascunho')
  @Post(':id/confirmar-inicio')
  confirmarInicio(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<RascunhoDof> {
    const dados = confirmarInicioDofSchema.safeParse(corpo);
    if (!dados.success)
      throw new BadRequestException('Confira a revisão e confirme explicitamente o ajuste do início.');
    return this.rascunhos.confirmarInicio(exigirSessao(req), ipRequisicao(req), idDocumento(id), dados.data);
  }

  @ExigirAcao('editar_rascunho')
  @Post(':id/encaminhar')
  encaminhar(@Param('id') id: string, @Body() corpo: unknown, @Req() req: RequisicaoAutenticada): Promise<RascunhoDof> {
    const dados = encaminharRascunhoDofSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Confira a revisão e o coordenador selecionado.');
    return this.rascunhos.encaminhar(exigirSessao(req), ipRequisicao(req), idDocumento(id), dados.data);
  }

  @ExigirAcao('receber_encaminhamento')
  @Post(':id/devolver')
  devolver(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<ResultadoDevolucaoDof> {
    const dados = devolverRascunhoDofSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Confira a revisão e informe o motivo da devolução.');
    return this.rascunhos.devolver(exigirSessao(req), ipRequisicao(req), idDocumento(id), dados.data);
  }

  @ExigirAcao('editar_rascunho')
  @Post(':id/recolher')
  recolher(@Param('id') id: string, @Body() corpo: unknown, @Req() req: RequisicaoAutenticada): Promise<RascunhoDof> {
    const dados = recolherRascunhoDofSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Confira a revisão e informe o motivo do recolhimento.');
    return this.rascunhos.recolher(exigirSessao(req), ipRequisicao(req), idDocumento(id), dados.data);
  }
}
