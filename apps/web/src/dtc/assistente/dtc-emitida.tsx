import type { SituacaoEmissao } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { PainelEmissao } from '../../documentos/emissao';
import type { EstadoAssistenteDtc } from './use-assistente-dtc';

/** A DTC emitida: o número e o PDF no painel da emissão, e a saída sem pedir confirmação (nada ficou por salvar). */
export function DtcEmitida({ e, emissao }: { e: EstadoAssistenteDtc; emissao: SituacaoEmissao }): JSX.Element {
  const { id, props } = e;
  return (
    <section className="painel" aria-labelledby={`${id}-emitida`}>
      <h2 id={`${id}-emitida`} ref={e.tituloEmitida} tabIndex={-1}>
        {e.rotulo} emitida
      </h2>
      <p>
        {e.nomeTela} — matrícula {e.documento?.matricula ?? props.servidor.matricula}.
      </p>
      <PainelEmissao situacao={emissao} onErro={props.onErro} onLimpar={props.onLimpar} />
      <button type="button" className="secundario" onClick={() => props.onFechar()}>
        {props.rotuloFechar}
      </button>
    </section>
  );
}
