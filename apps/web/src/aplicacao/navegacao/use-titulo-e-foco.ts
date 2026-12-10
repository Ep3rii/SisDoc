import type { RespostaSessao } from '@sisdoc/contratos';
import { useEffect, useRef } from 'react';
import type { Rota } from '../rotas';
import { tituloRota, tituloSisdoc } from '../titulos-rota';

function tituloDaAba(carregando: boolean, sessao: RespostaSessao | null, podeAbrir: boolean, rota: Rota): string {
  if (carregando) return tituloSisdoc('Carregando');
  if (!sessao) return tituloSisdoc('Entrar');
  if (sessao.usuario.trocaSenhaObrigatoria) return tituloSisdoc('Troca de senha');
  if (!podeAbrir) return tituloSisdoc('Sem acesso');
  return tituloRota(rota);
}

/** Título por tela, sem dado pessoal (contracts/rotas-web.md §1). */
export function useTituloDocumento(
  carregando: boolean,
  sessao: RespostaSessao | null,
  podeAbrir: boolean,
  rota: Rota,
): void {
  useEffect(() => {
    document.title = tituloDaAba(carregando, sessao, podeAbrir, rota);
  }, [carregando, sessao, podeAbrir, rota]);
}

/** O foco está livre (na página, no menu ou no botão do menu): a tela não pôs o foco num campo. */
function focoLivre(): boolean {
  const ativo = document.activeElement;
  return !ativo || ativo === document.body || Boolean(ativo.closest('aside, .menu-toggle'));
}

/** Foco no título da tela nova (glossário da auditoria, §6 "Foco"), salvo quando a própria tela já pôs o foco num campo. */
export function useFocoNoTitulo(
  trocaFoco: number,
  chave: string,
  geracao: number,
  sessao: RespostaSessao | null,
): void {
  const primeiraTela = useRef(true);
  useEffect(() => {
    if (!sessao || !chave) return;
    if (primeiraTela.current) {
      primeiraTela.current = false;
      return;
    }
    let quadros = 0;
    let pedido = 0;
    const tentar = (): void => {
      if (!focoLivre()) return;
      // O título da área (Dados, Administração) não é o da tela: o foco vai para o título da seção aberta.
      const titulo = document.querySelector<HTMLElement>('.conteudo h2:not(.sr-only):not(.titulo-area)');
      if (titulo) {
        if (!titulo.hasAttribute('tabindex')) titulo.setAttribute('tabindex', '-1');
        titulo.focus();
        return;
      }
      if (++quadros < 120) pedido = requestAnimationFrame(tentar);
    };
    pedido = requestAnimationFrame(tentar);
    return () => cancelAnimationFrame(pedido);
  }, [trocaFoco, chave, geracao, sessao]);
}
