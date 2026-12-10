import {
  ROTULOS_DTC,
  type AbaDocumentos,
  type ConsultaListaDocumentos,
  type ListaDocumentos,
  type SituacaoEmissao,
  type TipoDtc,
} from '@sisdoc/contratos';
import type { OpcoesComMotivo } from '../compartilhado/dialogo-confirmacao';
import { dataCivil } from '../documentos/texto-conferencia';
import { api, ErroApi } from '../infraestrutura/api';
import type { PreviaRevisao } from './previa-revisao';

/** Item das listas de documentos: as ações vêm das flags da API (matriz + regra de linha), nunca de papel fixo aqui. */
export type ItemDocumento = ListaDocumentos['itens'][number];
export type GrupoDocumento = 'DOF' | 'DTC';

/** Sigla do tipo na revisão e na fila (a lista de DTCs reúne IPAM, Comissionado e INSS). */
export const rotuloTipo = (tipo: 'DOF' | TipoDtc): string => (tipo === 'DOF' ? 'DOF' : ROTULOS_DTC[tipo]);

/** Conferência vigente do item, em texto literal (FR-015b): quem conferiu e quando. */
export function textoConferenciaItem(item: ItemDocumento): string | null {
  if (!item.conferencia) return null;
  return item.conferencia.peloAutor
    ? `Conferida pelo autor em ${dataCivil(item.conferencia.conferidoEm)}`
    : `Conferida por ${item.conferencia.conferidoPorNome} em ${dataCivil(item.conferencia.conferidoEm)}`;
}

/**
 * O documento abre na revisão (fatia 11; FR-015): conferido; encaminhado a quem não é o autor (o destinatário confere,
 * devolve ou emite; o admin só consulta); ou qualquer item cujo endereço já é o da revisão. O autor do encaminhado e
 * quem edita o rascunho continuam no assistente.
 */
export function abreNaRevisao(item: ItemDocumento): boolean {
  return (
    item.situacao === 'conferidas' ||
    (item.situacao === 'encaminhadas' && !item.acoes.retirarEncaminhamento && !item.acoes.editar)
  );
}

/** Primeira página de uma aba, na ordem padrão das listas (mais recentes primeiro, 50 por página). */
export function primeiraPaginaDaAba(
  grupo: GrupoDocumento,
  aba: AbaDocumentos,
  tipo?: TipoDtc,
): ConsultaListaDocumentos {
  return { grupo, aba, ...(tipo ? { tipo } : {}), pagina: 1, ordem: 'atualizadoEm', direcao: 'desc', limite: 50 };
}

/**
 * Procura o item nas listas do grupo (sem endpoint novo; contracts/listas-documentos.md §3): primeiro a aba dada, depois as
 * demais, só a primeira página de cada uma. `null` quando o documento saiu das listas desta sessão (emitido, por exemplo).
 */
export async function procurarItem(
  grupo: GrupoDocumento,
  id: string,
  primeira?: AbaDocumentos,
  tipo?: TipoDtc,
): Promise<ItemDocumento | null> {
  const abas: AbaDocumentos[] = ['rascunhos', 'encaminhadas', 'devolvidas', 'conferidas'];
  const ordem = primeira ? [primeira, ...abas.filter((aba) => aba !== primeira)] : abas;
  for (const aba of ordem) {
    const lista = await api.listarDocumentos(primeiraPaginaDaAba(grupo, aba, tipo));
    const item = lista.itens.find((linha) => linha.id === id);
    if (item) return item;
  }
  return null;
}

/**
 * Conferência do documento com a prova da fonte (e, na DOF, a da verificação de pendências). A resposta precisa ser a do
 * mesmo documento, já na revisão seguinte.
 */
export async function conferirDocumento(csrf: string, item: ItemDocumento, previa: PreviaRevisao): Promise<void> {
  const resposta =
    item.tipo === 'DOF'
      ? await api.conferirDof(csrf, item.id, {
          revisao: item.revisao,
          provaFonte: previa.provaFonte,
          provaRelatorio: previa.provaRelatorio ?? '',
          confirmar: true,
        })
      : await api.conferirDtc(csrf, item.id, {
          revisao: item.revisao,
          provaFonte: previa.provaFonte,
          confirmar: true,
        });
  if (resposta.documentoId !== item.id || resposta.revisao !== item.revisao + 1) {
    throw new ErroApi(0, 'Não foi possível confirmar a conferência. Consulte as listas antes de tentar novamente.');
  }
}

