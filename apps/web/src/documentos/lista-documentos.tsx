import {
  perfilPermiteAcao,
  ROTULOS_DTC,
  type AbaDocumentos,
  type ConsultaListaDocumentos,
  type ListaDocumentos,
  type RascunhoDof,
  type SituacaoEmissao,
  type TipoDtc,
} from '@sisdoc/contratos';
import { Fragment, useEffect, useRef, useState } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { AssistenteDof } from '../dof/assistente-dof';
import type { Papel } from '../dtc/contexto';
import { DtcAberta } from '../dtc/dtc-aberta';
import { api } from '../infraestrutura/api';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { abreNaRevisao } from '../revisao/comum';
import { FilaEmissao } from '../revisao/fila-emissao';
import { Revisao } from '../revisao/revisao';
import { usePendencias } from '../compartilhado/pendencias';
import { ExclusaoDocumento } from './exclusao-documento';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { DOCUMENTO_NAO_ACHADO, NOME_DOF, SELOS_INELEGIBILIDADE, SELOS_SITUACAO } from '../compartilhado/glossario';
import { FiltrosLista, useFiltroLista } from '../compartilhado/filtros-lista';
import { Paginacao } from '../compartilhado/paginacao';
import type { EtapaDof, EtapaDtc, Rota } from '../aplicacao/rotas';

export const abasDocumentos: ReadonlyArray<readonly [AbaDocumentos, string]> = [
  ['rascunhos', 'Rascunhos'],
  ['encaminhadas', 'Encaminhadas'],
  ['devolvidas', 'Devolvidas'],
  ['conferidas', 'Conferidas'],
];
/** Desde a fatia 3 a DTC também tem encaminhamento: as duas listas têm as mesmas abas. */
export const abasDoGrupo = (_grupo: 'DOF' | 'DTC') => abasDocumentos;
type Item = ListaDocumentos['itens'][number];

/** Selo do item inelegível para emissão (fatia 5; FR-017): o item continua na lista e na seleção, bloqueado, com o motivo. */
const seloInelegivel = (item: Item): string | null =>
  item.emissao && !item.emissao.elegivel && item.emissao.motivo ? SELOS_INELEGIBILIDADE[item.emissao.motivo] : null;

/** Coluna própria da fila (fatia 5; US3 cena 4): quem devolveu e quando; a quem foi encaminhada e desde quando. */
function colunaDaFila(aba: AbaDocumentos): { rotulo: string; valor: (item: Item) => string } | null {
  if (aba === 'devolvidas')
    return {
      rotulo: 'Devolvida por · em',
      valor: (item) =>
        item.devolucao ? `${item.devolucao.devolvidoPorNome} · ${dataTabela(item.devolucao.devolvidoEm)}` : '—',
    };
  if (aba === 'encaminhadas')
    return {
      rotulo: 'Encaminhada a · desde',
      valor: (item) =>
        item.encaminhamento
          ? `${item.encaminhamento.destinatarioNome} · ${dataTabela(item.encaminhamento.encaminhadoEm)}`
          : '—',
    };
  return null;
}
/** Documento a abrir direto ao entrar na lista (rascunho criado por "Copiar como rascunho"). */
export type DocumentoInicial = { tipo: 'DOF' | TipoDtc; id: string };
/**
 * Documento do endereço (`#/dofs/{id}`, `#/dtcs/{id}/revisao`; fatia 6): a lista acha o item e abre com as ações dele.
 * `revisao`: o endereço é o da tela de revisão (fatia 11).
 */
export type DocumentoRota = { id: string; etapa?: EtapaDof | EtapaDtc; revisao?: boolean };
/** Onde procurar o documento aberto pela ficha: a aba da situação e o tipo da DTC (só na memória da tela). */
export type DicaDocumento = { aba: AbaDocumentos; tipo?: TipoDtc };
const ABAS_PROCURA: readonly AbaDocumentos[] = ['rascunhos', 'devolvidas', 'encaminhadas', 'conferidas'];
type Props = {
  grupo: 'DOF' | 'DTC';
  aba: AbaDocumentos;
  tipo?: TipoDtc;
  csrf: string;
  papel: Papel;
  documento?: DocumentoRota;
  /** Fila de emissão (`#/dofs/lote`, `#/dtcs/lote`; fatia 11): a seleção vinda do history.state, só UUIDs. */
  fila?: readonly string[];
  /**
   * Documento pedido pela ficha (fatia 5): procurado primeiro na aba da situação; o rascunho devolvido fica em
   * Devolvidas, procurada quando não está em Rascunhos. Sem dica (F5), a lista procura nas quatro abas.
   */
  dica?: DicaDocumento;
  documentoInicial?: DocumentoInicial;
  /** Endereço da tela (fatia 6): troca de aba, documento aberto, etapa e nova DTC (aberta pela ficha; fatia 12). */
  onRota: (rota: Rota, modo: 'push' | 'replace', estado?: Record<string, unknown>) => void;
  onBuscarServidor: () => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
};

