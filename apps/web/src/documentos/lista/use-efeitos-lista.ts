import { useEffect } from 'react';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { api } from '../../infraestrutura/api';
import type { PropsListaDocumentos } from '../lista-documentos';
import type { EstadoLista } from './use-estado-lista';

/** Ao abrir a exclusão de uma linha, o foco vai ao motivo. */
export function useFocoExclusao({ exclusao, painelExclusao }: EstadoLista): void {
  useEffect(() => {
    if (exclusao) painelExclusao.current?.querySelector('textarea')?.focus();
  }, [exclusao, painelExclusao]);
}

/** Rascunho criado pela cópia de uma emissão: a DOF precisa do rascunho completo para abrir o editor. */
export function useRascunhoAberto(estado: EstadoLista, onErro: (erro: unknown) => void): void {
  const { aberto, setRascunho, setAberto } = estado;
  useEffect(() => {
    if (aberto?.tipo !== 'DOF') return;
    let corrente = true;
    api
      .obterRascunhoDof(aberto.id)
      .then((documento) => {
        if (corrente) setRascunho(documento);
      })
      .catch((erro: unknown) => {
        if (!corrente) return;
        setAberto(null);
        onErro(erro);
      });
    return () => {
      corrente = false;
    };
  }, [aberto, onErro, setRascunho, setAberto]);
}

/** Menu ⋯ da linha: fecha com clique fora dele e com Esc, que devolve o foco ao botão que o abriu. */
export function useMenuDocumento({ menu, setMenu }: EstadoLista): void {
  useEffect(() => {
    if (!menu) return;
    function fecharMenu(evento: MouseEvent): void {
      if (evento.target instanceof Element && !evento.target.closest('.menu-acoes-documento')) setMenu(null);
    }
    function tecla(evento: KeyboardEvent): void {
      if (evento.key !== 'Escape') return;
      setMenu(null);
      document.querySelector<HTMLButtonElement>(`button[aria-controls="acoes-${menu}"]`)?.focus();
    }
    document.addEventListener('click', fecharMenu);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('click', fecharMenu);
      document.removeEventListener('keydown', tecla);
    };
  }, [menu, setMenu]);
}

/**
 * Leitura da página aberta, só com a lista à vista (sem documento aberto nem fila): ao abrir, a cada 30 s com a aba
 * visível, a cada alteração avisada pela aplicação e quando a janela volta ao foco. Vale a resposta do último pedido.
 */
export function useCargaLista(estado: EstadoLista, props: PropsListaDocumentos): void {
  const { pagina, ordem, direcao, versao, selecionado, aberto, docId, setDados, setFalha } = estado;
  const { grupo, aba, tipo, fila, onErro } = props;
  useEffect(() => {
    if (selecionado || aberto || docId || fila) return;
    let corrente = true;
    let sequencia = 0;
    async function atualizar(): Promise<void> {
      const pedido = ++sequencia;
      try {
        const resultado = await api.listarDocumentos({ grupo, aba, tipo, pagina, ordem, direcao, limite: 50 });
        if (!corrente || pedido !== sequencia) return;
        setDados(resultado);
        setFalha(null);
      } catch (erro) {
        if (!corrente || pedido !== sequencia) return;
        setFalha(falhaDaLista(erro, onErro));
        setDados(null);
      }
    }
    setDados(null);
    setFalha(null);
    void atualizar();
    const intervalo = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void atualizar();
    }, 30000);
    window.addEventListener('sisdoc:alteracao', atualizar);
    window.addEventListener('focus', atualizar);
    return () => {
      corrente = false;
      window.clearInterval(intervalo);
      window.removeEventListener('sisdoc:alteracao', atualizar);
      window.removeEventListener('focus', atualizar);
    };
  }, [grupo, aba, tipo, pagina, ordem, direcao, versao, selecionado, aberto, docId, fila, onErro, setDados, setFalha]);
}

/** A seleção da fila vale para a aba e a página abertas: trocar de aba, de página ou de ordem a desfaz. */
export function useSelecaoPorPagina(estado: EstadoLista, props: PropsListaDocumentos): void {
  const { pagina, ordem, direcao, setSelecaoFila } = estado;
  const { grupo, aba, tipo } = props;
  useEffect(() => {
    setSelecaoFila(new Set());
  }, [grupo, aba, tipo, pagina, ordem, direcao, setSelecaoFila]);
}
