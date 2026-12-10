import type { ConsultaListaDocumentos, ListaDocumentos, RascunhoDof, SituacaoEmissao } from '@sisdoc/contratos';
import { useRef, useState, type RefObject } from 'react';
import { useFiltroLista } from '../../compartilhado/filtros-lista';
import { usePendencias } from '../../compartilhado/pendencias';
import { useTelaAtiva } from '../../compartilhado/tela-ativa';
import type { ItemDocumento } from '../../revisao/comum';
import type { DocumentoInicial, PropsListaDocumentos } from '../lista-documentos';
import { colunaDaFila, textoFiltroItem } from './abas-lista';

/** Página da lista: os dados, a falha da leitura, a página, a ordem e a versão (recarga). */
function usePaginaLista(onPendente: (valor: boolean) => void) {
  const [dados, setDados] = useState<ListaDocumentos | null>(null);
  /** Exclusão e emissão em lote convivem na lista: cada uma limpa só a própria pendência. */
  const pendencias = usePendencias(onPendente);
  const [falha, setFalha] = useState<string | null>(null);
  const [pagina, setPagina] = useState(1);
  const [ordem, setOrdem] = useState<ConsultaListaDocumentos['ordem']>('atualizadoEm');
  const [direcao, setDirecao] = useState<'asc' | 'desc'>('desc');
  const [versao, setVersao] = useState(0);
  return {
    dados,
    setDados,
    pendencias,
    falha,
    setFalha,
    pagina,
    setPagina,
    ordem,
    setOrdem,
    direcao,
    setDirecao,
    versao,
    setVersao,
  };
}

/** Documento aberto sobre a lista, a seleção da fila, o menu da linha, a exclusão e os avisos. */
function useDocumentoLista(inicial: DocumentoInicial | null) {
  const [selecionado, setSelecionado] = useState<ItemDocumento | null>(null);
  /** Emissão feita por "Emitir e abrir a próxima" (fatia 11): fica à vista na revisão do documento seguinte. */
  const [emissaoAnterior, setEmissaoAnterior] = useState<SituacaoEmissao | null>(null);
  /** Seleção para a fila de emissão (fatia 11), só na memória da tela: UUIDs dos itens de Conferidas. */
  const [selecaoFila, setSelecaoFila] = useState<ReadonlySet<string>>(() => new Set());
  const [rascunho, setRascunho] = useState<RascunhoDof | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  /** Item aberto pela linha (não pelo endereço): o foco vai para o título do documento, como na cópia. */
  const [focarItem, setFocarItem] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [exclusao, setExclusao] = useState<ItemDocumento | null>(null);
  const [mensagem, setMensagem] = useState('');
  /** Documento pedido pela ficha e não achado: aviso neutro, nunca na cor de sucesso. */
  const [avisoAbrir, setAvisoAbrir] = useState('');
  const [aberto, setAberto] = useState<DocumentoInicial | null>(inicial);
  return {
    selecionado,
    setSelecionado,
    emissaoAnterior,
    setEmissaoAnterior,
    selecaoFila,
    setSelecaoFila,
    rascunho,
    setRascunho,
    abrindo,
    setAbrindo,
    focarItem,
    setFocarItem,
    menu,
    setMenu,
    exclusao,
    setExclusao,
    mensagem,
    setMensagem,
    avisoAbrir,
    setAvisoAbrir,
    aberto,
    setAberto,
  };
}

/** Documento do endereço em procura nas listas (F5, Voltar, Avançar ou linha da ficha). */
function useProcuraLista() {
  const procurando = useRef<string | null>(null);
  const [procura, setProcura] = useState(false);
  /** Documento do endereço cuja procura falhou (rede): a tela diz isso em vez de mostrar outro documento sob o endereço. */
  const [falhaProcura, setFalhaProcura] = useState<string | null>(null);
  const [tentativaProcura, setTentativaProcura] = useState(0);
  return { procurando, procura, setProcura, falhaProcura, setFalhaProcura, tentativaProcura, setTentativaProcura };
}

export type EstadoLista = ReturnType<typeof usePaginaLista> &
  ReturnType<typeof useDocumentoLista> &
  ReturnType<typeof useProcuraLista> & {
    docId: string | undefined;
    ativa: RefObject<boolean>;
    painelExclusao: RefObject<HTMLElement | null>;
    /** Documento em abertura pela linha: a resposta de outro (ou depois de sair do endereço) é descartada. */
    abrirId: RefObject<string | null>;
    filaAba: ReturnType<typeof colunaDaFila>;
    filtro: ReturnType<typeof useFiltroLista<ItemDocumento>>;
  };

/** Estado da lista de documentos, vivo enquanto a tela estiver montada (também com um documento aberto sobre ela). */
export function useEstadoLista(props: PropsListaDocumentos): EstadoLista {
  const { aba, documento, documentoInicial } = props;
  const docId = documento?.id;
  const pagina = usePaginaLista(props.onPendente);
  const aberto = useDocumentoLista(documentoInicial && documentoInicial.id === docId ? documentoInicial : null);
  const ativa = useTelaAtiva();
  const painelExclusao = useRef<HTMLElement | null>(null);
  const abrirId = useRef<string | null>(null);
  const filaAba = colunaDaFila(aba);
  /** Filtro nas filas (fatia 5): só os itens carregados; a contagem das abas não muda. */
  const filtro = useFiltroLista(pagina.dados?.itens ?? [], (item) => textoFiltroItem(item, filaAba));
  const procura = useProcuraLista();
  return { ...pagina, ...aberto, ...procura, docId, ativa, painelExclusao, abrirId, filaAba, filtro };
}
