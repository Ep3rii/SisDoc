import type { RespostaSessao } from '@sisdoc/contratos';
import { useEffect, useRef, type RefObject } from 'react';
import { comIndice, indiceDoHistorico, lerEndereco, uuidDoHistorico } from '../historico';
import type { AplicarRota, DadosProximaTela } from '../tipos-aplicacao';

type EnderecoExterno = {
  sessao: RespostaSessao | null;
  confirmarSaida: () => boolean;
  aplicar: AplicarRota;
  hashAplicado: RefObject<string>;
  indiceAplicado: RefObject<number>;
  proxima: DadosProximaTela;
};

/**
 * Recusada no Voltar/Avançar: desfaz o movimento (a entrada de destino fica intacta, com o history.state dela); o
 * popstate dessa volta chega com o hash aplicado e é ignorado. Hash digitado (entrada nova, sem posição): a própria
 * entrada nova volta ao endereço aplicado.
 */
function desfazerMovimentoRecusado(
  indiceAplicado: RefObject<number>,
  hashAplicado: RefObject<string>,
  desfazendo: RefObject<boolean>,
): void {
  const indice = indiceDoHistorico();
  if (indice !== undefined && indice !== indiceAplicado.current) {
    desfazendo.current = true;
    window.history.go(indiceAplicado.current - indice);
    return;
  }
  if (indice === undefined) indiceAplicado.current += 1;
  window.history.replaceState(comIndice(window.history.state, indiceAplicado.current), '', hashAplicado.current);
}

function mudarEndereco(endereco: EnderecoExterno, desfazendo: RefObject<boolean>): void {
  const { sessao, hashAplicado, indiceAplicado, proxima } = endereco;
  if (window.location.hash === hashAplicado.current) {
    desfazendo.current = false;
    return;
  }
  // Volta pedida por `history.go` depois de uma saída recusada: o hashchange do movimento original ainda chega.
  if (desfazendo.current) return;
  if (!sessao || sessao.usuario.trocaSenhaObrigatoria) {
    hashAplicado.current = window.location.hash;
    return;
  }
  if (!endereco.confirmarSaida()) {
    desfazerMovimentoRecusado(indiceAplicado, hashAplicado, desfazendo);
    return;
  }
  proxima.limparDadosDaProximaTela();
  proxima.setPessoaNovaDof(uuidDoHistorico('pessoaNova'));
  endereco.aplicar(lerEndereco(), 'externa');
}

/** Voltar, Avançar e hash digitado: a tela segue o endereço, com confirmação se houver alteração não salva. */
export function useEnderecoExterno(endereco: EnderecoExterno): void {
  const aoMudarEndereco = useRef<() => void>(() => {});
  const desfazendo = useRef(false);
  // A cada render: o tratamento usa a sessão e as funções mais recentes.
  aoMudarEndereco.current = () => mudarEndereco(endereco, desfazendo);
  useEffect(() => {
    const mudar = (): void => aoMudarEndereco.current();
    window.addEventListener('hashchange', mudar);
    window.addEventListener('popstate', mudar);
    return () => {
      window.removeEventListener('hashchange', mudar);
      window.removeEventListener('popstate', mudar);
    };
  }, []);
}
