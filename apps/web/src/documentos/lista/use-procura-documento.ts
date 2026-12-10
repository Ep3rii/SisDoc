import type { SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect } from 'react';
import { DOCUMENTO_NAO_ACHADO } from '../../compartilhado/glossario';
import { api } from '../../infraestrutura/api';
import { abreNaRevisao, primeiraPaginaDaAba, type ItemDocumento } from '../../revisao/comum';
import type { PropsListaDocumentos } from '../lista-documentos';
import { abasDeProcura, rotaDaLista } from './abas-lista';
import type { EstadoLista } from './use-estado-lista';

/** Abre o item achado com as ações da lista (`abrirItem` da renderização em que a procura começou). */
export type AbrirItem = (item: ItemDocumento, comRota: boolean, naRevisao?: boolean) => Promise<void>;

/**
 * Procura o documento do endereço nas abas, na ordem de `abasDeProcura`, só a primeira página de cada uma; para no
 * primeiro achado. Sem achar, avisa (o já emitido nesta sessão diz o número) e leva o endereço à lista.
 */
async function procurarNasAbas(
  props: PropsListaDocumentos,
  docId: string,
  emitidoAqui: SituacaoEmissao | null,
  setAvisoAbrir: (aviso: string) => void,
  abrirItem: AbrirItem,
  estaCorrente: () => boolean,
): Promise<void> {
  const { grupo, aba, tipo, dica, documento, onRota } = props;
  for (const abaProcura of abasDeProcura(dica)) {
    const lista = await api.listarDocumentos(primeiraPaginaDaAba(grupo, abaProcura, dica?.tipo));
    if (!estaCorrente()) return;
    const item = lista.itens.find((linha) => linha.id === docId);
    if (item) {
      await abrirItem(item, false, Boolean(documento?.revisao));
      return;
    }
  }
  if (!estaCorrente()) return;
  setAvisoAbrir(
    emitidoAqui
      ? `Este documento já foi emitido (${emitidoAqui.numero}) e saiu das listas de trabalho; consulte Documentos emitidos.`
      : DOCUMENTO_NAO_ACHADO,
  );
  onRota(rotaDaLista(grupo, dica?.aba ?? aba, dica?.tipo ?? tipo), 'replace');
}

/**
 * Documento do endereço sem o item na memória (F5, Voltar, Avançar ou linha da ficha): a lista do grupo é consultada
 * para achar o item e as ações que ela dá (matriz + regra de linha). Primeiro a aba da dica; sem dica, as quatro abas.
 */
export function useProcuraDocumento(estado: EstadoLista, props: PropsListaDocumentos, abrirItem: AbrirItem): void {
  const { docId, selecionado, aberto, procurando, emissaoAnterior, tentativaProcura, ativa } = estado;
  const { setProcura, setFalhaProcura, setAvisoAbrir } = estado;
  useEffect(() => {
    if (!docId || selecionado?.id === docId || aberto?.id === docId || procurando.current === docId) return;
    procurando.current = docId;
    setProcura(true);
    setFalhaProcura(null);
    const procurado = docId;
    // Voltar depois de "Emitir e abrir a próxima": o documento anterior já foi emitido nesta sessão e saiu das listas.
    const emitidoAqui = emissaoAnterior?.documentoId === docId ? emissaoAnterior : null;
    let corrente = true;
    procurarNasAbas(props, docId, emitidoAqui, setAvisoAbrir, abrirItem, () => corrente)
      .catch((erro: unknown) => {
        if (!corrente) return;
        props.onErro(erro);
        setFalhaProcura(procurado);
      })
      .finally(() => {
        if (procurando.current === docId) procurando.current = null;
        if (ativa.current) setProcura(false);
      });
    return () => {
      corrente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a procura roda uma vez por documento do endereço (ou por nova tentativa)
  }, [docId, tentativaProcura]);
}

/** Endereço sem documento (Voltar ou Avançar para a lista): fecha o que estava aberto, já confirmado pela aplicação. */
export function useFechamentoPeloEndereco(estado: EstadoLista, onPendente: (valor: boolean) => void): void {
  const { docId, abrirId, selecionado, aberto, rascunho, setSelecionado, setRascunho, setAberto, setVersao } = estado;
  useEffect(() => {
    if (docId) return;
    // Abertura ainda pendente (F5 ou linha) não pode reabrir o documento por cima da lista quando a resposta chegar.
    abrirId.current = null;
    if (!selecionado && !aberto && !rascunho) return;
    setSelecionado(null);
    setRascunho(null);
    setAberto(null);
    onPendente(false);
    setVersao((v) => v + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só a troca de endereço fecha o documento
  }, [docId]);
}

/** Endereço do documento que abre na revisão (linha da ficha, cartão do Início, F5): passa a ser o da revisão, sem remontar. */
export function useRotaDaRevisao(estado: EstadoLista, props: PropsListaDocumentos): void {
  const { selecionado, docId } = estado;
  const docRevisao = props.documento?.revisao;
  useEffect(() => {
    if (!selecionado || docId !== selecionado.id || docRevisao || !abreNaRevisao(selecionado)) return;
    // O efeito pode rodar depois de um clique que já levou o endereço a outra tela (menu durante a abertura do F5): só
    // troca para a revisão se o endereço atual ainda é o deste documento, senão o replaceState desfaria a navegação.
    if (!window.location.hash.includes(`/${selecionado.id}`)) return;
    props.onRota({ tela: 'revisao', grupo: props.grupo, id: selecionado.id }, 'replace');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando o item ou o endereço mudam
  }, [selecionado, docId, docRevisao]);
}
