import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  atualizarDtcSchema,
  chaveIdempotenciaSchema,
  conferirDtcSchema,
  consultaDtcSchema,
  copiarEmitidoSchema,
  criarDtcSchema,
  devolverDtcSchema,
  emitirDtcSchema,
  encaminharDocumentoSchema,
  recolherDocumentoSchema,
  type DocumentoDtc,
  type PaginaDtc,
  type PreviaDtc,
  type ResultadoCopiaEmitido,
  type ResultadoTransicaoDtc,
  type SituacaoEmissao,
  type UltimaDevolucaoDtc,
} from '@sisdoc/contratos';
import { z } from 'zod';
import { ExigirAcao, exigirSessao, ipRequisicao, type RequisicaoAutenticada } from '../../seguranca/guarda';
import { DtcService } from './dtcs';

function identificador(valor: string): string {
  const resultado = z.uuid().safeParse(valor);
  if (!resultado.success) throw new BadRequestException('Identificador de DTC inválido.');
  return resultado.data;
}

function mensagemValidacao(erro: z.ZodError, padrao: string): string {
  const personalizada = erro.issues.find((problema) => problema.code === 'custom')?.message;
  return personalizada ?? padrao;
}

@Controller('dtc')
export class DtcController {
  constructor(private readonly dtc: DtcService) {}

  @ExigirAcao('consultar_documentos')
  @Get()
  listar(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<PaginaDtc> {
    const dados = consultaDtcSchema.safeParse(consulta);
    if (!dados.success) throw new BadRequestException('Consulta de DTC inválida.');
    return this.dtc.listar(exigirSessao(req), ipRequisicao(req), dados.data);
  }

  @ExigirAcao('criar_rascunho')
  @Post()
  criar(@Body() corpo: unknown, @Req() req: RequisicaoAutenticada): Promise<DocumentoDtc> {
    const dados = criarDtcSchema.safeParse(corpo);
    if (!dados.success) {
      throw new BadRequestException(
        mensagemValidacao(dados.error, 'Confira os períodos, os dados do tipo de DTC e a confirmação dos dados.'),
      );
    }
    return this.dtc.criar(exigirSessao(req), ipRequisicao(req), dados.data);
  }

  @ExigirAcao('consultar_documentos')
  @Get(':id')
  obter(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<DocumentoDtc> {
    return this.dtc.obter(exigirSessao(req), ipRequisicao(req), identificador(id));
  }

  @ExigirAcao('editar_rascunho')
  @Patch(':id')
  atualizar(@Param('id') id: string, @Body() corpo: unknown, @Req() req: RequisicaoAutenticada): Promise<DocumentoDtc> {
    const documentoId = identificador(id);
    const dados = atualizarDtcSchema.safeParse(corpo);
    if (!dados.success) {
      throw new BadRequestException(
        mensagemValidacao(dados.error, 'Confira os períodos, a revisão e o motivo da alteração.'),
      );
    }
    return this.dtc.atualizar(exigirSessao(req), ipRequisicao(req), documentoId, dados.data);
  }

  @ExigirAcao('consultar_documentos')
  @Get(':id/previa')
  previa(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<PreviaDtc> {
    return this.dtc.previa(exigirSessao(req), ipRequisicao(req), identificador(id));
  }

  /** Motivo da última devolução, só para participantes e auditado (fatia 5; contracts/dtc-encaminhamento-e-devolucao.md §1). */
  @ExigirAcao('consultar_documentos')
  @Get(':id/ultima-devolucao')
  ultimaDevolucao(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<UltimaDevolucaoDtc> {
    return this.dtc.ultimaDevolucao(exigirSessao(req), ipRequisicao(req), identificador(id));
  }

  @ExigirAcao('conferir')
  @Post(':id/conferir')
  @HttpCode(200)
  conferir(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<ResultadoTransicaoDtc> {
    const documentoId = identificador(id);
    const dados = conferirDtcSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Reabra a prévia e confirme a conferência.');
    return this.dtc.conferir(exigirSessao(req), ipRequisicao(req), documentoId, dados.data);
  }

  @ExigirAcao('receber_encaminhamento')
  @Post(':id/devolver')
  @HttpCode(200)
  devolver(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<ResultadoTransicaoDtc> {
    const documentoId = identificador(id);
    const dados = devolverDtcSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Informe a revisão e o motivo da devolução.');
    return this.dtc.devolver(exigirSessao(req), ipRequisicao(req), documentoId, dados.data);
  }

  @ExigirAcao('emitir')
  @Post(':id/emitir')
  @HttpCode(200)
  emitir(
    @Param('id') id: string,
    @Headers('idempotency-key') chave: unknown,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<SituacaoEmissao> {
    const documentoId = identificador(id);
    const chaveValida = chaveIdempotenciaSchema.safeParse(chave);
    if (!chaveValida.success) {
      throw new BadRequestException('Informe o cabeçalho Idempotency-Key (16 a 200 caracteres) para emitir.');
    }
    const dados = emitirDtcSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Confira a revisão e reabra a prévia antes de emitir.');
    return this.dtc.emitir(exigirSessao(req), ipRequisicao(req), documentoId, chaveValida.data, dados.data);
  }

  /** Encaminha a DTC em rascunho a um coordenador (fatia 3; contracts/dtc-encaminhamento-e-devolucao.md §4). */
  @ExigirAcao('editar_rascunho')
  @Post(':id/encaminhar')
  @HttpCode(200)
  encaminhar(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<DocumentoDtc> {
    const documentoId = identificador(id);
    const dados = encaminharDocumentoSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Informe a revisão e o coordenador destinatário.');
    return this.dtc.encaminhar(exigirSessao(req), ipRequisicao(req), documentoId, dados.data);
  }

  /** Retira o encaminhamento ativo (autor ou quem encaminhou), com motivo. */
  @ExigirAcao('editar_rascunho')
  @Post(':id/recolher')
  @HttpCode(200)
  recolher(@Param('id') id: string, @Body() corpo: unknown, @Req() req: RequisicaoAutenticada): Promise<DocumentoDtc> {
    const documentoId = identificador(id);
    const dados = recolherDocumentoSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Informe a revisão e o motivo da retirada.');
    return this.dtc.recolher(exigirSessao(req), ipRequisicao(req), documentoId, dados.data);
  }

  /** Devolve ao autor a DTC encaminhada (só o destinatário), com motivo. */
  @ExigirAcao('receber_encaminhamento')
  @Post(':id/devolver-encaminhamento')
  @HttpCode(200)
  devolverEncaminhamento(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<DocumentoDtc> {
    const documentoId = identificador(id);
    const dados = recolherDocumentoSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Informe a revisão e o motivo da devolução.');
    return this.dtc.devolverEncaminhamento(exigirSessao(req), ipRequisicao(req), documentoId, dados.data);
  }

  @ExigirAcao('criar_rascunho')
  @Post(':id/copia')
  copiar(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<ResultadoCopiaEmitido> {
    const documentoId = identificador(id);
    if (!copiarEmitidoSchema.safeParse(corpo).success) {
      throw new BadRequestException('Confirme a criação do novo rascunho a partir da emissão.');
    }
    return this.dtc.copiar(exigirSessao(req), ipRequisicao(req), documentoId);
  }
}
