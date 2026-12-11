// Imagem anterior de um registro alterado por uma carga: gravada cifrada na carga e lida pelo rollback.
import type { ContextoCifra } from '../../seguranca/protecao-dados';
import type { Linha } from './linhas-nucleo';

/** Imagem anterior serializável: bytea em base64 marcado. */
export function serializar(linha: Linha): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(linha).map(([chave, valor]) => [
        chave,
        Buffer.isBuffer(valor) ? { $b: valor.toString('base64') } : valor,
      ]),
    ),
  );
}

export function desserializar(texto: string): Linha {
  return Object.fromEntries(
    Object.entries(JSON.parse(texto) as Linha).map(([chave, valor]) => [
      chave,
      valor && typeof valor === 'object' && '$b' in valor
        ? Buffer.from(String((valor as { $b: string }).$b), 'base64')
        : valor,
    ]),
  );
}

/** A gravação cifra e o rollback decifra com o mesmo contexto. */
export function contextoImagemAnterior(cargaId: string): ContextoCifra {
  return { schema: 'importacao', tabela: 'carga_alteracao', registroId: cargaId, campo: 'anterior_cifrado' };
}
