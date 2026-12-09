import { nivelDof } from '@sisdoc/calculo';
import {
  aplicarAjustesCadastro,
  ROTULOS_DTC,
  type AbaDocumentos,
  type ListaDocumentos,
  type SituacaoEmissao,
  type TipoDtc,
} from '@sisdoc/contratos';
import { renderizarPreviaDof, renderizarPreviaDtc } from '@sisdoc/templates';
import { api, ErroApi } from '../infraestrutura/api';

/** Item das listas de documentos: as ações vêm das flags da API (matriz + regra de linha), nunca de papel fixo aqui. */
export type ItemDocumento = ListaDocumentos['itens'][number];
export type GrupoDocumento = 'DOF' | 'DTC';

/** Sigla do tipo na revisão e na fila (a lista de DTCs reúne IPAM, Comissionado e INSS). */
export const rotuloTipo = (tipo: 'DOF' | TipoDtc) => (tipo === 'DOF' ? 'DOF' : ROTULOS_DTC[tipo]);
export const grupoDoTipo = (tipo: 'DOF' | TipoDtc): GrupoDocumento => (tipo === 'DOF' ? 'DOF' : 'DTC');

/** Data civil dd/mm/aaaa no fuso da instalação. */
export function dataCivil(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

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
    const lista = await api.listarDocumentos({
      grupo,
      aba,
      ...(tipo ? { tipo } : {}),
      pagina: 1,
      ordem: 'atualizadoEm',
      direcao: 'desc',
      limite: 50,
    });
    const item = lista.itens.find((linha) => linha.id === id);
    if (item) return item;
  }
  return null;
}

/** Prévia legível do documento e o que a decisão precisa: prova da fonte, prova da verificação, alertas e pendências. */
export type PreviaRevisao = {
  documentoId: string;
  revisao: number;
  html: string;
  provaFonte: string;
  /** Prova da verificação de pendências (DOF em rascunho), exigida para conferir e para a emissão direta. */
  provaRelatorio: string | null;
  fonteAlterada: boolean;
  avisos: string[];
  pendencias: string[];
};

/**
 * Carrega a prévia da revisão. DOF conferida: `GET /documentos/:id/dados-previa-conferida`. DOF em rascunho: o rascunho,
 * a fonte (`dados-previa`) e a pré-conferência vinculada a ela (só para quem confere ou emite). DTC: a prévia da DTC.
 * A revisão devolvida precisa ser a do item: outra revisão é conflito (409), e a tela recarrega o documento.
 */
export async function carregarPrevia(item: ItemDocumento, verificar: boolean): Promise<PreviaRevisao> {
  const conflito = () =>
    new ErroApi(409, 'O documento mudou desde que a lista foi carregada. A revisão foi recarregada.');
  if (item.tipo !== 'DOF') {
    const previa = await api.previaDtc(item.id);
    if (previa.documento.id !== item.id || previa.documento.revisao !== item.revisao) throw conflito();
    return {
      documentoId: item.id,
      revisao: item.revisao,
      html: renderizarPreviaDtc({ documento: previa.documento, fonte: previa.fonte }),
      // Na DTC conferida, a fonte que não pôde ser comparada (null) também bloqueia a emissão (menos risco).
      provaFonte: previa.fonte.provaFonte,
      provaRelatorio: null,
      fonteAlterada:
        item.situacao === 'conferidas'
          ? previa.fonteSelecionadaAlterada !== false
          : previa.fonteSelecionadaAlterada === true,
      avisos: previa.documento.resultado.avisos.map((aviso) => aviso.mensagem),
      pendencias: previa.documento.pendencias,
    };
  }
  if (item.situacao === 'conferidas') {
    const previa = await api.obterPreviaConferidaDof(item.id);
    if (previa.documentoId !== item.id || previa.revisao !== item.revisao) throw conflito();
    return {
      documentoId: item.id,
      revisao: item.revisao,
      html: renderizarPreviaDof(previa),
      provaFonte: previa.fonte.provaFonte,
      provaRelatorio: null,
      fonteAlterada: previa.fonteSelecionadaAlterada,
      avisos: previa.resultado.avisos.map((aviso) => aviso.mensagem),
      pendencias: [],
    };
  }
  const rascunho = await api.obterRascunhoDof(item.id);
  const fonte = await api.obterPreviaDof(item.id);
  if (
    rascunho.id !== item.id ||
    rascunho.revisao !== item.revisao ||
    fonte.documentoId !== item.id ||
    fonte.revisao !== item.revisao
  ) {
    throw conflito();
  }
  const relatorio = verificar ? await api.verificarPreconferenciaDof(item.id, fonte.provaFonte) : null;
  if (relatorio && (relatorio.documentoId !== item.id || relatorio.revisao !== item.revisao)) throw conflito();
  const { documentoId: _documento, revisao: _revisao, provaFonte, ...dadosFonte } = fonte;
  // Os ajustes desta declaração (gravados no rascunho) valem na prévia, como no assistente.
  const comAjustes = aplicarAjustesCadastro(dadosFonte, rascunho.entrada.ajustesCadastro);
  const nivel = nivelDof(comAjustes.referencia ?? '');
  const ajustada =
    rascunho.entrada.ajustesCadastro?.referencia !== undefined
      ? { ...comAjustes, nivel: nivel.nivel || null, avisoNivel: nivel.avisos.join(' ') || null }
      : comAjustes;
  return {
    documentoId: item.id,
    revisao: item.revisao,
    provaFonte,
    html: renderizarPreviaDof({
      nome: rascunho.nome,
      matricula: rascunho.matricula,
      revisao: rascunho.revisao,
      resultado: rascunho.resultado,
      blocos: rascunho.blocos,
      processo: rascunho.processo,
      fonte: ajustada,
    }),
    provaRelatorio: relatorio?.provaRelatorio ?? null,
    fonteAlterada: false,
    avisos: [
      ...rascunho.resultado.avisos.map((aviso) => aviso.mensagem),
      ...(relatorio?.avisos ?? []).map((aviso) => aviso.mensagem),
    ],
    pendencias: (relatorio?.bloqueios ?? []).map((bloqueio) => bloqueio.mensagem),
  };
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
