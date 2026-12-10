import { BadRequestException, Controller, Get, Param, Query, Req } from '@nestjs/common';
import {
  buscarServidoresQuerySchema,
  MENSAGEM_SEM_TERMO,
  paginaUuidQuerySchema,
  referenciaServidorQuerySchema,
  type DetalheServidor,
  type DocumentosServidor,
  type FichaServidor,
  type PaginaBuscaServidores,
  type ReferenciaServidor,
} from '@sisdoc/contratos';
import { identificadorUuid } from '../identificador-uuid';
import { ExigirAcao, exigirSessao, ipRequisicao, type RequisicaoAutenticada } from '../seguranca/guarda';
import { ServidoresService } from './servidores';

function pessoaId(valor: string): string {
  return identificadorUuid(valor, 'Identificador de pessoa inválido.');
}

/** Consulta do cadastro (somente leitura; a correção acontece na origem). */
@Controller('servidores')
export class ServidoresController {
  constructor(private readonly servidores: ServidoresService) {}

  @ExigirAcao('consultar_pessoa')
  @Get()
  buscar(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<PaginaBuscaServidores> {
    const dados = buscarServidoresQuerySchema.safeParse(consulta);
    if (!dados.success) {
      // Sem termo, a recusa diz só isso (FR-005); o corpo nunca traz `itens`.
      const semTermo = dados.error.issues.some(
        (problema) => problema.path[0] === 'q' && problema.message === MENSAGEM_SEM_TERMO,
      );
      throw new BadRequestException(
        semTermo
          ? MENSAGEM_SEM_TERMO
          : 'Confira a busca: nome com ao menos três caracteres, CPF válido ou matrícula exata; limite máximo 50.',
      );
    }
    return this.servidores.buscar(exigirSessao(req), ipRequisicao(req), dados.data);
  }

  @ExigirAcao('consultar_pessoa')
  @Get(':id/referencias')
  referencia(
    @Param('id') id: string,
    @Query() consulta: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<ReferenciaServidor> {
    const dados = referenciaServidorQuerySchema.safeParse(consulta);
    if (!dados.success)
      throw new BadRequestException('Informe vínculo, tipo de consulta e paginação válida (máximo 50).');
    return this.servidores.referencia(exigirSessao(req), ipRequisicao(req), pessoaId(id), dados.data);
  }

  @ExigirAcao('consultar_pessoa')
  @Get(':id/ficha')
  ficha(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<FichaServidor> {
    return this.servidores.ficha(exigirSessao(req), ipRequisicao(req), pessoaId(id));
  }

  @ExigirAcao('consultar_documentos')
  @Get(':id/documentos')
  documentos(
    @Param('id') id: string,
    @Query() consulta: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<DocumentosServidor> {
    const dados = paginaUuidQuerySchema.safeParse(consulta);
    if (!dados.success) throw new BadRequestException('Paginação inválida; o limite máximo é 50.');
    return this.servidores.documentos(
      exigirSessao(req),
      ipRequisicao(req),
      pessoaId(id),
      dados.data.limite,
      dados.data.cursor,
    );
  }

  @ExigirAcao('consultar_pessoa')
  @Get(':id')
  detalhar(@Param('id') id: string, @Req() req: RequisicaoAutenticada): Promise<DetalheServidor> {
    return this.servidores.detalhar(exigirSessao(req), ipRequisicao(req), pessoaId(id));
  }
}
