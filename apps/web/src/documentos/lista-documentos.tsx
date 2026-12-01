import { perfilPermiteAcao, ROTULOS_DTC, type AbaDocumentos, type ConsultaListaDocumentos, type ListaDocumentos, type RascunhoDof, type TipoDtc } from '@sisdoc/contratos';
import { renderizarPreviaDof, renderizarPreviaDtc } from '@sisdoc/templates';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { Consulta } from '../cadastro/contexto';
import { dataTabela } from '../compartilhado/datas-tabela';
import { CalculoDof } from '../dof/calculo-dof';
import { ConferidosDof } from '../dof/conferidos-dof';
import { BuscaServidor } from '../dtc/busca-servidor';
import { conteudoInicial, type Papel, type Servidor } from '../dtc/contexto';
import { Documento } from '../dtc/documento';
import { Editor } from '../dtc/editor';
import { api } from '../infraestrutura/api';
import { EmissaoEmLote } from './emissao-em-lote';
import { usePendencias } from '../compartilhado/pendencias';
import { ExclusaoDocumento } from './exclusao-documento';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { DOCUMENTO_NAO_ACHADO, NOME_DOF, SELOS_INELEGIBILIDADE, SELOS_SITUACAO } from '../compartilhado/glossario';
import { FiltrosLista, useFiltroLista } from '../compartilhado/filtros-lista';
import { Paginacao } from '../compartilhado/paginacao';
import { abaDaEtapaDof, abaDaEtapaDtc, etapaDaAbaDof, etapaDaAbaDtc } from '../aplicacao/etapas';
import type { EtapaDof, EtapaDtc, Rota } from '../aplicacao/rotas';

export const abasDocumentos: ReadonlyArray<readonly [AbaDocumentos, string]> = [
  ['rascunhos', 'Rascunhos'], ['encaminhadas', 'Encaminhadas'],
  ['devolvidas', 'Devolvidas'], ['conferidas', 'Conferidas'],
];
/** Desde a fatia 3 a DTC também tem encaminhamento: as duas listas têm as mesmas abas. */
export const abasDoGrupo = (_grupo: 'DOF' | 'DTC') => abasDocumentos;
const TIPOS_DTC: readonly TipoDtc[] = ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'];
type Item = ListaDocumentos['itens'][number];

/** Selo do item inelegível para emissão (fatia 5; FR-017): o item continua na lista e na seleção, com o motivo. */
const seloInelegivel = (item: Item): string | null => item.emissao && !item.emissao.elegivel && item.emissao.motivo
  ? SELOS_INELEGIBILIDADE[item.emissao.motivo] : null;

/** Coluna própria da fila (fatia 5; US3 cena 4): quem devolveu e quando; a quem foi encaminhada e desde quando. */
function colunaDaFila(aba: AbaDocumentos): { rotulo: string; valor: (item: Item) => string } | null {
  if (aba === 'devolvidas') return { rotulo: 'Devolvida por · em',
    valor: (item) => item.devolucao ? `${item.devolucao.devolvidoPorNome} · ${dataTabela(item.devolucao.devolvidoEm)}` : '—' };
  if (aba === 'encaminhadas') return { rotulo: 'Encaminhada a · desde',
    valor: (item) => item.encaminhamento ? `${item.encaminhamento.destinatarioNome} · ${dataTabela(item.encaminhamento.encaminhadoEm)}` : '—' };
  return null;
}
/** Documento a abrir direto ao entrar na lista (rascunho criado por "Copiar como rascunho"). */
export type DocumentoInicial = { tipo: 'DOF' | TipoDtc; id: string };
/** Documento do endereço (`#/dofs/{id}`, `#/dtcs/{id}/revisao`; fatia 6): a lista acha o item e abre com as ações dele. */
export type DocumentoRota = { id: string; etapa?: EtapaDof | EtapaDtc };
/**
 * Nova DTC do endereço (`#/dtcs/nova?vinculo=&tipo=`): a pessoa do vínculo vem da memória da tela (`servidor`, aberto
 * pela ficha) ou do history.state (`pessoaId`, só o UUID); sem vínculo, a tela pede o servidor.
 */
