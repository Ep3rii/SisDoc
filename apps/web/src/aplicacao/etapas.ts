import type { TipoDtc } from '@sisdoc/contratos';
import type { Aba as AbaDof } from '../dof/contexto-editor-dof';
import type { EtapaDof, EtapaDtc } from './rotas';

/**
 * Etapas do endereço (contracts/rotas-web.md §2) × abas dos editores atuais (fatia 6). O editor da DOF ainda tem
 * cinco abas e o da DTC quatro; as etapas do contrato são as das telas por etapas das fatias 9 e 10. Até lá, cada aba
 * vira a etapa que a contém, e a etapa volta à aba principal dela.
 */
export function etapaDaAbaDof(aba: AbaDof): EtapaDof {
  return aba === 'blocos' ? 'texto' : aba === 'conferencia' ? 'concluir' : 'lancamentos';
}
/** Sem etapa (ou "lancamentos"), o editor abre na aba de sempre: Tabela no rascunho. */
export function abaDaEtapaDof(etapa: EtapaDof | undefined): AbaDof | undefined {
  return etapa === 'texto' ? 'blocos' : etapa === 'concluir' ? 'conferencia' : etapa === 'lancamentos' ? 'tabela' : undefined;
}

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