export function ListaDocumentosTela({
  grupo,
  aba,
  tipo,
  csrf,
  papel,
  documento,
  fila,
  dica,
  documentoInicial,
  onRota,
  onBuscarServidor,
  onErro,
  onLimpar,
  onPendente,
  confirmarSaida,
}: Props) {
  const onNavegar = (destino: AbaDocumentos, tipoDestino?: TipoDtc) =>
    onRota(
      grupo === 'DTC'
        ? { tela: 'lista', grupo, aba: destino, ...(tipoDestino ? { tipo: tipoDestino } : {}) }
        : { tela: 'lista', grupo, aba: destino },
      'push',
    );
  const docId = documento?.id;
  const [dados, setDados] = useState<ListaDocumentos | null>(null);
  /** Exclusão e emissão em lote convivem na lista: cada uma limpa só a própria pendência. */
  const pendencias = usePendencias(onPendente);
  const [falha, setFalha] = useState<string | null>(null);
  const [pagina, setPagina] = useState(1);
  const [ordem, setOrdem] = useState<ConsultaListaDocumentos['ordem']>('atualizadoEm');
  const [direcao, setDirecao] = useState<'asc' | 'desc'>('desc');
  const [versao, setVersao] = useState(0);
  const [selecionado, setSelecionado] = useState<Item | null>(null);
  /** Emissão feita por "Emitir e abrir a próxima" (fatia 11): fica à vista na revisão do documento seguinte. */
  const [emissaoAnterior, setEmissaoAnterior] = useState<SituacaoEmissao | null>(null);
  /** Seleção para a fila de emissão (fatia 11), só na memória da tela: UUIDs dos itens de Conferidas. */
  const [selecaoFila, setSelecaoFila] = useState<ReadonlySet<string>>(() => new Set());
  const [rascunho, setRascunho] = useState<RascunhoDof | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  /** Item aberto pela linha (não pelo endereço): o foco vai para o título do documento, como na cópia. */
  const [focarItem, setFocarItem] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [exclusao, setExclusao] = useState<Item | null>(null);
  const [mensagem, setMensagem] = useState('');
  /** Documento pedido pela ficha e não achado: aviso neutro, nunca na cor de sucesso. */
  const [avisoAbrir, setAvisoAbrir] = useState('');
  // Botões pela matriz única (FR-035) e, por item, pelas flags `acoes` da API; nenhum papel fixo aqui.
  const podeCriar = perfilPermiteAcao(papel, 'criar_rascunho');
  const podeExcluir = perfilPermiteAcao(papel, 'administrar_documentos');
  const [aberto, setAberto] = useState<DocumentoInicial | null>(
    documentoInicial && documentoInicial.id === docId ? documentoInicial : null,
  );
  const ativa = useRef(true);
  const painelExclusao = useRef<HTMLElement | null>(null);
  const abrirId = useRef<string | null>(null);
  const podeEmitir = perfilPermiteAcao(papel, 'emitir');
  const abas = abasDoGrupo(grupo);
  const filaAba = colunaDaFila(aba);
  /** Filtro nas filas (fatia 5): só os itens carregados; a contagem das abas não muda. */
  const filtro = useFiltroLista(dados?.itens ?? [], (item) =>
    [
      item.nome,
      item.matricula,
      item.autorNome,
      item.tipo === 'DOF' ? 'DOF' : ROTULOS_DTC[item.tipo],
      filaAba?.valor(item) ?? '',
      seloInelegivel(item) ?? '',
    ].join(' '),
  );
  /** Documento do endereço em procura nas listas (F5, Voltar, Avançar ou linha da ficha). */
  const procurando = useRef<string | null>(null);
  const [procura, setProcura] = useState(false);
  /** Documento do endereço cuja procura falhou (rede): a tela diz isso em vez de mostrar outro documento sob o endereço. */
  const [falhaProcura, setFalhaProcura] = useState<string | null>(null);
  const [tentativaProcura, setTentativaProcura] = useState(0);

  useEffect(() => {
    ativa.current = true;
    return () => {
      ativa.current = false;
    };
  }, []);
  useEffect(() => {
    if (exclusao) painelExclusao.current?.querySelector('textarea')?.focus();
  }, [exclusao]);
  // Rascunho criado pela cópia de uma emissão: a DOF precisa do rascunho completo para abrir o editor.
  useEffect(() => {
    if (aberto?.tipo !== 'DOF') return;
    let corrente = true;
    api
      .obterRascunhoDof(aberto.id)
      .then((documento) => {
        if (corrente) setRascunho(documento);
      })
      .catch((erro: unknown) => {
        if (corrente) {
          setAberto(null);
          onErro(erro);
        }
      });
    return () => {
      corrente = false;
    };
  }, [aberto, onErro]);
  useEffect(() => {
    if (!menu) return;
    function fecharMenu(evento: MouseEvent) {
      if (evento.target instanceof Element && !evento.target.closest('.menu-acoes-documento')) setMenu(null);
    }
    function tecla(evento: KeyboardEvent) {
      if (evento.key === 'Escape') {
        setMenu(null);
        document.querySelector<HTMLButtonElement>(`button[aria-controls="acoes-${menu}"]`)?.focus();
      }
    }
    document.addEventListener('click', fecharMenu);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('click', fecharMenu);
      document.removeEventListener('keydown', tecla);
    };
  }, [menu]);
  useEffect(() => {
    if (selecionado || aberto || docId || fila) return;
    let corrente = true;
    let sequencia = 0;
    async function atualizar() {
      const pedido = ++sequencia;
      try {
        const resultado = await api.listarDocumentos({ grupo, aba, tipo, pagina, ordem, direcao, limite: 50 });
        if (corrente && pedido === sequencia) {
          setDados(resultado);
          setFalha(null);
        }
      } catch (erro) {
        if (corrente && pedido === sequencia) {
          setFalha(falhaDaLista(erro, onErro));
          setDados(null);
        }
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
  }, [grupo, aba, tipo, pagina, ordem, direcao, versao, selecionado, aberto, docId, fila, onErro]);
  // A seleção da fila vale para a aba e a página abertas: trocar de aba, de página ou de ordem a desfaz.
  useEffect(() => {
    setSelecaoFila(new Set());
  }, [grupo, aba, tipo, pagina, ordem, direcao]);

  // Documento do endereço sem o item na memória (F5, Voltar, Avançar ou linha da ficha): a lista do grupo é
  // consultada para achar o item e as ações que ela dá (matriz + regra de linha). Primeiro a aba da dica; sem dica,
  // as quatro abas, só a primeira página de cada uma.
  useEffect(() => {
    if (!docId || selecionado?.id === docId || aberto?.id === docId || procurando.current === docId) return;
    procurando.current = docId;
    setProcura(true);
    setFalhaProcura(null);
    const procurado = docId;
    // Voltar depois de "Emitir e abrir a próxima": o documento anterior já foi emitido nesta sessão e saiu das listas.
    const emitidoAqui = emissaoAnterior?.documentoId === docId ? emissaoAnterior : null;
    let corrente = true;
    const abasProcura: readonly AbaDocumentos[] = !dica
      ? ABAS_PROCURA
      : dica.aba === 'rascunhos'
        ? ['rascunhos', 'devolvidas']
        : [dica.aba];
    async function procurar() {
      for (const abaProcura of abasProcura) {
        const lista = await api.listarDocumentos({
          grupo,
          aba: abaProcura,
          ...(dica?.tipo ? { tipo: dica.tipo } : {}),
          pagina: 1,
          ordem: 'atualizadoEm',
          direcao: 'desc',
          limite: 50,
        });
        if (!corrente) return;
        const item = lista.itens.find((linha) => linha.id === docId);
        if (item) {
          await abrirItem(item, false, Boolean(documento?.revisao));
          return;
        }
      }
      if (!corrente) return;
      setAvisoAbrir(
        emitidoAqui
          ? `Este documento já foi emitido (${emitidoAqui.numero}) e saiu das listas de trabalho; consulte Documentos emitidos.`
          : DOCUMENTO_NAO_ACHADO,
      );
      const abaLista = dica?.aba ?? aba;
      const tipoLista = dica?.tipo ?? tipo;
      onRota(
        grupo === 'DTC'
          ? { tela: 'lista', grupo, aba: abaLista, ...(tipoLista ? { tipo: tipoLista } : {}) }
          : { tela: 'lista', grupo, aba: abaLista },
        'replace',
      );
    }
    procurar()
      .catch((erro: unknown) => {
        if (corrente) {
          onErro(erro);
          setFalhaProcura(procurado);
        }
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

  // Endereço sem documento (Voltar ou Avançar para a lista): fecha o que estava aberto, já confirmado pela aplicação.
  useEffect(() => {
    if (docId) return;
    // Abertura ainda pendente (F5 ou linha) não pode reabrir o documento por cima da lista quando a resposta chegar.
    abrirId.current = null;
    if (selecionado || aberto || rascunho) {
      setSelecionado(null);
      setRascunho(null);
      setAberto(null);
      onPendente(false);
      setVersao((v) => v + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só a troca de endereço fecha o documento
  }, [docId]);

  /** Etapa do endereço, só para o documento do endereço. */
  const etapaDe = (id: string) => (documento?.id === id ? documento.etapa : undefined);
  /**
   * Endereço do item aberto (fatias 6 e 11): o conferido e o encaminhado a quem não é o autor abrem na revisão; os demais,
   * no documento (assistente).
   */
  const rotaDoItem = (item: Item): Rota =>
    abreNaRevisao(item)
      ? { tela: 'revisao', grupo, id: item.id }
      : grupo === 'DOF'
        ? { tela: 'documento', grupo, id: item.id }
        : { tela: 'documento', grupo, id: item.id };
  // Endereço do documento que abre na revisão (linha da ficha, cartão do Início, F5): passa a ser o da revisão, sem remontar.
  const docRevisao = documento?.revisao;
  useEffect(() => {
    if (selecionado && docId === selecionado.id && !docRevisao && abreNaRevisao(selecionado)) {
      // O efeito pode rodar depois de um clique que já levou o endereço a outra tela (menu durante a abertura do F5): só
      // troca para a revisão se o endereço atual ainda é o deste documento, senão o replaceState desfaria a navegação.
      if (!window.location.hash.includes(`/${selecionado.id}`)) return;
      onRota({ tela: 'revisao', grupo, id: selecionado.id }, 'replace');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando o item ou o endereço mudam
  }, [selecionado, docId, docRevisao]);
  /** Rota da etapa do documento aberto (replaceState, sem remontar). */
  const rotaDaEtapa = (id: string, etapa: EtapaDof | EtapaDtc | null): Rota =>
    grupo === 'DOF'
      ? { tela: 'documento', grupo, id, ...(etapa ? { etapa: etapa as EtapaDof } : {}) }
      : { tela: 'documento', grupo, id, ...(etapa ? { etapa: etapa as EtapaDtc } : {}) };

  function voltar(aviso?: string) {
    if (!confirmarSaida()) return;
    onPendente(false);
    pendencias.limpar();
    setSelecionado(null);
    setRascunho(null);
    setAberto(null);
    setEmissaoAnterior(null);
    setVersao((v) => v + 1);
    if (aviso) setMensagem(aviso);
    onNavegar(aba, tipo);
  }
  function mudarPagina(destino: number) {
    if (!confirmarSaida()) return;
    setDados(null);
    setPagina(destino);
    setAvisoAbrir('');
  }
  async function abrir(item: Item) {
    if (abrindo || !confirmarSaida()) return;
    await abrirItem(item, true);
  }
  /**
   * Abre o item com as ações da lista; `comRota` leva o endereço ao documento (pushState). `naRevisao`: o endereço já é o da
   * revisão (o item abre nela, sem ler o rascunho do assistente).
   */
  async function abrirItem(item: Item, comRota: boolean, naRevisao = false) {
    onLimpar();
    setMenu(null);
    setExclusao(null);
    setAvisoAbrir('');
    pendencias.limpar();
    setFocarItem(comRota);
    setEmissaoAnterior(null);
    if (item.tipo !== 'DOF' || naRevisao || abreNaRevisao(item)) {
      setSelecionado(item);
      if (comRota) onRota(rotaDoItem(item), 'push');
      return;
    }
    abrirId.current = item.id;
    setAbrindo(true);
    try {
      const rascunhoDof = await api.obterRascunhoDof(item.id);
      if (ativa.current && abrirId.current === item.id) {
        setRascunho(rascunhoDof);
        setSelecionado(item);
        if (comRota) onRota(rotaDoItem(item), 'push');
      }
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setAbrindo(false);
    }
  }
  /** "Abrir a próxima" (FR-019): o item seguinte abre direto na revisão, com a emissão anterior à vista. */
  function abrirNaRevisao(item: Item, anterior: SituacaoEmissao | null) {
    onLimpar();
    pendencias.limpar();
    setRascunho(null);
    setSelecionado(item);
    setEmissaoAnterior(anterior);
    onRota({ tela: 'revisao', grupo, id: item.id }, 'push');
  }
  if (fila)
    return (
      <FilaEmissao
        grupo={grupo}
        ids={fila}
        csrf={csrf}
        onVoltar={() => onNavegar('conferidas', tipo)}
        onErro={onErro}
        onLimpar={onLimpar}
        onPendente={onPendente}
      />
    );
  if (docId && procura && !selecionado && !aberto)
    return <EstadoConteudo tipo="carregando" texto="Abrindo documento..." />;
  // Endereço de outro documento que o aberto (Voltar ou Avançar depois de "Emitir e abrir a próxima"): o aberto não
  // continua ativo, com as ações dele, sob o endereço e a trilha do outro enquanto este é procurado.
  if (docId && selecionado && selecionado.id !== docId && !aberto) {
    return falhaProcura === docId ? (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível abrir o documento."
        onTentarDeNovo={() => {
          onLimpar();
          setTentativaProcura((atual) => atual + 1);
        }}
      />
    ) : (
      <EstadoConteudo tipo="carregando" texto="Abrindo documento..." />
    );
  }
  // DTC (fatia 12): o assistente por etapas, com a etapa do endereço; a troca de etapa vai ao endereço por replaceState.
  if (aberto && aberto.tipo !== 'DOF')
    return (
      <DtcAberta
        id={aberto.id}
        tipo={aberto.tipo}
        focarTitulo
        {...(etapaDe(aberto.id) ? { etapaInicial: etapaDe(aberto.id) as EtapaDtc } : {})}
        onEtapa={(etapa) => onRota(rotaDaEtapa(aberto.id, etapa), 'replace')}
        csrf={csrf}
        papel={papel}
        onFechar={voltar}
        onErro={onErro}
        onLimpar={onLimpar}
        onPendente={onPendente}
        confirmarSaida={confirmarSaida}
      />
    );
  // Rascunho criado por "Copiar como rascunho": é do próprio usuário (a cópia exige criar_rascunho).
  if (aberto)
    return rascunho ? (
      <AssistenteDof
        pessoaId={rascunho.pessoaId}
        vinculoId={rascunho.vinculoId}
        focarTitulo
        nome={rascunho.nome}
        matricula={rascunho.matricula}
        admissao={rascunho.admissao}
        rascunhoInicial={rascunho}
        csrf={csrf}
        podeSalvar={perfilPermiteAcao(papel, 'editar_rascunho')}
        podeConferir={perfilPermiteAcao(papel, 'conferir')}
        podeEmitir={perfilPermiteAcao(papel, 'emitir')}
        onFechar={voltar}
        {...(etapaDe(aberto.id) ? { etapaInicial: etapaDe(aberto.id) as EtapaDof } : {})}
        onEtapa={(etapa) => onRota(rotaDaEtapa(aberto.id, etapa), 'replace')}
        onErro={onErro}
        onLimpar={onLimpar}
        onPendente={onPendente}
        confirmarSaida={confirmarSaida}
      />
    ) : (
      <p role="status">Abrindo rascunho...</p>
    );
  // Tela de revisão (fatia 11; FR-015): conferido, encaminhado a quem não é o autor, ou o endereço da revisão.
  if (selecionado && ((documento?.revisao && documento.id === selecionado.id) || abreNaRevisao(selecionado))) {
    return (
      <Revisao
        key={selecionado.id}
        item={selecionado}
        grupo={grupo}
        csrf={csrf}
        papel={papel}
        emissaoAnterior={emissaoAnterior}
        onAbrir={abrirNaRevisao}
        onAbrirNoAssistente={(item) => {
          if (!confirmarSaida()) return;
          onPendente(false);
          void abrirItem(item, true);
        }}
        onVoltar={voltar}
        onErro={onErro}
        onLimpar={onLimpar}
        onPendente={onPendente}
      />
    );
  }
  if (selecionado?.tipo !== 'DOF' && selecionado)
    return (
      <DtcAberta
        key={selecionado.id}
        id={selecionado.id}
        tipo={selecionado.tipo}
        focarTitulo={focarItem}
        csrf={csrf}
        papel={papel}
        acoes={selecionado.acoes}
        devolvida={selecionado.situacao === 'devolvidas'}
        emissaoItem={selecionado.emissao}
        onFechar={voltar}
        {...(etapaDe(selecionado.id) ? { etapaInicial: etapaDe(selecionado.id) as EtapaDtc } : {})}
        onEtapa={(etapa) => onRota(rotaDaEtapa(selecionado.id, etapa), 'replace')}
        onErro={onErro}
        onLimpar={onLimpar}
        onPendente={onPendente}
        confirmarSaida={confirmarSaida}
      />
    );
  if (selecionado && rascunho)
    return (
      <AssistenteDof
        pessoaId={rascunho.pessoaId}
        vinculoId={rascunho.vinculoId}
        focarTitulo={focarItem}
        nome={rascunho.nome}
        matricula={rascunho.matricula}
        admissao={rascunho.admissao}
        rascunhoInicial={rascunho}
        csrf={csrf}
        podeSalvar={!selecionado.somenteLeitura}
        somenteLeitura={selecionado.somenteLeitura}
        podeConferir={selecionado.acoes.conferir}
        podeEmitir={selecionado.acoes.emitir}
        onFechar={voltar}
        {...(etapaDe(selecionado.id) ? { etapaInicial: etapaDe(selecionado.id) as EtapaDof } : {})}
        onEtapa={(etapa) => onRota(rotaDaEtapa(selecionado.id, etapa), 'replace')}
        onErro={onErro}
        onLimpar={onLimpar}
        onPendente={onPendente}
        confirmarSaida={confirmarSaida}
      />
    );

  // Seleção para a fila de emissão (fatia 11; FR-016, FR-017): na própria tabela de Conferidas, só para quem emite pela
  // matriz e só nos itens com a flag `emitir`; os inelegíveis ficam visíveis, com a caixa bloqueada e o selo do motivo.
  const comSelecao = aba === 'conferidas' && podeEmitir && Boolean(dados?.itens.some((item) => item.acoes.emitir));
  const elegivelFila = (item: Item) => item.acoes.emitir && (item.emissao?.elegivel ?? true);
  const elegiveisVisiveis = comSelecao ? filtro.itens.filter(elegivelFila) : [];
  const selecionadosFila = comSelecao
    ? (dados?.itens ?? []).filter((item) => elegivelFila(item) && selecaoFila.has(item.id))
    : [];
  const todasMarcadas = elegiveisVisiveis.length > 0 && elegiveisVisiveis.every((item) => selecaoFila.has(item.id));
  const marcar = (ids: readonly string[], valor: boolean) =>
    setSelecaoFila((atual) => {
      const nova = new Set(atual);
      for (const id of ids) {
        if (valor) nova.add(id);
        else nova.delete(id);
      }
      return nova;
    });
  /** Abre a fila com a seleção no history.state, só UUIDs (contracts/rotas-web.md §4), na ordem da tabela. */
  function revisarSelecionadas() {
    if (!selecionadosFila.length) return;
    onRota({ tela: 'lote', grupo }, 'push', { filaEmissao: selecionadosFila.map((item) => item.id) });
  }
  const colunas: ReadonlyArray<readonly [ConsultaListaDocumentos['ordem'], string]> = [
    // Sem coluna "Situação": ela repetiria o nome da aba (glossário); a situação vem no selo da aba.
    ['nome', 'Servidor'],
    ['matricula', 'Matrícula'],
    ['autor', 'Autor'],
    ['atualizadoEm', 'Atualizado'],
  ];
  return (
    <section className="painel" aria-labelledby="lista-documentos-titulo">
      <div className="ficha-cabecalho">
        <div>
          <h2 id="lista-documentos-titulo">{grupo === 'DOF' ? 'DOFs' : 'DTCs'}</h2>
          <p className="subtitulo-lista">{grupo === 'DOF' ? NOME_DOF : 'IPAM, Comissionado e INSS'}</p>
        </div>
        {/* Fatia 12: o documento novo começa pela ficha do servidor ("Nova DTC ▾" pergunta o tipo e usa o vínculo da faixa);
          na lista, "Nova DOF" e "Nova DTC" levam direto à busca, sem uma escolha que se perderia no caminho. */}
        {podeCriar && (
          <button
            type="button"
            onClick={() => {
              if (confirmarSaida()) onBuscarServidor();
            }}
          >
            {grupo === 'DOF' ? 'Nova DOF' : 'Nova DTC'}
          </button>
        )}
      </div>
      {grupo === 'DTC' && (
        <label className="filtro-tipo-documento">
          Tipo de DTC
          <select
            value={tipo ?? ''}
            onChange={(e) => {
              const valor = e.target.value;
              onNavegar(
                aba,
                valor === 'DTC_IPAM' || valor === 'DTC_COMISSIONADO' || valor === 'DTC_INSS' ? valor : undefined,
              );
            }}
          >
            <option value="">Todos os tipos</option>
            <option value="DTC_IPAM">IPAM</option>
            <option value="DTC_COMISSIONADO">Comissionado</option>
            <option value="DTC_INSS">INSS</option>
          </select>
        </label>
      )}
      <nav className="abas-documentos" aria-label={`Situações de ${grupo === 'DOF' ? 'DOFs' : 'DTCs'}`}>
        {abas.map(([codigo, rotulo]) => (
          <button
            key={codigo}
            type="button"
            className="secundario"
            aria-current={codigo === aba ? 'page' : undefined}
            onClick={() => onNavegar(codigo, tipo)}
          >
            {rotulo}{' '}
            <span
              className="contador-aba"
              aria-label={dados ? `${dados.contagens[codigo]} documentos` : 'Contagem indisponível'}
            >
              {dados ? dados.contagens[codigo] : '—'}
            </span>
          </button>
        ))}
      </nav>
      <p className="selo-situacao">{SELOS_SITUACAO[aba]}</p>
      {mensagem && (
        <p role="status" className="aviso sucesso">
          {mensagem}
        </p>
      )}
      {avisoAbrir && (
        <p role="status" className="aviso">
          {avisoAbrir}
        </p>
      )}
      {abrindo && <p role="status">Abrindo documento...</p>}
      {exclusao && (
        <section
          ref={painelExclusao}
          className="confirmacao-exclusao"
          aria-label={`Excluir documento de ${exclusao.nome}`}
        >
          <ExclusaoDocumento
            key={exclusao.id}
            inicialmenteAberto
            csrf={csrf}
            documentoId={exclusao.id}
            revisao={exclusao.revisao}
            descricao={`${exclusao.tipo} de ${exclusao.nome}`}
            onErro={onErro}
            onPendente={pendencias.parte('exclusao')}
            onConcluido={(resultado) => {
              setExclusao(null);
              setVersao((v) => v + 1);
              setMensagem(
                resultado.estado === 'concluido'
                  ? 'Documento apagado; auditoria preservada.'
                  : 'Solicitação registrada e pendente de remoção segura do PDF ou liberação de dependências.',
              );
            }}
          />
          <button
            type="button"
            className="secundario"
            onClick={() => {
              if (confirmarSaida()) {
                setExclusao(null);
                pendencias.parte('exclusao')(false);
              }
            }}
          >
            Cancelar exclusão
          </button>
        </section>
      )}
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar os documentos."
          detalhe={falha}
          onTentarDeNovo={() => {
            onLimpar();
            setVersao((v) => v + 1);
          }}
        />
      ) : !dados ? (
        <EstadoConteudo tipo="carregando" texto="Carregando documentos..." />
      ) : (
        <>
          {dados.itens.length > 0 && <FiltrosLista filtro={filtro} antesAlterar={confirmarSaida} />}
          {comSelecao && (
            <div className="barra-selecao" role="group" aria-label="Seleção para emissão em fila">
              <label className="marcador">
                <input
                  type="checkbox"
                  checked={todasMarcadas}
                  disabled={!elegiveisVisiveis.length}
                  onChange={(evento) =>
                    marcar(
                      elegiveisVisiveis.map((item) => item.id),
                      evento.target.checked,
                    )
                  }
                />
                Selecionar todas as elegíveis ({elegiveisVisiveis.length})
              </label>
              <button
                type="button"
                className="secundario"
                disabled={!selecionadosFila.length}
                aria-describedby={selecionadosFila.length ? undefined : 'motivo-revisar-selecionadas'}
                onClick={revisarSelecionadas}
              >
                Revisar e emitir selecionadas ({selecionadosFila.length})
              </button>
              <MotivoBloqueio
                id="motivo-revisar-selecionadas"
                motivo={selecionadosFila.length ? null : 'Selecione ao menos um documento elegível.'}
              />
            </div>
          )}
          {!dados.itens.length ? (
            <EstadoConteudo
              tipo="vazio"
              texto="Nenhum documento nesta aba."
              acao={
                <>
                  <button type="button" className="secundario" onClick={onBuscarServidor}>
                    Buscar servidor
                  </button>
                  {pagina > 1 && (
                    <button type="button" className="secundario" onClick={() => mudarPagina(1)}>
                      Primeira página
                    </button>
                  )}
                </>
              }
            />
          ) : (
            <div className="tabela tabela-documentos">
              <table>
                <thead>
                  <tr>
                    {comSelecao && (
                      <th scope="col">
                        <span className="sr-only">Seleção para a fila</span>
                      </th>
                    )}
                    {colunas.map(([campo, rotulo]) => (
                      <Fragment key={campo}>
                        {/* A coluna da fila fica antes de "Atualizado", junto das pessoas (fatia 5). */}
                        {campo === 'atualizadoEm' && filaAba && <th scope="col">{filaAba.rotulo}</th>}
                        <th
                          scope="col"
                          aria-sort={ordem === campo ? (direcao === 'asc' ? 'ascending' : 'descending') : 'none'}
                        >
                          <button
                            type="button"
                            className="secundario ordenar-coluna"
                            onClick={() => {
                              if (!confirmarSaida()) return;
                              setDados(null);
                              setOrdem(campo);
                              setDirecao(ordem === campo ? (direcao === 'asc' ? 'desc' : 'asc') : 'asc');
                              setPagina(1);
                            }}
                          >
                            {rotulo}
                            {ordem === campo && <span aria-hidden="true">{direcao === 'asc' ? ' ↑' : ' ↓'}</span>}
                          </button>
                        </th>
                      </Fragment>
                    ))}
                    {podeExcluir && (
                      <th scope="col">
                        <span className="sr-only">Ações</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {filtro.itens.map((item) => (
                    <tr key={item.id} className="linha-documento" onClick={() => void abrir(item)}>
                      {comSelecao && (
                        <td className="celula-selecao" onClick={(e) => e.stopPropagation()}>
                          {item.acoes.emitir && (
                            <input
                              type="checkbox"
                              aria-label={`Selecionar ${item.tipo === 'DOF' ? 'DOF' : ROTULOS_DTC[item.tipo]} de ${item.nome}`}
                              checked={elegivelFila(item) && selecaoFila.has(item.id)}
                              disabled={!elegivelFila(item)}
                              aria-describedby={seloInelegivel(item) ? `selo-${item.id}` : undefined}
                              onChange={(evento) => marcar([item.id], evento.target.checked)}
                            />
                          )}
                        </td>
                      )}
                      <td>
                        <button
                          type="button"
                          className="secundario abrir-documento"
                          disabled={abrindo}
                          onClick={(e) => {
                            e.stopPropagation();
                            void abrir(item);
                          }}
                          aria-label={`Abrir ${item.tipo} de ${item.nome}`}
                        >
                          {item.nome}
                        </button>
                        {item.tipo !== 'DOF' && <small>{ROTULOS_DTC[item.tipo]}</small>}
                        {seloInelegivel(item) && (
                          <span id={`selo-${item.id}`} className="selo-inelegivel">
                            {seloInelegivel(item)}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className="nowrap">{item.matricula}</span> · vínculo {item.numeroVinculo}
                      </td>
                      <td>{item.autorNome}</td>
                      {filaAba && <td>{filaAba.valor(item)}</td>}
                      <td className="nowrap">{dataTabela(item.atualizadoEm)}</td>
                      {podeExcluir && (
                        <td className="menu-acoes-documento" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="secundario"
                            aria-label={`Ações de ${item.nome}`}
                            aria-expanded={menu === item.id}
                            aria-controls={`acoes-${item.id}`}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.preventDefault();
                                setMenu(null);
                              }
                            }}
                            onClick={() => setMenu(menu === item.id ? null : item.id)}
                          >
                            ⋯
                          </button>
                          {menu === item.id && (
                            <div id={`acoes-${item.id}`} className="menu-documento">
                              <button
                                type="button"
                                className="perigo"
                                onClick={() => {
                                  if (confirmarSaida()) {
                                    setExclusao(item);
                                    setMenu(null);
                                    pendencias.limpar();
                                  }
                                }}
                              >
                                Excluir
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="paginacao-documentos">
            {(dados.total > 0 || pagina > 1) && (
              <Paginacao
                rotulo={`Páginas de ${grupo === 'DOF' ? 'DOFs' : 'DTCs'}`}
                indice={pagina - 1}
                tamanho={50}
                quantidade={dados.itens.length}
                total={dados.total}
                temProxima={pagina < dados.totalPaginas}
                onAnterior={() => mudarPagina(pagina - 1)}
                onProxima={() => mudarPagina(pagina + 1)}
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}
