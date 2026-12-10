import type { DocumentosServidor } from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { usePaginacaoCursor } from '../../compartilhado/paginacao';
import { api } from '../../infraestrutura/api';
import type { Props } from '../contexto';

/** Um documento da lista "Documentos deste servidor". */
export type ItemDocumentoServidor = DocumentosServidor['itens'][number];

export type DocumentosServidorCarregados = {
  pagina: DocumentosServidor | null;
  paginacao: ReturnType<typeof usePaginacaoCursor>;
  falha: string | null;
  recarregar: () => void;
};

/** Página de "Documentos deste servidor", relida com o cursor ou com "Tentar de novo". */
export function useDocumentosServidor(pessoaId: string, onErro: Props['onErro']): DocumentosServidorCarregados {
  const [pagina, setPagina] = useState<DocumentosServidor | null>(null);
  const paginacao = usePaginacaoCursor();
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);
  const { cursor } = paginacao;
  useEffect(() => {
    let ativa = true;
    setPagina(null);
    setFalha(null);
    api
      .documentosServidor(pessoaId, cursor)
      .then((dados) => {
        if (ativa) setPagina(dados);
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [pessoaId, cursor, versao, onErro]);
  return { pagina, paginacao, falha, recarregar: () => setVersao((v) => v + 1) };
}
