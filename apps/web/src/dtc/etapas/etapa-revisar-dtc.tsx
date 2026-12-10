import type { ResultadoCalculoDtc } from '@sisdoc/contratos';
import type { JSX } from 'react';
import type { EstadoAssistenteDtc } from '../assistente/use-assistente-dtc';
import { ConclusaoDtc, EncaminhadaDtc } from './conclusao-dtc';

type PropsComEstado = { e: EstadoAssistenteDtc };

/** Última etapa · Revisar: totais, avisos do cálculo, pendências com "Corrigir" e como concluir. */
export function EtapaRevisarDtc({ e, numero }: PropsComEstado & { numero: number }): JSX.Element {
  const { id, podeEditar, podeRetirar } = e;
  return (
    <>
      <h3 id={`${id}-titulo-revisar`} ref={e.titulos.revisar} tabIndex={-1}>
        {numero}. Revisar
      </h3>
      <TotaisRevisarDtc resultado={e.resultado} />
      {e.avisosCalculo.length > 0 && (
        <ul className="orientacoes-dof">
          {e.avisosCalculo.map((aviso) => (
            <li key={aviso}>{aviso}</li>
          ))}
        </ul>
      )}
      <ListaPendenciasDtc e={e} />
      {podeEditar && (e.podeEncaminhar || e.podeConferir || e.podeEmitir) && <ConclusaoDtc e={e} />}
      {podeRetirar && e.documento?.encaminhamento && (
        <EncaminhadaDtc e={e} encaminhamento={e.documento.encaminhamento} />
      )}
      {!podeEditar && !podeRetirar && (
        <p className="aviso">
          {e.conferida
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
function ListaPendenciasDtc({ e }: PropsComEstado): JSX.Element {
  const { id, pendencias } = e;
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
                {e.etapas.find(([codigo]) => codigo === pendencia.etapa)?.[1] ?? 'Revisar'}: {pendencia.mensagem}
              </span>
              {pendencia.etapa !== 'revisar' && e.podeEditar && (
                <button
                  type="button"
                  className="secundario"
                  aria-describedby={`${id}-pend-${pendencia.id}`}
                  onClick={() => e.irPara(pendencia.etapa, pendencia.alvo)}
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