/**
 * Emissão de um documento, com a sua `Idempotency-Key` (contracts/permissoes-e-emissao.md §3-§4). Conferido: revisão e
 * prova da fonte. Rascunho (emissão direta do destinatário ou do autor): também a confirmação da revisão e, na DOF, a
 * prova da verificação de pendências.
 */
export async function emitirDocumento(
  csrf: string,
  item: ItemDocumento,
  previa: PreviaRevisao,
  chave: string,
): Promise<SituacaoEmissao> {
  const direta = item.situacao !== 'conferidas';
  const situacao =
    item.tipo === 'DOF'
      ? await api.emitirDof(csrf, item.id, chave, {
          revisao: item.revisao,
          provaFonte: previa.provaFonte,
          ...(direta ? { provaRelatorio: previa.provaRelatorio ?? '', revisaoConfirmada: true as const } : {}),
        })
      : await api.emitirDtc(csrf, item.id, chave, {
          revisao: item.revisao,
          provaFonte: previa.provaFonte,
          ...(direta ? { revisaoConfirmada: true as const } : {}),
        });
  if (situacao.documentoId !== item.id || situacao.status !== 'emitido') {
    throw new ErroApi(
      0,
      'A resposta não confirmou a emissão deste documento. Consulte Documentos emitidos antes de repetir.',
    );
  }
  return situacao;
}

/**
 * Devolução ao autor, pela situação: o encaminhado volta pelo destinatário; o conferido volta a rascunho. Sempre com o
 * motivo, digitado no diálogo (US3 cena 2).
 */
export async function devolverDocumento(csrf: string, item: ItemDocumento, motivo: string): Promise<void> {
  const dados = { revisao: item.revisao, motivo };
  const resposta =
    item.tipo === 'DOF'
      ? item.situacao === 'conferidas'
        ? await api.devolverConferidoDof(csrf, item.id, dados)
        : await api.devolverRascunhoDof(csrf, item.id, dados)
      : item.situacao === 'conferidas'
        ? await api.devolverDtc(csrf, item.id, dados)
        : { documentoId: (await api.devolverEncaminhamentoDtc(csrf, item.id, dados)).id };
  if (resposta.documentoId !== item.id)
    throw new ErroApi(0, 'Não foi possível confirmar a devolução. Consulte as listas antes de tentar novamente.');
}

/**
 * Diálogo da devolução ao autor, o mesmo na revisão e na fila: o conferido volta como rascunho; o encaminhado, para
 * ajustes. `motivoInicial` é o de uma devolução que falhou, para não ser digitado de novo.
 */
export function opcoesDevolucao(
  item: ItemDocumento,
  rotulo: string,
  conferida: boolean,
  motivoInicial: string,
): OpcoesComMotivo {
  return {
    titulo: 'Devolver ao autor',
    rotuloAcao: 'Devolver ao autor',
    descricao: conferida
      ? `A ${rotulo} volta ao autor como rascunho, com o motivo. A conferência anterior fica preservada no registro.`
      : `A ${rotulo} volta ao autor para ajustes, com o motivo. Ela continua não conferida.`,
    resumo: [
      ['Documento', rotulo],
      ['Servidor', item.nome],
      ['Autor', item.autorNome],
    ],
    motivo: { rotulo: 'Motivo da devolução', inicial: motivoInicial },
  };
}

/** Chave de idempotência nova (uma por documento e revisão; repetida na nova tentativa do mesmo pedido). */
export function novaChave(): string {
  if (!globalThis.crypto?.randomUUID) throw new ErroApi(0, 'Não foi possível gerar uma chave segura para a emissão.');
  return globalThis.crypto.randomUUID();
}

/**
 * Recusa temporária (409) enquanto a sincronização segura a fonte: nada mudou no documento, e a mesma solicitação pode
 * ser repetida em seguida.
 */
export function conflitoTransitorio(erro: unknown): boolean {
  return erro instanceof ErroApi && erro.status === 409 && erro.message.startsWith('A fonte está sendo atualizada');
}

/** Conflito de revisão ou de situação (409), que não seja a recusa por modelo sem aprovação. */
export function ehConflito(erro: unknown): boolean {
  return erro instanceof ErroApi && erro.status === 409 && !erro.message.startsWith('Emissão operacional bloqueada');
}
