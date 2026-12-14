import { HttpException } from '@nestjs/common';

/**
 * Erro HTTP com campos extras no problem+json (ex.: a carga ativa no 409 da importação, o motivo do 403).
 * Os campos vão como estão: quem lança garante que não há dado pessoal neles.
 */
export class ProblemaComDados extends HttpException {
  constructor(
    status: number,
    mensagem: string,
    readonly dados: Readonly<Record<string, unknown>>,
  ) {
    super(mensagem, status);
  }
}
