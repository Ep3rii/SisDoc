import type { TipoDtc } from '@sisdoc/contratos';
import type { EtapaDtc } from './rotas';

/**
 * Etapas do endereço (contracts/rotas-web.md §2) × abas do editor atual da DTC (fatia 6). Desde a fatia 10 a DOF usa as
 * próprias etapas do assistente (lancamentos, texto, concluir), sem conversão. A DTC ganha as dela na fatia 12.
 */
/** Abas do editor da DTC: Identificação, Períodos, Cargos (Comissionado) ou Documentação (INSS) e Conferência. */
export type AbaDtc = 'identificacao' | 'periodos' | 'complementos' | 'conferencia';
export function etapaDaAbaDtc(aba: string, tipo: TipoDtc): EtapaDtc {
  if (aba === 'periodos') return 'periodos';
  if (aba === 'complementos') return tipo === 'DTC_COMISSIONADO' ? 'cargos' : 'documentacao';
  if (aba === 'conferencia') return 'revisar';
  return 'dados';
}
export function abaDaEtapaDtc(etapa: EtapaDtc | undefined, tipo: TipoDtc): AbaDtc | undefined {
  if (!etapa) return undefined;
  if (etapa === 'periodos') return 'periodos';
  if (etapa === 'revisar') return 'conferencia';
  if (etapa === 'cargos') return tipo === 'DTC_COMISSIONADO' ? 'complementos' : 'identificacao';
  if (etapa === 'documentacao') return tipo === 'DTC_INSS' ? 'complementos' : 'identificacao';
  return 'identificacao';
}
