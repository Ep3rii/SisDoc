import type { SnapshotEmissaoDof } from '@sisdoc/contratos';
import { renderizarEmissaoDofV1 } from './emissao-dof-v1';
import { rodapeEmissao } from './formatacao';
import { renderizarModeloDof } from './modelo-dof';
import { TEMPLATES_OFICIAIS, TEMPLATES_V1 } from './versoes';

/** Seleciona renderer pelo snapshot; a v1 nunca recebe o novo desenho e a v3 é a versão oficial atual. */
export function renderizarEmissaoDof(dados: SnapshotEmissaoDof): string {
  if (dados.template.versao === TEMPLATES_V1.DOF) return renderizarEmissaoDofV1(dados);
  if (dados.template.versao !== TEMPLATES_OFICIAIS.DOF) throw new Error('Versão de template DOF não suportada.');
  // A DOF mostra a data de emissão em ISO no rodapé; a DTC, no formato dd/mm/aaaa.
  return renderizarModeloDof({
    ...dados,
    classificacao: 'emissao',
    rodape: rodapeEmissao(dados.dataEmissao, dados.regra, dados.template),
  });
}
