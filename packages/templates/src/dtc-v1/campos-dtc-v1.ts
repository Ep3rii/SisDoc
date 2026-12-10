import type { TipoDtc } from '@sisdoc/contratos';
import { data, escapar } from '../html';
import { MESES_POR_EXTENSO } from '../formatacao';

/** Formata mês/ano em português para os períodos IPAM já validados pelo contrato. */
export function mesAnoDtcV1(dataIso: string): string {
  return `${MESES_POR_EXTENSO[Number(dataIso.slice(5, 7)) - 1] ?? ''}/${dataIso.slice(0, 4)}`;
}

/** Formata e escapa data informada ou preserva célula vazia no modelo impresso. */
export function dataCampoDtcV1(valor: string | null | undefined): string {
  return valor ? escapar(data(valor)) : '&nbsp;';
}

/** Monta célula com rótulo escapado; o conteúdo deve vir previamente escapado pelas funções de campo. */
export function celulaDtcV1(rotulo: string, valor: string, colspan = 1): string {
  return `<td${colspan > 1 ? ` colspan="${colspan}"` : ''}><span class="rotulo">${escapar(rotulo)}</span>${valor}</td>`;
}

export const TITULOS_DTC_V1: Readonly<
  Record<TipoDtc, { anexo: string | null; titulo: string; subtitulo: string | null }>
> = {
  DTC_IPAM: {
    anexo: 'ANEXO III',
    titulo: 'DECLARAÇÃO DE TEMPO DE CONTRIBUIÇÃO',
    subtitulo: 'Instituto de Previdência e Assistência do Município — IPAM',
  },
  DTC_COMISSIONADO: {
    anexo: 'ANEXO VIII',
    titulo: 'DECLARAÇÃO DE TEMPO DE CONTRIBUIÇÃO',
    subtitulo: 'Para fins de obtenção de benefício junto ao INSS',
  },
  DTC_INSS: {
    anexo: null,
    titulo: 'DECLARAÇÃO DE TEMPO DE CONTRIBUIÇÃO',
    subtitulo: 'Regime Geral de Previdência Social — INSS',
  },
};
