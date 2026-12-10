import type { SituacaoEmissao } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { PainelEmissao } from '../../documentos/emissao';
import type { PropsParteAssistenteDtc } from './use-assistente-dtc';

/** A DTC emitida: o número e o PDF no painel da emissão, e a saída sem pedir confirmação (nada ficou por salvar). */
export function DtcEmitida({
  assistente,
  emissao,
}: PropsParteAssistenteDtc & { emissao: SituacaoEmissao }): JSX.Element {
  const { id, props } = assistente;
  return (
    <section className="painel" aria-labelledby={`${id}-emitida`}>
      <h2 id={`${id}-emitida`} ref={assistente.tituloEmitida} tabIndex={-1}>
        {assistente.rotulo} emitida
      </h2>
      <p>
        {assistente.nomeTela} — matrícula {assistente.documento?.matricula ?? props.servidor.matricula}.
      </p>
      <PainelEmissao situacao={emissao} onErro={props.onErro} onLimpar={props.onLimpar} />
      <button type="button" className="secundario" onClick={() => props.onFechar()}>
        {props.rotuloFechar}
      </button>
    </section>
  );
}
