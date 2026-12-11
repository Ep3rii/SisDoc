import { nivelDof } from '@sisdoc/calculo';
import { aplicarAjustesCadastro, type DadosFontePreviaDof } from '@sisdoc/contratos';
import { renderizarPreviaDof, renderizarPreviaDtc } from '@sisdoc/templates';
import { api, ErroApi } from '../infraestrutura/api';
import type { ItemDocumento } from '../documentos/item-documento';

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

/** A prévia carregada é a do item na revisão à vista (outro documento ou outra revisão ainda não vale). */
export function previaDoItem(previa: PreviaRevisao | null, item: ItemDocumento): previa is PreviaRevisao {
  return previa !== null && previa.documentoId === item.id && previa.revisao === item.revisao;
}

const conflitoDePrevia = (): ErroApi =>
  new ErroApi(409, 'O documento mudou desde que a lista foi carregada. A revisão foi recarregada.');

/** A fonte da prévia sem a identificação do pedido (documento, revisão e prova), na mesma ordem dos demais campos. */
function fonteSemIdentificacao(
  fonte: DadosFontePreviaDof,
): Omit<DadosFontePreviaDof, 'documentoId' | 'revisao' | 'provaFonte'> {
  const copia: Partial<DadosFontePreviaDof> = { ...fonte };
  delete copia.documentoId;
  delete copia.revisao;
  delete copia.provaFonte;
  return copia as Omit<DadosFontePreviaDof, 'documentoId' | 'revisao' | 'provaFonte'>;
}

async function carregarPreviaDtc(item: ItemDocumento): Promise<PreviaRevisao> {
  const previa = await api.previaDtc(item.id);
  if (previa.documento.id !== item.id || previa.documento.revisao !== item.revisao) throw conflitoDePrevia();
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

async function carregarPreviaDofConferida(item: ItemDocumento): Promise<PreviaRevisao> {
  const previa = await api.obterPreviaConferidaDof(item.id);
  if (previa.documentoId !== item.id || previa.revisao !== item.revisao) throw conflitoDePrevia();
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

/** Rascunho, fonte e pré-conferência, nesta ordem e um de cada vez: a verificação usa a prova da fonte lida. */
async function carregarPreviaDofRascunho(item: ItemDocumento, verificar: boolean): Promise<PreviaRevisao> {
  const rascunho = await api.obterRascunhoDof(item.id);
  const fonte = await api.obterPreviaDof(item.id);
  if (
    rascunho.id !== item.id ||
    rascunho.revisao !== item.revisao ||
    fonte.documentoId !== item.id ||
    fonte.revisao !== item.revisao
  ) {
    throw conflitoDePrevia();
  }
  const relatorio = verificar ? await api.verificarPreconferenciaDof(item.id, fonte.provaFonte) : null;
  if (relatorio && (relatorio.documentoId !== item.id || relatorio.revisao !== item.revisao)) throw conflitoDePrevia();
  // Os ajustes desta declaração (gravados no rascunho) valem na prévia, como no assistente.
  const comAjustes = aplicarAjustesCadastro(fonteSemIdentificacao(fonte), rascunho.entrada.ajustesCadastro);
  const nivel = nivelDof(comAjustes.referencia ?? '');
  const ajustada =
    rascunho.entrada.ajustesCadastro?.referencia !== undefined
      ? { ...comAjustes, nivel: nivel.nivel || null, avisoNivel: nivel.avisos.join(' ') || null }
      : comAjustes;
  return {
    documentoId: item.id,
    revisao: item.revisao,
    provaFonte: fonte.provaFonte,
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
 * Carrega a prévia da revisão. DOF conferida: `GET /documentos/:id/dados-previa-conferida`. DOF em rascunho: o rascunho,
 * a fonte (`dados-previa`) e a pré-conferência vinculada a ela (só para quem confere ou emite). DTC: a prévia da DTC.
 * A revisão devolvida precisa ser a do item: outra revisão é conflito (409), e a tela recarrega o documento.
 */
export function carregarPrevia(item: ItemDocumento, verificar: boolean): Promise<PreviaRevisao> {
  if (item.tipo !== 'DOF') return carregarPreviaDtc(item);
  if (item.situacao === 'conferidas') return carregarPreviaDofConferida(item);
  return carregarPreviaDofRascunho(item, verificar);
}
