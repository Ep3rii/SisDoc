import type {
  AbaDocumentos,
  ConsultaListaDocumentos,
  ResultadoExclusaoDocumento,
  SituacaoEmissao,
  TipoDtc,
} from '@sisdoc/contratos';
import { api } from '../../infraestrutura/api';
import { abreNaRevisao, type ItemDocumento } from '../../revisao/comum';
import type { PropsListaDocumentos } from '../lista-documentos';
import { rotaDaLista, rotaDoItem } from './abas-lista';
import type { EstadoLista } from './use-estado-lista';

/** Estado e propriedades da renderização em que o gesto acontece. */
export type ContextoLista = { estado: EstadoLista; props: PropsListaDocumentos };

export function navegarLista({ props }: ContextoLista, destino: AbaDocumentos, tipoDestino?: TipoDtc): void {
  props.onRota(rotaDaLista(props.grupo, destino, tipoDestino), 'push');
}

/** Volta do documento aberto para a lista (com aviso, quando houver), depois de confirmar a saída. */
export function voltar(contexto: ContextoLista, aviso?: string): void {
  const { estado, props } = contexto;
  if (!props.confirmarSaida()) return;
  props.onPendente(false);
  estado.pendencias.limpar();
  estado.setSelecionado(null);
  estado.setRascunho(null);
  estado.setAberto(null);
  estado.setEmissaoAnterior(null);
  estado.setVersao((v) => v + 1);
  if (aviso) estado.setMensagem(aviso);
  navegarLista(contexto, props.aba, props.tipo);
}

export function mudarPagina({ estado, props }: ContextoLista, destino: number): void {
  if (!props.confirmarSaida()) return;
  estado.setDados(null);
  estado.setPagina(destino);
  estado.setAvisoAbrir('');
}

/** Ordena pela coluna; a mesma coluna inverte a direção. Volta à primeira página. */
export function ordenar({ estado, props }: ContextoLista, campo: ConsultaListaDocumentos['ordem']): void {
  if (!props.confirmarSaida()) return;
  estado.setDados(null);
  estado.setOrdem(campo);
  estado.setDirecao(estado.ordem === campo ? (estado.direcao === 'asc' ? 'desc' : 'asc') : 'asc');
  estado.setPagina(1);
}

/**
 * Abre o item com as ações da lista; `comRota` leva o endereço ao documento (pushState). `naRevisao`: o endereço já é o da
 * revisão (o item abre nela, sem ler o rascunho do assistente).
 */
export async function abrirItem(
  contexto: ContextoLista,
  item: ItemDocumento,
  comRota: boolean,
  naRevisao = false,
): Promise<void> {
  const { estado, props } = contexto;
  const { ativa, abrirId } = estado;
  props.onLimpar();
  estado.setMenu(null);
  estado.setExclusao(null);
  estado.setAvisoAbrir('');
  estado.pendencias.limpar();
  estado.setFocarItem(comRota);
  estado.setEmissaoAnterior(null);
  if (item.tipo !== 'DOF' || naRevisao || abreNaRevisao(item)) {
    estado.setSelecionado(item);
    if (comRota) props.onRota(rotaDoItem(props.grupo, item), 'push');
    return;
  }
  abrirId.current = item.id;
  estado.setAbrindo(true);
  try {
    const rascunhoDof = await api.obterRascunhoDof(item.id);
    if (!ativa.current || abrirId.current !== item.id) return;
    estado.setRascunho(rascunhoDof);
    estado.setSelecionado(item);
    if (comRota) props.onRota(rotaDoItem(props.grupo, item), 'push');
  } catch (erro) {
    if (ativa.current) props.onErro(erro);
  } finally {
    if (ativa.current) estado.setAbrindo(false);
  }
}

export async function abrir(contexto: ContextoLista, item: ItemDocumento): Promise<void> {
  if (contexto.estado.abrindo || !contexto.props.confirmarSaida()) return;
  await abrirItem(contexto, item, true);
}

/** "Abrir a próxima" (FR-019): o item seguinte abre direto na revisão, com a emissão anterior à vista. */
export function abrirNaRevisao(
  { estado, props }: ContextoLista,
  item: ItemDocumento,
  anterior: SituacaoEmissao | null,
): void {
  props.onLimpar();
  estado.pendencias.limpar();
  estado.setRascunho(null);
  estado.setSelecionado(item);
  estado.setEmissaoAnterior(anterior);
  props.onRota({ tela: 'revisao', grupo: props.grupo, id: item.id }, 'push');
}

/** Abre a fila com a seleção no history.state, só UUIDs (contracts/rotas-web.md §4), na ordem da tabela. */
export function revisarSelecionadas({ props }: ContextoLista, selecionadosFila: ItemDocumento[]): void {
  if (!selecionadosFila.length) return;
  props.onRota({ tela: 'lote', grupo: props.grupo }, 'push', { filaEmissao: selecionadosFila.map((item) => item.id) });
}

export function pedirExclusao({ estado, props }: ContextoLista, item: ItemDocumento): void {
  if (!props.confirmarSaida()) return;
  estado.setExclusao(item);
  estado.setMenu(null);
  estado.pendencias.limpar();
}

export function cancelarExclusao({ estado, props }: ContextoLista): void {
  if (!props.confirmarSaida()) return;
  estado.setExclusao(null);
  estado.pendencias.parte('exclusao')(false);
}

export function concluirExclusao({ estado }: ContextoLista, resultado: ResultadoExclusaoDocumento): void {
  estado.setExclusao(null);
  estado.setVersao((v) => v + 1);
  estado.setMensagem(
    resultado.estado === 'concluido'
      ? 'Documento apagado; auditoria preservada.'
      : 'Solicitação registrada e pendente de remoção segura do PDF ou liberação de dependências.',
  );
}
