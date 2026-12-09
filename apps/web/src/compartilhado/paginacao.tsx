import { useEffect, useId, useMemo, useRef, useState } from 'react';

/**
 * Pilha de cursores das listas paginadas por cursor (spec 002 R12): `[undefined, c1, c2, …]`. Avançar empilha
 * o próximo cursor recebido da API; voltar desempilha e repete a página anterior com o cursor dela.
 */
export function usePaginacaoCursor(inicial: ReadonlyArray<string | undefined> = [undefined]) {
  const [pilha, setPilha] = useState<ReadonlyArray<string | undefined>>(inicial.length ? inicial : [undefined]);
  return useMemo(
    () => ({
      cursor: pilha[pilha.length - 1],
      indice: pilha.length - 1,
      /** Pilha atual, para guardar fora do componente (a da busca vai para o history.state, fatia 6). */
      pilha,
      avancar: (proximo: string) => setPilha((atual) => [...atual, proximo]),
      voltar: () => setPilha((atual) => (atual.length > 1 ? atual.slice(0, -1) : atual)),
      reiniciar: () => setPilha((atual) => (atual.length > 1 ? [undefined] : atual)),
    }),
    [pilha],
  );
}

/**
 * Botão de paginação acionado por último, por lista (`rotulo`). As telas trocam a paginação pelo estado de
 * carregamento (FR-030), e o botão acionado sai da tela; quando a nova página chega, o foco volta ao mesmo botão
 * (WCAG 2.4.3), em vez de cair no <body>.
 */
let acionado: { rotulo: string; botao: 'anterior' | 'proxima' } | null = null;

/**
 * Paginação única: "‹ Anterior · 51–100 [de N] · Próxima ›". O total só aparece onde a API o devolve. A tela
 * esconde a paginação durante erro ou carregamento (FR-030); ao voltar, o foco retorna ao botão acionado, e a faixa
 * "51–100" descreve os botões, para o leitor de tela anunciar a nova página junto com o foco.
 */
export function Paginacao({
  indice,
  tamanho,
  quantidade,
  total,
  temProxima,
  onAnterior,
  onProxima,
  rotulo,
  className,
  bloqueado = false,
}: {
  /** Página atual, a partir de 0. */
  indice: number;
  tamanho: number;
  /** Itens da página atual. */
  quantidade: number;
  total?: number;
  temProxima: boolean;
  onAnterior: () => void;
  onProxima: () => void;
  rotulo: string;
  className?: string;
  bloqueado?: boolean;
}) {
  const inicio = indice * tamanho + 1;
  const faixa = quantidade === 0 ? '0' : `${inicio}–${inicio + quantidade - 1}`;
  const idFaixa = useId();
  const anterior = useRef<HTMLButtonElement>(null);
  const proxima = useRef<HTMLButtonElement>(null);
  const faixaRef = useRef<HTMLSpanElement>(null);
  // Nova página carregada (montagem ou troca de índice): devolve o foco ao botão acionado, se ele se perdeu.
  useEffect(() => {
    if (acionado?.rotulo !== rotulo) return;
    // Foco ainda num controle (a paginação continua montada, ou o operador já foi adiante): nada a devolver.
    const ativo = document.activeElement;
    if (ativo && ativo !== document.body) return;
    const { botao } = acionado;
    acionado = null;
    const preferido = botao === 'anterior' ? anterior.current : proxima.current;
    const outro = botao === 'anterior' ? proxima.current : anterior.current;
    (preferido && !preferido.disabled ? preferido : outro && !outro.disabled ? outro : faixaRef.current)?.focus();
  }, [rotulo, indice]);
  const acionar = (botao: 'anterior' | 'proxima', acao: () => void) => () => {
    acionado = { rotulo, botao };
    acao();
  };
  return (
    <nav className={`paginacao${className ? ` ${className}` : ''}`} aria-label={rotulo}>
      <button
        type="button"
        ref={anterior}
        className="secundario"
        disabled={bloqueado || indice === 0}
        aria-describedby={idFaixa}
        onClick={acionar('anterior', onAnterior)}
      >
        <span aria-hidden="true">‹ </span>Anterior
      </button>
      <span aria-hidden="true"> · </span>
      <span className="faixa-paginacao" role="status" id={idFaixa} ref={faixaRef} tabIndex={-1}>
        {faixa}
        {total !== undefined ? ` de ${total}` : ''}
      </span>
      <span aria-hidden="true"> · </span>
      <button
        type="button"
        ref={proxima}
        className="secundario"
        disabled={bloqueado || !temProxima}
        aria-describedby={idFaixa}
        onClick={acionar('proxima', onProxima)}
      >
        Próxima<span aria-hidden="true"> ›</span>
      </button>
    </nav>
  );
}
