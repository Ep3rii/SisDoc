import type { ItemResumo } from './dialogo-confirmacao';

type EntradaResumoEmitirAgora = {
  documento: string;
  servidor: string;
  matricula: string;
  numeroVinculo: number | null;
  /** Situação do rascunho na emissão (nova, com alterações não salvas ou a revisão salva). */
  rascunho: string;
};

/** Resumo do diálogo "Emitir agora" (FR-031), o mesmo na DOF e na DTC: o documento, o servidor e o rascunho. */
export function resumoEmitirAgora({
  documento,
  servidor,
  matricula,
  numeroVinculo,
  rascunho,
}: EntradaResumoEmitirAgora): ItemResumo[] {
  return [
    ['Documento', documento],
    ['Servidor', servidor],
    [
      'Matrícula e vínculo',
      <>
        <span className="nowrap">{matricula}</span>
        {numeroVinculo !== null ? ` · vínculo ${numeroVinculo}` : ''}
      </>,
    ],
    ['Conferência', 'Sem conferência anterior: a sua conferência fica registrada no mesmo ato da emissão.'],
    ['Rascunho', rascunho],
  ];
}
