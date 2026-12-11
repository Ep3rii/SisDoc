import type { SnapshotEmissaoDtc } from '@sisdoc/contratos';
import { renderizarDocumentoDtc } from './dtc/modelo-dtc';
import { renderizarEmissaoDtcV1 } from './emissao-dtc-v1';
import { rodapeEmissao } from './formatacao';
import { data } from './html';
import { TEMPLATES_OFICIAIS, TEMPLATES_V1 } from './versoes';

/** Renderiza versões antigas pelo renderer congelado; nova versão exige aprovação específica fora deste pacote. */
export function renderizarEmissaoDtc(dados: SnapshotEmissaoDtc): string {
  if (dados.template.versao === TEMPLATES_V1[dados.tipo]) return renderizarEmissaoDtcV1(dados);
  if (dados.template.versao !== TEMPLATES_OFICIAIS[dados.tipo])
    throw new Error('Versão de template DTC não suportada.');
  return renderizarDocumentoDtc({
    ...dados,
    classificacao: 'emissao',
    rodape: rodapeEmissao(data(dados.dataEmissao), dados.regra, dados.template),
  });
}
