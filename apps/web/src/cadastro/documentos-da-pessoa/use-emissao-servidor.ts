import type { DocumentosServidor, SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { api } from '../../infraestrutura/api';
import type { Props } from '../contexto';
import type { AbrirDocumentoServidor } from '../documentos-servidor';

export type ItemDocumentoPessoa = DocumentosServidor['itens'][number];

export type EmissaoAberta = {
  item: ItemDocumentoPessoa;
  numero: string;
  situacao: SituacaoEmissao | null;
  falha: string | null;
};

type EntradaEmissao = {
  secao: RefObject<HTMLElement | null>;
  onErro: Props['onErro'];
  onAbrirDocumento?: AbrirDocumentoServidor | undefined;
  onLimpar?: (() => void) | undefined;
};

export type EmissaoServidor = {
  emissao: EmissaoAberta | null;
  tituloEmissao: RefObject<HTMLHeadingElement | null>;
  abrivel: (item: ItemDocumentoPessoa) => boolean;
  abrir: (item: ItemDocumentoPessoa) => void;
  fecharEmissao: () => void;
};

/** Emissão aberta na própria lista, com o foco no painel e a volta do foco ao botão da linha. */
export function useEmissaoServidor({ secao, onErro, onAbrirDocumento, onLimpar }: EntradaEmissao): EmissaoServidor {
  const [emissao, setEmissao] = useState<EmissaoAberta | null>(null);
  const tituloEmissao = useRef<HTMLHeadingElement>(null);
  const numeroAberto = emissao?.numero;
  // Foco no painel da emissão que abriu (glossário da auditoria, §6 "Foco").
  useEffect(() => {
    if (numeroAberto) tituloEmissao.current?.focus();
  }, [numeroAberto]);
  const abrivel = (item: ItemDocumentoPessoa): boolean =>
    item.abrivel &&
    (Boolean(item.emissaoId) ||
      (Boolean(onAbrirDocumento) && item.situacao !== 'emitido' && item.situacao !== 'cancelado'));
  /** Fecha o painel e devolve o foco ao botão da linha que o abriu. */
  function fecharEmissao(): void {
    const origem = emissao?.item.id;
    setEmissao(null);
    if (origem)
      window.setTimeout(() => {
        secao.current?.querySelector<HTMLButtonElement>(`button[data-documento="${origem}"]`)?.focus();
      }, 0);
  }
  function abrirEmissao(item: ItemDocumentoPessoa, emissaoId: string, numero: string): void {
    onLimpar?.();
    setEmissao({ item, numero, situacao: null, falha: null });
    api
      .situacaoEmissao(emissaoId)
      .then((situacao) => {
        setEmissao((atual) => (atual?.numero === numero ? { ...atual, situacao } : atual));
      })
      .catch((erro: unknown) => {
        const falha = falhaDaLista(erro, onErro);
        setEmissao((atual) => (atual?.numero === numero ? { ...atual, falha } : atual));
      });
  }
  function abrir(item: ItemDocumentoPessoa): void {
    if (!abrivel(item)) return;
    if (item.emissaoId && item.numero) {
      abrirEmissao(item, item.emissaoId, item.numero);
      return;
    }
    if (item.situacao !== 'rascunho' && item.situacao !== 'encaminhado' && item.situacao !== 'conferido') return;
    onAbrirDocumento?.(item.tipo, item.id, item.situacao);
  }
  return { emissao, tituloEmissao, abrivel, abrir, fecharEmissao };
}
