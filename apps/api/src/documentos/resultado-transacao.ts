import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

/** Resultado de domínio retornado antes do commit para preservar auditoria de falhas esperadas. */
export type Falha = { tipo: 'invalido' | 'conflito' | 'nao_encontrado' | 'proibido'; mensagem: string };

export type Tentativa<T> = { valor: T } | { falha: Falha };

/**
 * Falha esperada que precisa desfazer a transação (por exemplo, recusa depois de gravar a conferência na
 * emissão direta): lançada dentro da transação para o rollback e convertida em HTTP por `concluir` fora dela.
 */
export class FalhaComDesfazimento extends Error {
  constructor(readonly falha: Falha) {
    super(falha.mensagem);
  }
}

/** Converte falha esperada em HTTP somente depois da transação, evitando rollback da auditoria. */
export function concluir<T>(tentativa: Tentativa<T>): T {
  if ('valor' in tentativa) return tentativa.valor;
  if (tentativa.falha.tipo === 'conflito') throw new ConflictException(tentativa.falha.mensagem);
  if (tentativa.falha.tipo === 'nao_encontrado') throw new NotFoundException(tentativa.falha.mensagem);
  if (tentativa.falha.tipo === 'proibido') throw new ForbiddenException(tentativa.falha.mensagem);
  throw new BadRequestException(tentativa.falha.mensagem);
}
