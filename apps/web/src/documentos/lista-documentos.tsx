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
type Props = {
  grupo: 'DOF' | 'DTC'; aba: AbaDocumentos; tipo?: TipoDtc; csrf: string; papel: Papel;
  /** Nova DTC aberta da ficha: servidor e tipo escolhidos lá, sem depender do filtro. */
  servidorInicial?: Servidor; tipoInicial?: TipoDtc;
  documentoInicial?: DocumentoInicial;
  /**
   * Documento a abrir quando a lista carregar (linha de "Documentos deste servidor", fatia 5): aberto com as ações
   * que a lista dá ao item. O rascunho devolvido fica na aba Devolvidas, procurada quando não está em Rascunhos.
   */
  abrirAoCarregar?: string;
  onNavegar: (aba: AbaDocumentos, tipo?: TipoDtc) => void;
  onBuscarServidor: () => void;
  onRegistrarBusca: (buscar: ((consulta: Consulta) => void) | null) => void;
  onErro: (erro: unknown) => void; onLimpar: () => void;
  onPendente: (valor: boolean) => void; confirmarSaida: () => boolean;
};

export function ListaDocumentosTela({ grupo, aba, tipo, csrf, papel, servidorInicial, tipoInicial, documentoInicial, abrirAoCarregar, onNavegar,
  onBuscarServidor, onRegistrarBusca, onErro, onLimpar, onPendente, confirmarSaida }: Props) {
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
  const [menu, setMenu] = useState<string | null>(null);
  const [exclusao, setExclusao] = useState<Item | null>(null);
  const [mensagem, setMensagem] = useState('');
  /** Documento pedido pela ficha e não achado: aviso neutro, nunca na cor de sucesso. */
  const [avisoAbrir, setAvisoAbrir] = useState('');
  // Botões pela matriz única (FR-035) e, por item, pelas flags `acoes` da API; nenhum papel fixo aqui.
  const podeCriar = perfilPermiteAcao(papel, 'criar_rascunho');
  const podeExcluir = perfilPermiteAcao(papel, 'administrar_documentos');
  const [novo, setNovo] = useState<'busca' | Servidor | null>(servidorInicial && podeCriar ? servidorInicial : null);
  /** Tipo da nova DTC escolhido pelo operador (ou na ficha), nunca o filtro da lista. */
  const [tipoNovo, setTipoNovo] = useState<TipoDtc>(tipoInicial ?? 'DTC_IPAM');
  const [escolhendoTipo, setEscolhendoTipo] = useState(false);
  const botaoNovaDtc = useRef<HTMLButtonElement>(null);
  const [aberto, setAberto] = useState<DocumentoInicial | null>(documentoInicial ?? null);
  const ativa = useRef(true);
  const painelExclusao = useRef<HTMLElement | null>(null);
  const abrirId = useRef<string | null>(null);
  const podeEmitir = perfilPermiteAcao(papel, 'emitir');
  const abas = abasDoGrupo(grupo);
  const filaAba = colunaDaFila(aba);
  /** Filtro nas filas (fatia 5): só os itens carregados; a contagem das abas não muda. */
  const filtro = useFiltroLista(dados?.itens ?? [], (item) => [item.nome, item.matricula, item.autorNome,
    item.tipo === 'DOF' ? 'DOF' : ROTULOS_DTC[item.tipo], filaAba?.valor(item) ?? '', seloInelegivel(item) ?? ''].join(' '));
  const pendenteAbrir = useRef(abrirAoCarregar ?? null);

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
    if (selecionado || novo || aberto) return;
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
  }, [grupo, aba, tipo, pagina, ordem, direcao, versao, selecionado, novo, aberto, onErro]);

  // Abre o documento pedido pela ficha assim que a página chega (uma vez); procura em Devolvidas o rascunho devolvido.
  useEffect(() => {
    const alvo = pendenteAbrir.current;
    if (!alvo || !dados) return;
    pendenteAbrir.current = null;
    const achado = dados.itens.find((item) => item.id === alvo);
    if (achado) { void abrir(achado); return; }
    if (aba !== 'rascunhos') { setAvisoAbrir(DOCUMENTO_NAO_ACHADO); return; }
    void api.listarDocumentos({ grupo, aba: 'devolvidas', tipo, pagina: 1, ordem: 'atualizadoEm', direcao: 'desc', limite: 50 })
      .then((devolvidas) => {
        const item = devolvidas.itens.find((linha) => linha.id === alvo);
        if (!ativa.current) return;
        if (item) void abrir(item);
        else setAvisoAbrir(DOCUMENTO_NAO_ACHADO);
      }).catch((erro: unknown) => { if (ativa.current) onErro(erro); });
  });

  function voltar(aviso?: string) {
    if (!confirmarSaida()) return;
    pendencias.limpar(); setSelecionado(null); setRascunho(null); setNovo(null); setAberto(null); setVersao((v) => v + 1);
    if (aviso) setMensagem(aviso);
  }
  function mudarPagina(destino: number) {
    if (!confirmarSaida()) return;
    setDados(null); setPagina(destino); setAvisoAbrir('');
  }
  async function abrir(item: Item) {
    if (abrindo || !confirmarSaida()) return;
    onLimpar(); setMenu(null); setExclusao(null); setAvisoAbrir(''); pendencias.limpar();
    if (item.tipo !== 'DOF' || item.situacao === 'conferidas') { setSelecionado(item); return; }
    abrirId.current = item.id; setAbrindo(true);
    try {
      const documento = await api.obterRascunhoDof(item.id);
      if (ativa.current && abrirId.current === item.id) { setRascunho(documento); setSelecionado(item); }
    } catch (erro) { if (ativa.current) onErro(erro); }
    finally { if (ativa.current) setAbrindo(false); }
  }
  if (novo === 'busca') return <BuscaServidor onSelecionar={setNovo} onRegistrarBusca={onRegistrarBusca} onErro={onErro} />;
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
    }} onCancelar={voltar} onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} /></div>;
  if (aberto && aberto.tipo !== 'DOF') return <Documento id={aberto.id} tipo={aberto.tipo} focarTitulo
    csrf={csrf} papel={papel} onVoltar={voltar} onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} />;
  // Rascunho criado por "Copiar como rascunho": é do próprio usuário (a cópia exige criar_rascunho).
  if (aberto) return rascunho ? <CalculoDof pessoaId={rascunho.pessoaId} vinculoId={rascunho.vinculoId} focarTitulo
    nome={rascunho.nome} matricula={rascunho.matricula} admissao={rascunho.admissao} rascunhoInicial={rascunho}
    csrf={csrf} podeSalvar={perfilPermiteAcao(papel, 'editar_rascunho')} podeConferir={perfilPermiteAcao(papel, 'conferir')}
    podeEmitir={perfilPermiteAcao(papel, 'emitir')} onFechar={voltar}
    onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} confirmarSaida={confirmarSaida} />
    : <p role="status">Abrindo rascunho...</p>;
  if (selecionado?.tipo !== 'DOF' && selecionado) return <Documento id={selecionado.id} tipo={selecionado.tipo}
    csrf={csrf} papel={papel} acoes={selecionado.acoes} devolvida={selecionado.situacao === 'devolvidas'}
    emissaoItem={selecionado.emissao} onVoltar={voltar} onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} />;
  if (selecionado?.conferenciaDof) return <ConferidosDof documentoInicial={selecionado.conferenciaDof}
    onVoltarLista={voltar} csrf={csrf} podeDevolver={selecionado.acoes.devolver} podeEmitir={selecionado.acoes.emitir}
    modeloSemAprovacaoInicial={selecionado.emissao?.motivo === 'modelo_sem_aprovacao'}
    onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} confirmarSaida={confirmarSaida} />;
  if (selecionado && rascunho) return <CalculoDof pessoaId={rascunho.pessoaId} vinculoId={rascunho.vinculoId}
    nome={rascunho.nome} matricula={rascunho.matricula} admissao={rascunho.admissao} rascunhoInicial={rascunho}
    csrf={csrf} podeSalvar={!selecionado.somenteLeitura} somenteLeitura={selecionado.somenteLeitura}
    podeConferir={selecionado.acoes.conferir} podeEmitir={selecionado.acoes.emitir} podeDevolver={selecionado.acoes.devolver} onFechar={voltar}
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
        setTipoNovo(opcao); setEscolhendoTipo(false); setNovo('busca');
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
