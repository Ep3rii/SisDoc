import { perfilPermiteAcao, type AbaDocumentos, type TipoDtc } from '@sisdoc/contratos';
import type { JSX } from 'react';
import type { EtapaDof, EtapaDtc, Rota } from '../aplicacao/rotas';
import { EstadoConteudo } from '../compartilhado/estado-conteudo';
import { NOME_DOF } from '../compartilhado/glossario';
import { AssistenteDof } from '../dof/assistente-dof';
import type { Papel } from '../dtc/contexto';
import { DtcAberta } from '../dtc/dtc-aberta';
import { abreNaRevisao } from '../revisao/comum';
import { FilaEmissao } from '../revisao/fila-emissao';
import { Revisao } from '../revisao/revisao';
import { propsEtapa, rotaDaEtapa } from './lista/abas-lista';
import { abrirItem, abrirNaRevisao, navegarLista, voltar, type ContextoLista } from './lista/acoes-lista';
import { PainelListaDocumentos } from './lista/painel-lista';
import { selecaoParaFila } from './lista/selecao-fila';
import {
  useCargaLista,
  useFocoExclusao,
  useMenuDocumento,
  useRascunhoAberto,
  useSelecaoPorPagina,
} from './lista/use-efeitos-lista';
import { useEstadoLista } from './lista/use-estado-lista';
import { useFechamentoPeloEndereco, useProcuraDocumento, useRotaDaRevisao } from './lista/use-procura-documento';

/** Documento a abrir direto ao entrar na lista (rascunho criado por "Copiar como rascunho"). */
export type DocumentoInicial = { tipo: 'DOF' | TipoDtc; id: string };
/**
 * Documento do endereço (`#/dofs/{id}`, `#/dtcs/{id}/revisao`; fatia 6): a lista acha o item e abre com as ações dele.
 * `revisao`: o endereço é o da tela de revisão (fatia 11).
 */
