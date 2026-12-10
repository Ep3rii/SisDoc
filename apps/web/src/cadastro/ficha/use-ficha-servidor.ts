import type { FichaServidor } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { api } from '../../infraestrutura/api';
import type { Props } from '../contexto';

export type FichaServidorCarregada = {
  detalhe: FichaServidor | null;
  vinculo: string;
  setVinculo: Dispatch<SetStateAction<string>>;
  falha: string | null;
  lidoEm: Date | null;
  recarregar: () => void;
};

/** Leitura da ficha da pessoa, com a escolha inicial do vínculo (o pedido no endereço ou o único que existe). */
export function useFichaServidor(
  pessoaId: string,
  vinculoInicial: string | null,
  onErro: Props['onErro'],
): FichaServidorCarregada {
  const [detalhe, setDetalhe] = useState<FichaServidor | null>(null);
  const [vinculo, setVinculo] = useState('');
  /** Só o vínculo de quando a ficha abriu: as trocas seguintes não recarregam a ficha. */
  const vinculoAoAbrir = useRef(vinculoInicial);
  const [falha, setFalha] = useState<string | null>(null);
  const [lidoEm, setLidoEm] = useState<Date | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let corrente = true;
    setDetalhe(null);
    setFalha(null);
    api
      .fichaServidor(pessoaId)
      .then((ficha) => {
        if (!corrente) return;
        const vinculos = ficha.matriculas.flatMap((m) => m.vinculos);
        // Só o vínculo pedido (etiqueta, endereço) ou o único: com mais de um, a ficha pede a escolha (auditoria, objetivo (a)).
        const selecionado =
          vinculos.find((item) => item.id === vinculoAoAbrir.current) ??
          (vinculos.length === 1 ? vinculos[0] : undefined);
        setVinculo(selecionado?.id ?? '');
        setDetalhe(ficha);
        setLidoEm(new Date());
      })
      .catch((erro: unknown) => {
        if (corrente) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      corrente = false;
    };
  }, [pessoaId, versao, onErro]);
  return { detalhe, vinculo, setVinculo, falha, lidoEm, recarregar: () => setVersao((v) => v + 1) };
}
