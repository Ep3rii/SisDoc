import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import {
  BadRequestException,
  CanActivate,
  type CustomDecorator,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Configuracao } from '@sisdoc/contratos';
import { CONFIGURACAO } from '../injecao';
import { AutenticacaoService, type SessaoAutenticada } from './autenticacao';
import { perfilPermiteAcao, type Acao } from './permissoes';
import { csrfValido, origemValida, tokenDoCookie } from './tokens';

const PUBLICA = 'sisdoc.publica';
const ACAO = 'sisdoc.acao';
export type AcaoRota = Acao | 'sessao' | 'trocar_senha' | 'sair';

export const Publica = (): CustomDecorator<string> => SetMetadata(PUBLICA, true);
export const ExigirAcao = (acao: AcaoRota): CustomDecorator<string> => SetMetadata(ACAO, acao);

export interface RequisicaoAutenticada extends IncomingMessage {
  sessao?: SessaoAutenticada;
}

/** Endereços de loopback: só o proxy local alcança a API, que escuta apenas em 127.0.0.1. */
function loopback(ip: string): boolean {
  return ip === '::1' || ip.startsWith('127.') || ip.startsWith('::ffff:127.');
}

/**
 * Identifica o cliente para limites de login e auditoria. Atrás do proxy toda conexão vem de loopback,
 * então o endereço real é o último item de X-Forwarded-For, acrescentado pelo próprio proxy; itens
 * anteriores podem ter sido forjados pelo cliente e são ignorados. Fora de loopback o cabeçalho é ignorado.
 */
export function ipRequisicao(req: IncomingMessage): string {
  const conexao = req.socket.remoteAddress;
  if (!conexao || !isIP(conexao)) throw new BadRequestException('Não foi possível identificar o endereço do cliente.');
  if (!loopback(conexao)) return conexao;
  const cabecalho = req.headers['x-forwarded-for'];
  const valor = Array.isArray(cabecalho) ? cabecalho.at(-1) : cabecalho;
  const encaminhado = valor?.split(',').at(-1)?.trim();
  if (encaminhado === undefined || encaminhado === '') return conexao;
  if (!isIP(encaminhado)) throw new BadRequestException('Não foi possível identificar o endereço do cliente.');
  return encaminhado;
}

export function exigirSessao(req: RequisicaoAutenticada): SessaoAutenticada {
  if (!req.sessao) throw new UnauthorizedException('Sessão inválida ou expirada.');
  return req.sessao;
}

@Injectable()
export class GuardaAcesso implements CanActivate {
  constructor(
    private readonly refletor: Reflector,
    private readonly autenticacao: AutenticacaoService,
    @Inject(CONFIGURACAO) private readonly configuracao: Configuracao,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const alvos = [contexto.getHandler(), contexto.getClass()];
    if (this.refletor.getAllAndOverride<boolean>(PUBLICA, alvos)) return true;
    const acao = this.refletor.getAllAndOverride<AcaoRota>(ACAO, alvos);
    if (!acao) throw new ForbiddenException('A rota não possui política de acesso configurada.');
    const req = contexto.switchToHttp().getRequest<RequisicaoAutenticada>();
    const token = tokenDoCookie(req);
    if (!token) throw new UnauthorizedException('Sessão inválida ou expirada.');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? '')) {
      const cabecalho = req.headers['x-csrf-token'];
      if (
        !origemValida(req, this.configuracao) ||
        !csrfValido(token, typeof cabecalho === 'string' ? cabecalho : undefined, this.configuracao.chaves.hmac)
      ) {
        throw new ForbiddenException('Origem ou token CSRF inválido.');
      }
    }
    const sessao = await this.autenticacao.obterSessao(token);
    const acaoSessao = acao === 'sessao' || acao === 'trocar_senha' || acao === 'sair';
    const negado =
      (sessao.usuario.trocaSenhaObrigatoria && !acaoSessao) ||
      (!acaoSessao && !perfilPermiteAcao(sessao.usuario.papel, acao));
    if (negado) {
      await this.autenticacao.registrarAcessoNegado(sessao.usuario.id, acao, ipRequisicao(req));
      throw new ForbiddenException(
        sessao.usuario.trocaSenhaObrigatoria
          ? 'Altere a senha inicial antes de continuar.'
          : 'Seu perfil não permite esta ação.',
      );
    }
    req.sessao = sessao;
    return true;
  }
}
