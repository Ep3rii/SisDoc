import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

/** Identificador recebido na rota: devolve o UUID ou recusa com 400 e a mensagem da rota. */
export function identificadorUuid(valor: string, mensagem: string): string {
  const resultado = z.uuid().safeParse(valor);
  if (!resultado.success) throw new BadRequestException(mensagem);
  return resultado.data;
}