export type DocumentoRota = { id: string; etapa?: EtapaDof | EtapaDtc; revisao?: boolean };
/** Onde procurar o documento aberto pela ficha: a aba da situação e o tipo da DTC (só na memória da tela). */
export type DicaDocumento = { aba: AbaDocumentos; tipo?: TipoDtc };
export type PropsListaDocumentos = {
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

function CabecalhoListaDocumentos({ contexto }: { contexto: ContextoLista }): JSX.Element {
  const { grupo, papel, confirmarSaida, onBuscarServidor } = contexto.props;
  return (
    <div className="ficha-cabecalho">
      <div>
        <h2 id="lista-documentos-titulo">{grupo === 'DOF' ? 'DOFs' : 'DTCs'}</h2>
        <p className="subtitulo-lista">{grupo === 'DOF' ? NOME_DOF : 'IPAM, Comissionado e INSS'}</p>
      </div>
      {/* Fatia 12: o documento novo começa pela ficha do servidor ("Nova DTC ▾" pergunta o tipo e usa o vínculo da faixa);
        na lista, "Nova DOF" e "Nova DTC" levam direto à busca, sem uma escolha que se perderia no caminho. */}
      {perfilPermiteAcao(papel, 'criar_rascunho') && (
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
  );
}

// Os ramos da tela são funções de renderização, não componentes: o editor aberto (DOF ou DTC) continua filho direto
// da lista, na mesma posição da árvore, e não é remontado por um componente intermediário.

/** Fila de emissão e documento do endereço ainda em procura (ou cuja procura falhou). */
function telaDaFilaOuProcura(contexto: ContextoLista): JSX.Element | null {
  const { estado, props } = contexto;
  const { docId, procura, selecionado, aberto, falhaProcura } = estado;
  if (props.fila)
    return (
      <FilaEmissao
        grupo={props.grupo}
        ids={props.fila}
        csrf={props.csrf}
        onVoltar={() => navegarLista(contexto, 'conferidas', props.tipo)}
        onErro={props.onErro}
        onLimpar={props.onLimpar}
        onPendente={props.onPendente}
      />
    );
  if (docId && procura && !selecionado && !aberto)
    return <EstadoConteudo tipo="carregando" texto="Abrindo documento..." />;
  // Endereço de outro documento que o aberto (Voltar ou Avançar depois de "Emitir e abrir a próxima"): o aberto não
  // continua ativo, com as ações dele, sob o endereço e a trilha do outro enquanto este é procurado.
  if (!docId || !selecionado || selecionado.id === docId || aberto) return null;
  return falhaProcura === docId ? (
    <EstadoConteudo
      tipo="erro"
      titulo="Não foi possível abrir o documento."
      onTentarDeNovo={() => {
        props.onLimpar();
        estado.setTentativaProcura((atual) => atual + 1);
      }}
    />
  ) : (
    <EstadoConteudo tipo="carregando" texto="Abrindo documento..." />
  );
}

/** Propriedades comuns ao editor aberto sobre a lista (DOF ou DTC): voltar, etapa no endereço, erros e pendências. */
function propsDocumentoAberto(contexto: ContextoLista, id: string, focarTitulo: boolean) {
  const { props } = contexto;
  return {
    csrf: props.csrf,
    focarTitulo,
    onFechar: (aviso?: string) => voltar(contexto, aviso),
    onEtapa: (etapa: EtapaDof | EtapaDtc | null) => props.onRota(rotaDaEtapa(props.grupo, id, etapa), 'replace'),
    onErro: props.onErro,
    onLimpar: props.onLimpar,
    onPendente: props.onPendente,
    confirmarSaida: props.confirmarSaida,
  };
}

/** Documento aberto direto ao entrar (rascunho criado por "Copiar como rascunho"). */
function telaDocumentoAberto(contexto: ContextoLista): JSX.Element | null {
  const { estado, props } = contexto;
  const { aberto, rascunho } = estado;
  if (!aberto) return null;
  const comum = propsDocumentoAberto(contexto, aberto.id, true);
  // DTC (fatia 12): o assistente por etapas, com a etapa do endereço; a troca de etapa vai ao endereço por replaceState.
  if (aberto.tipo !== 'DOF')
    return (
      <DtcAberta
        id={aberto.id}
        tipo={aberto.tipo}
        {...propsEtapa<EtapaDtc>(props.documento, aberto.id)}
        papel={props.papel}
        {...comum}
      />
    );
  // Rascunho criado por "Copiar como rascunho": é do próprio usuário (a cópia exige criar_rascunho).
  if (!rascunho) return <p role="status">Abrindo rascunho...</p>;
  return (
    <AssistenteDof
      pessoaId={rascunho.pessoaId}
      vinculoId={rascunho.vinculoId}
      nome={rascunho.nome}
      matricula={rascunho.matricula}
      admissao={rascunho.admissao}
      rascunhoInicial={rascunho}
      podeSalvar={perfilPermiteAcao(props.papel, 'editar_rascunho')}
      podeConferir={perfilPermiteAcao(props.papel, 'conferir')}
      podeEmitir={perfilPermiteAcao(props.papel, 'emitir')}
      {...propsEtapa<EtapaDof>(props.documento, aberto.id)}
      {...comum}
    />
  );
}

/** Documento aberto pela lista ou pelo endereço: a revisão, a DTC ou o rascunho da DOF. */
function telaDocumentoSelecionado(contexto: ContextoLista): JSX.Element | null {
  const { estado, props } = contexto;
  const { selecionado, rascunho, focarItem } = estado;
  if (!selecionado) return null;
  // Tela de revisão (fatia 11; FR-015): conferido, encaminhado a quem não é o autor, ou o endereço da revisão.
  if ((props.documento?.revisao && props.documento.id === selecionado.id) || abreNaRevisao(selecionado))
    return (
      <Revisao
        key={selecionado.id}
        item={selecionado}
        grupo={props.grupo}
        csrf={props.csrf}
        papel={props.papel}
        emissaoAnterior={estado.emissaoAnterior}
        onAbrir={(item, anterior) => abrirNaRevisao(contexto, item, anterior)}
        onAbrirNoAssistente={(item) => {
          if (!props.confirmarSaida()) return;
          props.onPendente(false);
          void abrirItem(contexto, item, true);
        }}
        onVoltar={(aviso) => voltar(contexto, aviso)}
        onErro={props.onErro}
        onLimpar={props.onLimpar}
        onPendente={props.onPendente}
      />
    );
  const comum = propsDocumentoAberto(contexto, selecionado.id, focarItem);
  if (selecionado.tipo !== 'DOF')
    return (
      <DtcAberta
        key={selecionado.id}
        id={selecionado.id}
        tipo={selecionado.tipo}
        papel={props.papel}
        acoes={selecionado.acoes}
        devolvida={selecionado.situacao === 'devolvidas'}
        emissaoItem={selecionado.emissao}
        {...propsEtapa<EtapaDtc>(props.documento, selecionado.id)}
        {...comum}
      />
    );
  if (!rascunho) return null;
  return (
    <AssistenteDof
      pessoaId={rascunho.pessoaId}
      vinculoId={rascunho.vinculoId}
      nome={rascunho.nome}
      matricula={rascunho.matricula}
      admissao={rascunho.admissao}
      rascunhoInicial={rascunho}
      podeSalvar={!selecionado.somenteLeitura}
      somenteLeitura={selecionado.somenteLeitura}
      podeConferir={selecionado.acoes.conferir}
      podeEmitir={selecionado.acoes.emitir}
      {...propsEtapa<EtapaDof>(props.documento, selecionado.id)}
      {...comum}
    />
  );
}

export function ListaDocumentosTela(props: PropsListaDocumentos): JSX.Element {
  const estado = useEstadoLista(props);
  const contexto: ContextoLista = { estado, props };
  useFocoExclusao(estado);
  useRascunhoAberto(estado, props.onErro);
  useMenuDocumento(estado);
  useCargaLista(estado, props);
  useSelecaoPorPagina(estado, props);
  useProcuraDocumento(estado, props, (item, comRota, naRevisao) => abrirItem(contexto, item, comRota, naRevisao));
  useFechamentoPeloEndereco(estado, props.onPendente);
  useRotaDaRevisao(estado, props);

  const tela = telaDaFilaOuProcura(contexto) ?? telaDocumentoAberto(contexto) ?? telaDocumentoSelecionado(contexto);
  if (tela) return tela;
  // Botões pela matriz única (FR-035) e, por item, pelas flags `acoes` da API; nenhum papel fixo aqui.
  const selecao = selecaoParaFila(
    props.aba,
    perfilPermiteAcao(props.papel, 'emitir'),
    estado.dados,
    estado.filtro.itens,
    estado.selecaoFila,
  );
  return (
    <PainelListaDocumentos
      cabecalho={<CabecalhoListaDocumentos contexto={contexto} />}
      contexto={contexto}
      selecao={selecao}
      podeExcluir={perfilPermiteAcao(props.papel, 'administrar_documentos')}
    />
  );
}