export type NovaDtcRota = { vinculo?: string; tipo?: TipoDtc; pessoaId?: string; servidor?: Servidor };
/** Onde procurar o documento aberto pela ficha: a aba da situação e o tipo da DTC (só na memória da tela). */
export type DicaDocumento = { aba: AbaDocumentos; tipo?: TipoDtc };
const ABAS_PROCURA: readonly AbaDocumentos[] = ['rascunhos', 'devolvidas', 'encaminhadas', 'conferidas'];
type Props = {
  grupo: 'DOF' | 'DTC'; aba: AbaDocumentos; tipo?: TipoDtc; csrf: string; papel: Papel;
  documento?: DocumentoRota;
  nova?: NovaDtcRota;
  /**
   * Documento pedido pela ficha (fatia 5): procurado primeiro na aba da situação; o rascunho devolvido fica em
   * Devolvidas, procurada quando não está em Rascunhos. Sem dica (F5), a lista procura nas quatro abas.
   */
  dica?: DicaDocumento;
  documentoInicial?: DocumentoInicial;
  /** Endereço da tela (fatia 6): troca de aba, documento aberto, etapa e nova DTC. */
  onRota: (rota: Rota, modo: 'push' | 'replace', estado?: Record<string, unknown>) => void;
  onBuscarServidor: () => void;
  onRegistrarBusca: (buscar: ((consulta: Consulta) => void) | null) => void;
  onErro: (erro: unknown) => void; onLimpar: () => void;
  onPendente: (valor: boolean) => void; confirmarSaida: () => boolean;
};

