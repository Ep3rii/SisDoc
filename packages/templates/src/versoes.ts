/**
 * Versões de saída que exigem aprovação própria. A v3 (spec 000-baseline) identifica o documento por
 * matrícula + número do vínculo e mostra a situação do vínculo. A v1 continua renderizável; a v2 nunca
 * chegou a ser emitida (a Produção não tinha emissões quando o banco foi recriado) e saiu junto com o
 * formato antigo da fonte.
 */
export const TEMPLATES_OFICIAIS = Object.freeze({
  DOF: 'emissao-dof-3',
  DTC_IPAM: 'emissao-dtc-ipam-3',
  DTC_COMISSIONADO: 'emissao-dtc-comissionado-3',
  DTC_INSS: 'emissao-dtc-inss-3',
} as const);

/** Versões v1, renderizadas só pelos renderers congelados ao reemitir snapshots gravados com elas. */
export const TEMPLATES_V1 = Object.freeze({
  DOF: 'emissao-dof-1',
  DTC_IPAM: 'emissao-dtc-ipam-1',
  DTC_COMISSIONADO: 'emissao-dtc-comissionado-1',
  DTC_INSS: 'emissao-dtc-inss-provisorio-1',
} as const);
