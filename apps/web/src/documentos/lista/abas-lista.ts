import type { AbaDocumentos, ConsultaListaDocumentos, TipoDtc } from '@sisdoc/contratos';
import type { EtapaDof, EtapaDtc, Rota } from '../../aplicacao/rotas';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { SELOS_INELEGIBILIDADE } from '../../compartilhado/glossario';
import { abreNaRevisao, rotuloTipo, type GrupoDocumento, type ItemDocumento } from '../../revisao/comum';
import type { DicaDocumento, DocumentoRota } from '../lista-documentos';

/** Desde a fatia 3 a DTC também tem encaminhamento: as duas listas têm as mesmas abas. */
export const ABAS_DOCUMENTOS: ReadonlyArray<readonly [AbaDocumentos, string]> = [
  ['rascunhos', 'Rascunhos'],
  ['encaminhadas', 'Encaminhadas'],
  ['devolvidas', 'Devolvidas'],
  ['conferidas', 'Conferidas'],
];

const ABAS_PROCURA: readonly AbaDocumentos[] = ['rascunhos', 'devolvidas', 'encaminhadas', 'conferidas'];

/**
 * Onde procurar o documento do endereço: a aba da dica (o rascunho devolvido fica em Devolvidas, procurada quando não
 * está em Rascunhos); sem dica (F5), as quatro abas.
 */
export function abasDeProcura(dica: DicaDocumento | undefined): readonly AbaDocumentos[] {
  if (!dica) return ABAS_PROCURA;
  return dica.aba === 'rascunhos' ? ['rascunhos', 'devolvidas'] : [dica.aba];
}

/** Selo do item inelegível para emissão (fatia 5; FR-017): o item continua na lista e na seleção, bloqueado, com o motivo. */
export const seloInelegivel = (item: ItemDocumento): string | null =>
  item.emissao && !item.emissao.elegivel && item.emissao.motivo ? SELOS_INELEGIBILIDADE[item.emissao.motivo] : null;

export type ColunaDaFila = { rotulo: string; valor: (item: ItemDocumento) => string };

/** Coluna própria da fila (fatia 5; US3 cena 4): quem devolveu e quando; a quem foi encaminhada e desde quando. */
export function colunaDaFila(aba: AbaDocumentos): ColunaDaFila | null {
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

/** Colunas ordenáveis. Sem coluna "Situação": ela repetiria o nome da aba (glossário); a situação vem no selo da aba. */
export const COLUNAS_ORDENAVEIS: ReadonlyArray<readonly [ConsultaListaDocumentos['ordem'], string]> = [
  ['nome', 'Servidor'],
  ['matricula', 'Matrícula'],
  ['autor', 'Autor'],
  ['atualizadoEm', 'Atualizado'],
];

/** Texto em que o filtro das filas procura (fatia 5): só os itens carregados; a contagem das abas não muda. */
export function textoFiltroItem(item: ItemDocumento, filaAba: ColunaDaFila | null): string {
  return [
    item.nome,
    item.matricula,
    item.autorNome,
    rotuloTipo(item.tipo),
    filaAba?.valor(item) ?? '',
    seloInelegivel(item) ?? '',
  ].join(' ');
}

/** Endereço da lista; só a lista de DTCs tem o tipo. */
export function rotaDaLista(grupo: GrupoDocumento, aba: AbaDocumentos, tipo?: TipoDtc): Rota {
  return grupo === 'DTC' ? { tela: 'lista', grupo, aba, ...(tipo ? { tipo } : {}) } : { tela: 'lista', grupo, aba };
}

/**
 * Endereço do item aberto (fatias 6 e 11): o conferido e o encaminhado a quem não é o autor abrem na revisão; os demais,
 * no documento (assistente).
 */
export function rotaDoItem(grupo: GrupoDocumento, item: ItemDocumento): Rota {
  if (abreNaRevisao(item)) return { tela: 'revisao', grupo, id: item.id };
  return grupo === 'DOF' ? { tela: 'documento', grupo, id: item.id } : { tela: 'documento', grupo, id: item.id };
}

/** Rota da etapa do documento aberto (replaceState, sem remontar). */
export function rotaDaEtapa(grupo: GrupoDocumento, id: string, etapa: EtapaDof | EtapaDtc | null): Rota {
  return grupo === 'DOF'
    ? { tela: 'documento', grupo, id, ...(etapa ? { etapa: etapa as EtapaDof } : {}) }
    : { tela: 'documento', grupo, id, ...(etapa ? { etapa: etapa as EtapaDtc } : {}) };
}

/** Etapa do endereço, só para o documento do endereço; ausente nos demais. */
export function propsEtapa<E extends EtapaDof | EtapaDtc>(
  documento: DocumentoRota | undefined,
  id: string,
): { etapaInicial?: E } {
  const etapa = documento?.id === id ? documento.etapa : undefined;
  return etapa ? { etapaInicial: etapa as E } : {};
}
