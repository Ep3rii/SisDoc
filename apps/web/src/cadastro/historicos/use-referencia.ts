import type { ReferenciaServidor, TipoReferencia } from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { api } from '../../infraestrutura/api';
import type { Props } from '../contexto';

export const TAMANHO = 50;

export type LeituraReferencia = { dados: ReferenciaServidor | null; falha: string | null };

/** Uma página das referências do vínculo, refeita quando muda o filtro, a página ou a versão (somente leitura). */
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
    api
      .referenciasServidor(pessoaId, { vinculoId, tipo, limite: String(limite), tipoRegistro, cursor })
      .then((resultado) => {
        if (ativa) setDados(resultado);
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
