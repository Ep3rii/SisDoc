import type { ServerResponse } from 'node:http';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  atualizarUsuarioSchema,
  criarUsuarioSchema,
  exportacaoAuditoriaQuerySchema,
  paginaAuditoriaQuerySchema,
  paginaUsuariosQuerySchema,
  redefinirSenhaSchema,
  type PaginaAuditoria,
  type PaginaUsuarios,
  type UsuarioAdministrativo,
} from '@sisdoc/contratos';
import type { z } from 'zod';
import { identificadorUuid } from '../identificador-uuid';
import { ExigirAcao, exigirSessao, ipRequisicao, type RequisicaoAutenticada } from './guarda';
import { UsuariosService } from './usuarios';

function idUsuario(valor: string): string {
  return identificadorUuid(valor, 'Identificador de usuário inválido.');
}

/** Mensagem das regras dos filtros (período, janela, datas), nunca o valor recebido; senão, a mensagem padrão. */
function mensagemFiltros(erro: z.ZodError, padrao: string): string {
  return erro.issues.find((problema) => problema.code === 'custom')?.message ?? padrao;
}

@Controller('admin')
export class UsuariosController {
  constructor(private readonly usuarios: UsuariosService) {}

  @ExigirAcao('gerenciar_usuarios')
  @Get('usuarios')
  listar(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<PaginaUsuarios> {
    const dados = paginaUsuariosQuerySchema.safeParse(consulta);
    if (!dados.success) throw new BadRequestException('Paginação inválida; o limite máximo é 50.');
    return this.usuarios.listar(exigirSessao(req), ipRequisicao(req), dados.data.limite, dados.data.cursor);
  }

  @ExigirAcao('gerenciar_usuarios')
  @Post('usuarios')
  criar(@Body() corpo: unknown, @Req() req: RequisicaoAutenticada): Promise<UsuarioAdministrativo> {
    const dados = criarUsuarioSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Confira matrícula, nome, perfil, e-mail e senha do usuário.');
    return this.usuarios.criar(exigirSessao(req), ipRequisicao(req), dados.data);
  }

  @ExigirAcao('gerenciar_usuarios')
  @Patch('usuarios/:id')
  atualizar(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<UsuarioAdministrativo> {
    const dados = atualizarUsuarioSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Informe campos válidos para atualizar o usuário.');
    return this.usuarios.atualizar(exigirSessao(req), ipRequisicao(req), idUsuario(id), dados.data);
  }

  @ExigirAcao('gerenciar_usuarios')
  @Post('usuarios/:id/redefinir-senha')
  @HttpCode(200)
  async redefinir(
    @Param('id') id: string,
    @Body() corpo: unknown,
    @Req() req: RequisicaoAutenticada,
  ): Promise<{ redefinida: true }> {
    const dados = redefinirSenhaSchema.safeParse(corpo);
    if (!dados.success) throw new BadRequestException('Informe uma nova senha válida.');
    await this.usuarios.redefinirSenha(exigirSessao(req), ipRequisicao(req), idUsuario(id), dados.data.senha);
    return { redefinida: true };
  }

  @ExigirAcao('consultar_auditoria')
  @Get('auditoria')
  auditoria(@Query() consulta: unknown, @Req() req: RequisicaoAutenticada): Promise<PaginaAuditoria> {
    const dados = paginaAuditoriaQuerySchema.safeParse(consulta);
    if (!dados.success)
      throw new BadRequestException(mensagemFiltros(dados.error, 'Paginação inválida; o limite máximo é 50.'));
    return this.usuarios.listarAuditoria(exigirSessao(req), ipRequisicao(req), dados.data);
  }

  /** Exportação em CSV com os mesmos filtros (fatia 9; contracts/auditoria.md §2). */
  @ExigirAcao('consultar_auditoria')
  @Get('auditoria/exportacao')
  async exportarAuditoria(
    @Query() consulta: unknown,
    @Req() req: RequisicaoAutenticada,
    @Res() resposta: ServerResponse,
  ): Promise<void> {
    const dados = exportacaoAuditoriaQuerySchema.safeParse(consulta);
    if (!dados.success)
      throw new BadRequestException(mensagemFiltros(dados.error, 'Confira os filtros da exportação.'));
    const arquivo = await this.usuarios.exportarAuditoria(exigirSessao(req), ipRequisicao(req), dados.data);
    resposta.setHeader('Content-Type', 'text/csv; charset=utf-8');
    resposta.setHeader('Content-Disposition', `attachment; filename="${arquivo.nome}"`);
    resposta.setHeader('Content-Length', String(arquivo.conteudo.length));
    resposta.end(arquivo.conteudo);
  }
}