export function ListaDocumentosTela({ grupo, aba, tipo, csrf, papel, documento, nova, dica, documentoInicial, onRota,
  onBuscarServidor, onRegistrarBusca, onErro, onLimpar, onPendente, confirmarSaida }: Props) {
  const onNavegar = (destino: AbaDocumentos, tipoDestino?: TipoDtc) => onRota(grupo === 'DTC'
    ? { tela: 'lista', grupo, aba: destino, ...(tipoDestino ? { tipo: tipoDestino } : {}) } : { tela: 'lista', grupo, aba: destino }, 'push');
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
  const [novo, setNovo] = useState<'busca' | Servidor | null>(() => !nova || !podeCriar ? null
    : nova.servidor && nova.servidor.vinculoId === nova.vinculo ? nova.servidor : !nova.vinculo ? 'busca' : null);
  /** Tipo da nova DTC escolhido pelo operador (ou na ficha), nunca o filtro da lista. */
  const [tipoNovo, setTipoNovo] = useState<TipoDtc>(nova?.tipo ?? 'DTC_IPAM');
  const [escolhendoTipo, setEscolhendoTipo] = useState(false);
  const botaoNovaDtc = useRef<HTMLButtonElement>(null);
  const [aberto, setAberto] = useState<DocumentoInicial | null>(documentoInicial && documentoInicial.id === docId ? documentoInicial : null);
  const ativa = useRef(true);
  const painelExclusao = useRef<HTMLElement | null>(null);
  const abrirId = useRef<string | null>(null);
  const podeEmitir = perfilPermiteAcao(papel, 'emitir');
  const abas = abasDoGrupo(grupo);
  const filaAba = colunaDaFila(aba);
  /** Filtro nas filas (fatia 5): só os itens carregados; a contagem das abas não muda. */
  const filtro = useFiltroLista(dados?.itens ?? [], (item) => [item.nome, item.matricula, item.autorNome,
    item.tipo === 'DOF' ? 'DOF' : ROTULOS_DTC[item.tipo], filaAba?.valor(item) ?? '', seloInelegivel(item) ?? ''].join(' '));
  /** Documento do endereço em procura nas listas (F5, Voltar, Avançar ou linha da ficha). */
  const procurando = useRef<string | null>(null);
  const [procura, setProcura] = useState(false);

  useEffect(() => {
    ativa.current = true;
    return () => { ativa.current = false; };
  }, []);
  useEffect(() => {
    if (exclusao) painelExclusao.current?.querySelector('textarea')?.focus();
  }, [exclusao]);
  // Rascunho criado pela cópia de uma emissão: a DOF precisa do rascunho completo para abrir o editor.
  useEffect(() => {
    if (aberto?.tipo !== 'DOF') return;
    let corrente = true;
    api.obterRascunhoDof(aberto.id).then((documento) => { if (corrente) setRascunho(documento); })
      .catch((erro: unknown) => { if (corrente) { setAberto(null); onErro(erro); } });
    return () => { corrente = false; };
  }, [aberto, onErro]);
  // Esc fecha o seletor do tipo da nova DTC e devolve o foco ao botão que o abriu (mesmo padrão do menu de ações).
  useEffect(() => {
    if (!escolhendoTipo) return;
    function tecla(evento: KeyboardEvent) {
      if (evento.key !== 'Escape') return;
      // Só com o foco no grupo ou no próprio botão: Esc em outro campo (filtro, select) mantém o comportamento nativo.
      const ativo = document.activeElement;
      if (!(ativo instanceof Element) || !(ativo === botaoNovaDtc.current || ativo.closest('#tipos-nova-dtc'))) return;
      setEscolhendoTipo(false);
      botaoNovaDtc.current?.focus();
    }
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [escolhendoTipo]);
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
    return () => { document.removeEventListener('click', fecharMenu); document.removeEventListener('keydown', tecla); };
  }, [menu]);
  useEffect(() => {
    if (selecionado || novo || aberto || docId || nova) return;
    let corrente = true;
    let sequencia = 0;
    async function atualizar() {
      const pedido = ++sequencia;
      try {
        const resultado = await api.listarDocumentos({ grupo, aba, tipo, pagina, ordem, direcao, limite: 50 });
        if (corrente && pedido === sequencia) { setDados(resultado); setFalha(null); }
      } catch (erro) {
        if (corrente && pedido === sequencia) { setFalha(falhaDaLista(erro, onErro)); setDados(null); }
      }
    }
    setDados(null); setFalha(null);
    void atualizar();
    const intervalo = window.setInterval(() => { if (document.visibilityState !== 'hidden') void atualizar(); }, 30000);
    window.addEventListener('sisdoc:alteracao', atualizar);
    window.addEventListener('focus', atualizar);
    return () => {
      corrente = false; window.clearInterval(intervalo);
      window.removeEventListener('sisdoc:alteracao', atualizar);
      window.removeEventListener('focus', atualizar);
    };
  }, [grupo, aba, tipo, pagina, ordem, direcao, versao, selecionado, novo, aberto, docId, nova, onErro]);

  // Documento do endereço sem o item na memória (F5, Voltar, Avançar ou linha da ficha): a lista do grupo é
  // consultada para achar o item e as ações que ela dá (matriz + regra de linha). Primeiro a aba da dica; sem dica,
  // as quatro abas, só a primeira página de cada uma.
  useEffect(() => {
    if (!docId || selecionado?.id === docId || aberto?.id === docId || procurando.current === docId) return;
    procurando.current = docId;
    setProcura(true);
    let corrente = true;
    const abasProcura: readonly AbaDocumentos[] = !dica ? ABAS_PROCURA : dica.aba === 'rascunhos' ? ['rascunhos', 'devolvidas'] : [dica.aba];
    async function procurar() {
      for (const abaProcura of abasProcura) {
        const lista = await api.listarDocumentos({ grupo, aba: abaProcura, ...(dica?.tipo ? { tipo: dica.tipo } : {}),
          pagina: 1, ordem: 'atualizadoEm', direcao: 'desc', limite: 50 });
        if (!corrente) return;
        const item = lista.itens.find((linha) => linha.id === docId);
        if (item) { await abrirItem(item, false); return; }
      }
      if (!corrente) return;
      setAvisoAbrir(DOCUMENTO_NAO_ACHADO);
      const abaLista = dica?.aba ?? aba;
      const tipoLista = dica?.tipo ?? tipo;
      onRota(grupo === 'DTC' ? { tela: 'lista', grupo, aba: abaLista, ...(tipoLista ? { tipo: tipoLista } : {}) }
        : { tela: 'lista', grupo, aba: abaLista }, 'replace');
    }
    procurar().catch((erro: unknown) => { if (corrente) onErro(erro); })
      .finally(() => {
        if (procurando.current === docId) procurando.current = null;
        if (ativa.current) setProcura(false);
      });
    return () => { corrente = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a procura roda uma vez por documento do endereço
  }, [docId]);

  // Endereço sem documento (Voltar ou Avançar para a lista): fecha o que estava aberto, já confirmado pela aplicação.
  useEffect(() => {
    if (docId || nova) return;
    // Abertura ainda pendente (F5 ou linha) não pode reabrir o documento por cima da lista quando a resposta chegar.
    abrirId.current = null;
    if (selecionado || aberto || rascunho) {
      setSelecionado(null); setRascunho(null); setAberto(null); onPendente(false); setVersao((v) => v + 1);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- só a troca de endereço fecha o documento
  }, [docId, nova]);

  // Nova DTC do endereço: escolher o servidor (sem vínculo) ou reabrir o editor do vínculo (F5 lê a ficha pelo UUID).
  const novaVinculo = nova?.vinculo;
  const novaPessoa = nova?.pessoaId;
  const novaTipo = nova?.tipo;
  const novaAtiva = Boolean(nova);
  /** Servidor já escolhido na tela (busca da nova DTC): o endereço que muda em seguida não o relê da ficha. */
  const novoAtual = useRef(novo);
  novoAtual.current = novo;
  useEffect(() => {
    if (!novaAtiva) { setNovo((atual) => atual === null ? atual : null); return; }
    if (!podeCriar) return;
    if (novaTipo) setTipoNovo(novaTipo);
    if (!novaVinculo) { setNovo('busca'); return; }
    if (nova?.servidor && nova.servidor.vinculoId === novaVinculo) { setNovo(nova.servidor); return; }
    const escolhido = novoAtual.current;
    if (escolhido && escolhido !== 'busca' && escolhido.vinculoId === novaVinculo) return;
    if (!novaPessoa) { setNovo('busca'); return; }
    let corrente = true;
    const pessoa = novaPessoa;
    api.fichaServidor(pessoa).then((ficha) => {
      if (!corrente) return;
      const matricula = ficha.matriculas.find((item) => item.vinculos.some((vinculo) => vinculo.id === novaVinculo));
      setNovo(matricula ? { pessoaId: pessoa, vinculoId: novaVinculo, nome: ficha.pessoa.nome, matricula: matricula.matricula } : 'busca');
    }).catch((erro: unknown) => { if (corrente) onErro(erro); });
    return () => { corrente = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- o servidor da memória só vale para o mesmo vínculo
  }, [novaAtiva, novaVinculo, novaPessoa, novaTipo, podeCriar, onErro]);

  /** Etapa do endereço, só para o documento do endereço. */
  const etapaDe = (id: string) => documento?.id === id ? documento.etapa : undefined;
  /** Endereço do item aberto: o conferido abre na revisão; os demais, no documento (fatia 6). */
  const rotaDoItem = (item: Item): Rota => item.situacao === 'conferidas' ? { tela: 'revisao', grupo, id: item.id }
    : grupo === 'DOF' ? { tela: 'documento', grupo, id: item.id } : { tela: 'documento', grupo, id: item.id };
  /** Rota da etapa do documento aberto (replaceState, sem remontar). */
  const rotaDaEtapa = (id: string, etapa: EtapaDof | EtapaDtc | null): Rota => grupo === 'DOF'
    ? { tela: 'documento', grupo, id, ...(etapa ? { etapa: etapa as EtapaDof } : {}) }
    : { tela: 'documento', grupo, id, ...(etapa ? { etapa: etapa as EtapaDtc } : {}) };

  function voltar(aviso?: string) {
    if (!confirmarSaida()) return;
    onPendente(false);
    pendencias.limpar(); setSelecionado(null); setRascunho(null); setNovo(null); setAberto(null); setVersao((v) => v + 1);
    if (aviso) setMensagem(aviso);
    onNavegar(aba, tipo);
  }
  function mudarPagina(destino: number) {
    if (!confirmarSaida()) return;
    setDados(null); setPagina(destino); setAvisoAbrir('');
  }
  async function abrir(item: Item) {
    if (abrindo || !confirmarSaida()) return;
    await abrirItem(item, true);
  }
  /** Abre o item com as ações da lista; `comRota` leva o endereço ao documento (pushState). */
  async function abrirItem(item: Item, comRota: boolean) {
    onLimpar(); setMenu(null); setExclusao(null); setAvisoAbrir(''); pendencias.limpar(); setFocarItem(comRota);
    if (item.tipo !== 'DOF' || item.situacao === 'conferidas') {
      setSelecionado(item);
      if (comRota) onRota(rotaDoItem(item), 'push');
      return;
    }
    abrirId.current = item.id; setAbrindo(true);
    try {
      const rascunhoDof = await api.obterRascunhoDof(item.id);
      if (ativa.current && abrirId.current === item.id) {
        setRascunho(rascunhoDof); setSelecionado(item);
        if (comRota) onRota(rotaDoItem(item), 'push');
      }
    } catch (erro) { if (ativa.current) onErro(erro); }
    finally { if (ativa.current) setAbrindo(false); }
  }
  if (novo === 'busca') return <BuscaServidor onSelecionar={(servidor) => {
    setNovo(servidor);
    // O endereço leva só o vínculo e o tipo; a pessoa (UUID) vai para o history.state, para o F5 reabrir o editor.
    onRota({ tela: 'nova', grupo: 'DTC', vinculo: servidor.vinculoId, tipo: tipoNovo }, 'replace', { pessoaNova: servidor.pessoaId });
  }} onRegistrarBusca={onRegistrarBusca} onErro={onErro} />;
  if (nova && !novo) return <EstadoConteudo tipo="carregando" texto="Abrindo a nova DTC..." />;
  if (docId && procura && !selecionado && !aberto) return <EstadoConteudo tipo="carregando" texto="Abrindo documento..." />;
  if (novo) return <div className="estudio-dof"><Editor tipo={tipoNovo} inicial={conteudoInicial(tipoNovo)}
    documento={null} servidor={novo} csrf={csrf} onSalvo={(documento) => {
      setNovo(null);
      setSelecionado({ id: documento.id, tipo: documento.tipo, pessoaId: documento.pessoaId, vinculoId: documento.vinculoId,
        nome: documento.nome, matricula: documento.matricula, numeroVinculo: documento.numeroVinculo, autorNome: documento.autorNome, revisao: documento.revisao,
        atualizadoEm: documento.atualizadoEm, situacao: 'rascunhos', somenteLeitura: false, conferenciaDof: null,
        encaminhamento: null, devolucao: null, conferencia: null, emissao: null,
        acoes: {
          editar: perfilPermiteAcao(papel, 'editar_rascunho'), conferir: perfilPermiteAcao(papel, 'conferir'), devolver: false,
          emitir: perfilPermiteAcao(papel, 'emitir'), retirarEncaminhamento: false,
        } });
      // Primeiro salvamento: o endereço da nova DTC vira o do documento, sem remontar a tela.
      onRota(rotaDaEtapa(documento.id, null), 'replace');
    }} onCancelar={voltar} onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} /></div>;
  if (aberto && aberto.tipo !== 'DOF') return <Documento id={aberto.id} tipo={aberto.tipo} focarTitulo
    etapaInicial={abaDaEtapaDtc(etapaDe(aberto.id) as EtapaDtc | undefined, aberto.tipo)}
    onEtapa={(abaEditor) => onRota(rotaDaEtapa(aberto.id, abaEditor ? etapaDaAbaDtc(abaEditor, aberto.tipo as TipoDtc) : null), 'replace')}
    csrf={csrf} papel={papel} onVoltar={voltar} onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} />;
  // Rascunho criado por "Copiar como rascunho": é do próprio usuário (a cópia exige criar_rascunho).
  if (aberto) return rascunho ? <CalculoDof pessoaId={rascunho.pessoaId} vinculoId={rascunho.vinculoId} focarTitulo
    nome={rascunho.nome} matricula={rascunho.matricula} admissao={rascunho.admissao} rascunhoInicial={rascunho}
    csrf={csrf} podeSalvar={perfilPermiteAcao(papel, 'editar_rascunho')} podeConferir={perfilPermiteAcao(papel, 'conferir')}
    podeEmitir={perfilPermiteAcao(papel, 'emitir')} onFechar={voltar}
    abaInicial={abaDaEtapaDof(etapaDe(aberto.id) as EtapaDof | undefined)}
    onAba={(abaEditor) => onRota(rotaDaEtapa(aberto.id, etapaDaAbaDof(abaEditor)), 'replace')}
    onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} confirmarSaida={confirmarSaida} />
    : <p role="status">Abrindo rascunho...</p>;
  if (selecionado?.tipo !== 'DOF' && selecionado) return <Documento id={selecionado.id} tipo={selecionado.tipo} focarTitulo={focarItem}
    csrf={csrf} papel={papel} acoes={selecionado.acoes} devolvida={selecionado.situacao === 'devolvidas'}
    emissaoItem={selecionado.emissao} onVoltar={voltar}
    etapaInicial={abaDaEtapaDtc(etapaDe(selecionado.id) as EtapaDtc | undefined, selecionado.tipo)}
    onEtapa={(abaEditor) => onRota(rotaDaEtapa(selecionado.id, abaEditor ? etapaDaAbaDtc(abaEditor, selecionado.tipo as TipoDtc) : null), 'replace')} onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} />;
  if (selecionado?.conferenciaDof) return <ConferidosDof documentoInicial={selecionado.conferenciaDof}
    onVoltarLista={voltar} csrf={csrf} podeDevolver={selecionado.acoes.devolver} podeEmitir={selecionado.acoes.emitir}
    modeloSemAprovacaoInicial={selecionado.emissao?.motivo === 'modelo_sem_aprovacao'}
    onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} confirmarSaida={confirmarSaida} />;
  if (selecionado && rascunho) return <CalculoDof pessoaId={rascunho.pessoaId} vinculoId={rascunho.vinculoId} focarTitulo={focarItem}
    nome={rascunho.nome} matricula={rascunho.matricula} admissao={rascunho.admissao} rascunhoInicial={rascunho}
    csrf={csrf} podeSalvar={!selecionado.somenteLeitura} somenteLeitura={selecionado.somenteLeitura}
    podeConferir={selecionado.acoes.conferir} podeEmitir={selecionado.acoes.emitir} podeDevolver={selecionado.acoes.devolver} onFechar={voltar}
    abaInicial={abaDaEtapaDof(etapaDe(selecionado.id) as EtapaDof | undefined)}
    onAba={(abaEditor) => onRota(rotaDaEtapa(selecionado.id, etapaDaAbaDof(abaEditor)), 'replace')}
    onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} confirmarSaida={confirmarSaida} />;

  const colunas: ReadonlyArray<readonly [ConsultaListaDocumentos['ordem'], string]> = [
    // Sem coluna "Situação": ela repetiria o nome da aba (glossário); a situação vem no selo da aba.
    ['nome', 'Servidor'], ['matricula', 'Matrícula'], ['autor', 'Autor'], ['atualizadoEm', 'Atualizado'],
  ];
  return <section className="painel" aria-labelledby="lista-documentos-titulo">
    <div className="ficha-cabecalho">
      <div><h2 id="lista-documentos-titulo">{grupo === 'DOF' ? 'DOFs' : 'DTCs'}</h2>
        <p className="subtitulo-lista">{grupo === 'DOF' ? NOME_DOF : 'IPAM, Comissionado e INSS'}</p></div>
      {podeCriar && <button type="button" ref={botaoNovaDtc} aria-expanded={grupo === 'DTC' ? escolhendoTipo : undefined}
        aria-controls={grupo === 'DTC' ? 'tipos-nova-dtc' : undefined} onClick={() => {
          if (grupo === 'DTC') { setEscolhendoTipo((atual) => !atual); return; }
          if (confirmarSaida()) onBuscarServidor();
        }}>{grupo === 'DOF' ? 'Nova DOF' : 'Nova DTC'}</button>}
    </div>
    {grupo === 'DTC' && podeCriar && escolhendoTipo && <div id="tipos-nova-dtc" className="acoes" role="group" aria-label="Tipo da nova DTC">
      {TIPOS_DTC.map((opcao) => <button key={opcao} type="button" className="secundario" onClick={() => {
        if (!confirmarSaida()) return;
        setTipoNovo(opcao); setEscolhendoTipo(false);
        onRota({ tela: 'nova', grupo: 'DTC', tipo: opcao }, 'push');
      }}>{ROTULOS_DTC[opcao]}</button>)}
    </div>}
    {grupo === 'DTC' && <label className="filtro-tipo-documento">Tipo de DTC
      <select value={tipo ?? ''} onChange={(e) => {
        const valor = e.target.value;
        onNavegar(aba, valor === 'DTC_IPAM' || valor === 'DTC_COMISSIONADO' || valor === 'DTC_INSS' ? valor : undefined);
      }}>
        <option value="">Todos os tipos</option><option value="DTC_IPAM">IPAM</option>
        <option value="DTC_COMISSIONADO">Comissionado</option><option value="DTC_INSS">INSS</option>
      </select>
    </label>}
    <nav className="abas-documentos" aria-label={`Situações de ${grupo === 'DOF' ? 'DOFs' : 'DTCs'}`}>
      {abas.map(([codigo, rotulo]) => <button key={codigo} type="button" className="secundario"
        aria-current={codigo === aba ? 'page' : undefined} onClick={() => onNavegar(codigo, tipo)}>
        {rotulo} <span className="contador-aba" aria-label={dados ? `${dados.contagens[codigo]} documentos` : 'Contagem indisponível'}>
          {dados ? dados.contagens[codigo] : '—'}
        </span>
      </button>)}
    </nav>
    <p className="selo-situacao">{SELOS_SITUACAO[aba]}</p>
    {mensagem && <p role="status" className="aviso sucesso">{mensagem}</p>}
    {avisoAbrir && <p role="status" className="aviso">{avisoAbrir}</p>}
    {abrindo && <p role="status">Abrindo documento...</p>}
    {exclusao && <section ref={painelExclusao} className="confirmacao-exclusao" aria-label={`Excluir documento de ${exclusao.nome}`}>
      <ExclusaoDocumento key={exclusao.id} inicialmenteAberto csrf={csrf} documentoId={exclusao.id} revisao={exclusao.revisao}
        descricao={`${exclusao.tipo} de ${exclusao.nome}`} onErro={onErro} onPendente={pendencias.parte('exclusao')} onConcluido={(resultado) => {
          setExclusao(null); setVersao((v) => v + 1);
          setMensagem(resultado.estado === 'concluido' ? 'Documento apagado; auditoria preservada.'
            : 'Solicitação registrada e pendente de remoção segura do PDF ou liberação de dependências.');
        }} />
      <button type="button" className="secundario" onClick={() => {
        if (confirmarSaida()) { setExclusao(null); pendencias.parte('exclusao')(false); }
      }}>Cancelar exclusão</button>
    </section>}
    {aba === 'conferidas' && podeEmitir && <EmissaoEmLote
        documentos={(dados?.itens ?? []).filter((item) => item.acoes.emitir)
          .map((item) => ({ ...item, inelegivel: seloInelegivel(item) }))}
        carregar={async (item) => {
          if (grupo === 'DOF') {
            const previa = await api.obterPreviaConferidaDof(item.id);
            return { documentoId: previa.documentoId, revisao: previa.revisao, provaFonte: previa.fonte.provaFonte,
              fonteElegivel: !previa.fonteSelecionadaAlterada, html: renderizarPreviaDof(previa) };
          }
          const previa = await api.previaDtc(item.id);
          return { documentoId: previa.documento.id, revisao: previa.documento.revisao, provaFonte: previa.fonte.provaFonte,
            fonteElegivel: previa.fonteSelecionadaAlterada === false,
            html: renderizarPreviaDtc({ documento: previa.documento, fonte: previa.fonte }) };
        }}
        emitir={(item, chave, provaFonte) => grupo === 'DOF'
          ? api.emitirDof(csrf, item.id, chave, { revisao: item.revisao, provaFonte })
          : api.emitirDtc(csrf, item.id, chave, { revisao: item.revisao, provaFonte })}
        onConcluido={() => setVersao((v) => v + 1)} onErro={onErro} onLimpar={onLimpar} onPendente={pendencias.parte('lote')} />}
    {falha !== null ? <EstadoConteudo tipo="erro" titulo="Não foi possível carregar os documentos." detalhe={falha} onTentarDeNovo={() => {
      onLimpar(); setVersao((v) => v + 1);
    }} /> : !dados ? <EstadoConteudo tipo="carregando" texto="Carregando documentos..." /> : <>
      {dados.itens.length > 0 && <FiltrosLista filtro={filtro} antesAlterar={confirmarSaida} />}
      {!dados.itens.length ? <EstadoConteudo tipo="vazio" texto="Nenhum documento nesta aba." acao={<>
        <button type="button" className="secundario" onClick={onBuscarServidor}>Buscar servidor</button>
        {pagina > 1 && <button type="button" className="secundario" onClick={() => mudarPagina(1)}>Primeira página</button>}
      </>} /> : <div className="tabela tabela-documentos"><table>
        <thead><tr>{colunas.map(([campo, rotulo]) => <Fragment key={campo}>
          {/* A coluna da fila fica antes de "Atualizado", junto das pessoas (fatia 5). */}
          {campo === 'atualizadoEm' && filaAba && <th scope="col">{filaAba.rotulo}</th>}<th scope="col"
          aria-sort={ordem === campo ? (direcao === 'asc' ? 'ascending' : 'descending') : 'none'}>
          <button type="button" className="secundario ordenar-coluna" onClick={() => {
            if (!confirmarSaida()) return;
            setDados(null);
            setOrdem(campo); setDirecao(ordem === campo ? (direcao === 'asc' ? 'desc' : 'asc') : 'asc');
            setPagina(1);
          }}>{rotulo}{ordem === campo && <span aria-hidden="true">{direcao === 'asc' ? ' ↑' : ' ↓'}</span>}</button>
        </th></Fragment>)}{podeExcluir && <th scope="col"><span className="sr-only">Ações</span></th>}</tr></thead>
        <tbody>{filtro.itens.map((item) => <tr key={item.id} className="linha-documento" onClick={() => void abrir(item)}>
          <td><button type="button" className="secundario abrir-documento" disabled={abrindo}
            onClick={(e) => { e.stopPropagation(); void abrir(item); }} aria-label={`Abrir ${item.tipo} de ${item.nome}`}>
            {item.nome}</button>{item.tipo !== 'DOF' && <small>{ROTULOS_DTC[item.tipo]}</small>}
            {seloInelegivel(item) && <span className="selo-inelegivel">{seloInelegivel(item)}</span>}</td>
          <td><span className="nowrap">{item.matricula}</span> · vínculo {item.numeroVinculo}</td><td>{item.autorNome}</td>
          {filaAba && <td>{filaAba.valor(item)}</td>}
          <td className="nowrap">{dataTabela(item.atualizadoEm)}</td>
          {podeExcluir && <td className="menu-acoes-documento" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="secundario" aria-label={`Ações de ${item.nome}`}
              aria-expanded={menu === item.id} aria-controls={`acoes-${item.id}`} onKeyDown={(e) => {
                if (e.key === 'Escape') { e.preventDefault(); setMenu(null); }
              }} onClick={() => setMenu(menu === item.id ? null : item.id)}>⋯</button>
            {menu === item.id && <div id={`acoes-${item.id}`} className="menu-documento">
              <button type="button" className="perigo" onClick={() => {
                if (confirmarSaida()) { setExclusao(item); setMenu(null); pendencias.limpar(); }
              }}>Excluir</button>
            </div>}
          </td>}
        </tr>)}</tbody>
      </table></div>}
      <div className="paginacao-documentos">
        {(dados.total > 0 || pagina > 1) && <Paginacao rotulo={`Páginas de ${grupo === 'DOF' ? 'DOFs' : 'DTCs'}`} indice={pagina - 1} tamanho={50}
          quantidade={dados.itens.length} total={dados.total} temProxima={pagina < dados.totalPaginas}
          onAnterior={() => mudarPagina(pagina - 1)} onProxima={() => mudarPagina(pagina + 1)} />}
      </div>
    </>}
  </section>;
}
