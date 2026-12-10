import type { ResultadoCalculoDtc } from '@sisdoc/contratos';
import type { JSX } from 'react';
import type { PropsParteAssistenteDtc } from '../assistente/use-assistente-dtc';
import { ConclusaoDtc, EncaminhadaDtc } from './conclusao-dtc';

/** Última etapa · Revisar: totais, avisos do cálculo, pendências com "Corrigir" e como concluir. */
export function EtapaRevisarDtc({ assistente, numero }: PropsParteAssistenteDtc & { numero: number }): JSX.Element {
  const { id, podeEditar, podeRetirar } = assistente;
  return (
    <>
      <h3 id={`${id}-titulo-revisar`} ref={assistente.titulos.revisar} tabIndex={-1}>
        {numero}. Revisar
      </h3>
      <TotaisRevisarDtc resultado={assistente.resultado} />
      {assistente.avisosCalculo.length > 0 && (
        <ul className="orientacoes-dof">
          {assistente.avisosCalculo.map((aviso) => (
            <li key={aviso}>{aviso}</li>
          ))}
        </ul>
      )}
      <ListaPendenciasDtc assistente={assistente} />
      {podeEditar && (assistente.podeEncaminhar || assistente.podeConferir || assistente.podeEmitir) && (
        <ConclusaoDtc assistente={assistente} />
      )}
      {podeRetirar && assistente.documento?.encaminhamento && (
        <EncaminhadaDtc assistente={assistente} encaminhamento={assistente.documento.encaminhamento} />
      )}
      {!podeEditar && !podeRetirar && (
        <p className="aviso">
          {assistente.conferida
            ? 'DTC conferida: a emissão ou a devolução é feita na revisão, em Conferidas.'
            : 'Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.'}
        </p>
      )}
    </>
  );
}

function TotaisRevisarDtc({ resultado }: { resultado: ResultadoCalculoDtc | null }): JSX.Element {
  if (!resultado) return <p className="aviso">Os totais aparecem quando as etapas estiverem completas.</p>;
  return (
    <dl className="dados-servidor totais-dtc">
      {resultado.linhasTotais.map((linha) => (
        <div key={linha.codigo}>
          <dt>
            {linha.rotulo}
            {linha.provisoria ? ' (provisório)' : ''}
          </dt>
          <dd>{linha.texto || '0 dias'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Pendências da tela e da API; "Corrigir" leva à etapa (e ao campo) de cada uma, para quem edita. */
function ListaPendenciasDtc({ assistente }: PropsParteAssistenteDtc): JSX.Element {
  const { id, pendencias } = assistente;
  return (
    <section aria-labelledby={`${id}-pendencias`}>
      <h4 id={`${id}-pendencias`}>Pendências</h4>
      {pendencias.length === 0 ? (
        <p>Nenhuma pendência encontrada.</p>
      ) : (
        <ul className="pendencias-dof">
          {pendencias.map((pendencia) => (
            <li key={pendencia.id}>
              <span id={`${id}-pend-${pendencia.id}`}>
                {assistente.etapas.find(([codigo]) => codigo === pendencia.etapa)?.[1] ?? 'Revisar'}:{' '}
                {pendencia.mensagem}
              </span>
              {pendencia.etapa !== 'revisar' && assistente.podeEditar && (
                <button
                  type="button"
                  className="secundario"
                  aria-describedby={`${id}-pend-${pendencia.id}`}
                  onClick={() => assistente.irPara(pendencia.etapa, pendencia.alvo)}
                >
                  Corrigir
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
