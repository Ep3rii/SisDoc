import type { SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect } from 'react';
import { api } from '../infraestrutura/api';

/** O PDF ainda pode ficar pronto: não está disponível e não falhou de vez (cinco tentativas). */
export function pdfAguardando(situacao: SituacaoEmissao): boolean {
  return !situacao.pdf.disponivel && !(situacao.pdf.status === 'falhou' && situacao.pdf.tentativas >= 5);
}

/**
 * Acompanha a geração do PDF de uma emissão: relê a situação a cada 2 s enquanto o PDF pode ficar pronto. A resposta
 * atrasada (situação trocada ou tela fechada) é descartada. Devolve se ainda está aguardando.
 */
export function useAcompanhamentoPdf(
  situacao: SituacaoEmissao,
  setSituacao: (situacao: SituacaoEmissao) => void,
  onErro: (erro: unknown) => void,
): boolean {
  const aguardando = pdfAguardando(situacao);
  useEffect(() => {
    if (!aguardando) return undefined;
    let corrente = true;
    const temporizador = setTimeout(() => {
      api
        .situacaoEmissao(situacao.emissaoId)
        .then((atual) => {
          if (corrente && atual.emissaoId === situacao.emissaoId) setSituacao(atual);
        })
        .catch((erro: unknown) => {
          if (corrente) onErro(erro);
        });
    }, 2000);
    return () => {
      corrente = false;
      clearTimeout(temporizador);
    };
  }, [aguardando, situacao, setSituacao, onErro]);
  return aguardando;
}
