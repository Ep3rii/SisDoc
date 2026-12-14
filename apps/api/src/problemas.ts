import type { ServerResponse } from 'node:http';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { RegistroEventos } from './infraestrutura/registro-eventos';
import { ProblemaComDados } from './problema-com-dados';

export { ProblemaComDados } from './problema-com-dados';

const titulos: Record<number, string> = {
  400: 'Requisição inválida',
  401: 'Não autorizado',
  403: 'Acesso negado',
  404: 'Não encontrado',
  409: 'Conflito',
  429: 'Limite de requisições',
  500: 'Erro interno',
  503: 'Serviço indisponível',
};

/**
 * Diagnóstico sem dado pessoal: só o nome da classe e o código (SQLSTATE do PostgreSQL ou errno do sistema)
 * de cada erro da cadeia (`cause` e `AggregateError`). Mensagens e detalhes nunca entram no log, porque
 * podem conter valores de linhas do banco.
 */
export function diagnosticoErro(erro: unknown, profundidade = 0): string[] {
  if (!(erro instanceof Error) || profundidade > 4) return [];
  const codigo = (erro as { code?: unknown }).code;
  const codigoSeguro = typeof codigo === 'string' && /^([0-9A-Z]{5}|E[A-Z_]{2,30})$/.test(codigo) ? ` ${codigo}` : '';
  // Única mensagem conhecida e sem dados: o pool do pg esgota o tempo de espera por conexão.
  const espera = erro.message.startsWith('timeout exceeded when trying to connect')
    ? ' (espera por conexão do pool)'
    : '';
  const internos = erro instanceof AggregateError ? erro.errors : [];
  return [
    `${erro.constructor.name}${codigoSeguro}${espera}`,
    ...[erro.cause, ...internos].flatMap((interno) => diagnosticoErro(interno, profundidade + 1)),
  ];
}

@Catch()
export class FiltroProblemas implements ExceptionFilter {
  private readonly registro: RegistroEventos;

  constructor(registro: RegistroEventos) {
    this.registro = registro.paraContexto('HTTP');
  }

  /** Converte falhas em problem+json e impede vazamento de erros internos ou respostas parciais. */
  catch(erro: unknown, contexto: ArgumentsHost): void {
    const resposta = contexto.switchToHttp().getResponse<ServerResponse>();
    const status = erro instanceof HttpException ? erro.getStatus() : 500;
    if (status >= 500) {
      this.registro.erro('falha_interna', { status, diagnostico: diagnosticoErro(erro) });
    }
    if (resposta.headersSent) {
      resposta.destroy();
      return;
    }
    const detalhe =
      erro instanceof HttpException ? erro.message : 'Não foi possível concluir a operação. Contate o administrador.';
    resposta.statusCode = status;
    resposta.setHeader('Content-Type', 'application/problem+json; charset=utf-8');
    const extras = erro instanceof ProblemaComDados ? erro.dados : {};
    resposta.end(
      JSON.stringify({
        ...extras,
        type: 'about:blank',
        title: titulos[status] ?? 'Falha na requisição',
        status,
        detail: detalhe,
      }),
    );
  }
}
