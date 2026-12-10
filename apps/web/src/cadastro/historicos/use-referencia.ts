import { referenciaServidorSchema, type ReferenciaServidor, type TipoReferencia } from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { requisitar, validar } from '../../infraestrutura/api';
import type { Props } from '../contexto';

export const TAMANHO = 50;

export type LeituraReferencia = { dados: ReferenciaServidor | null; falha: string | null };

/**
 * Leitura auditada de `GET /servidores/:id/referencias` (somente leitura; sem mudança de API). `tipoRegistro` é o
 * filtro por tipo que a API já aceita: o código gravado vai como está (FR-008: o dado não muda).
 */
export function useReferencia(
  pessoaId: string,
  vinculoId: string,
  tipo: TipoReferencia,
  tipoRegistro: string | null,
  cursor: string | undefined,
  versao: number,
  onErro: Props['onErro'],
  limite = TAMANHO,
): LeituraReferencia {
  const [dados, setDados] = useState<ReferenciaServidor | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  useEffect(() => {
    let ativa = true;
    setDados(null);
    setFalha(null);
    const query = new URLSearchParams({ vinculoId, tipo, limite: String(limite) });
    if (tipoRegistro) query.set('tipoRegistro', tipoRegistro);
    if (cursor) query.set('cursor', cursor);
    requisitar(`servidores/${pessoaId}/referencias?${query}`)
      .then((resultado) => {
        if (ativa) setDados(validar(referenciaServidorSchema, resultado));
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [pessoaId, vinculoId, tipo, tipoRegistro, cursor, versao, onErro, limite]);
  return { dados, falha };
}
