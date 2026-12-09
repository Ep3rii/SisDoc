import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { ProtetorDados } from '../seguranca/protecao-dados';

/**
 * Período de contribuição IPAM vindo da base. No modelo de dados alvo (spec 000-baseline, R6)
 * não há períodos IPAM na base: a DTC IPAM usa só os períodos informados no rascunho, e a lista
 * é sempre vazia. O tipo fica para manter o formato da prova de revisão.
 */
export type PeriodoFonteDtc = { id: string; inicio: string; fim: string };

/** Sempre vazia no modelo novo (R6); a prova de revisão cobre pessoa e vínculo (o vínculo muda com seus históricos). */
export async function lerPeriodosFonteDtc(_cliente: PoolClient, _pessoaId: string): Promise<PeriodoFonteDtc[]> {
  return [];
}

export function assinarFonteDtc(
  protetor: ProtetorDados,
  revisoes: Parameters<ProtetorDados['assinarRevisaoFonteDof']>[0],
  periodos: PeriodoFonteDtc[],
): Buffer {
  const chave = protetor.assinarRevisaoFonteDof(revisoes);
  return createHmac('sha256', chave)
    .update('sisdoc/dtc/revisao-fonte/v1\0', 'utf8')
    .update(JSON.stringify(periodos), 'utf8')
    .digest();
}

export function provasDtcIguais(recebida: string, esperada: Buffer): boolean {
  const prova = Buffer.from(recebida, 'hex');
  return prova.length === esperada.length && timingSafeEqual(prova, esperada);
}
