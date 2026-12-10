import type { ResultadoCalculoDtc } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import type { EstadoAssistenteDtc } from './use-assistente-dtc';

type PropsComEstado = { e: EstadoAssistenteDtc };

const numero = (valor: number | undefined): string => (valor === undefined ? '—' : valor.toLocaleString('pt-BR'));

/**
 * Rodapé fixo: totais ao vivo, o indicador de não salvo, o motivo único (só a partir do 2º salvamento), "Salvar" (ou
 * Ctrl+S) e a navegação entre as etapas.
 */
export function RodapeAssistenteDtc({ e }: PropsComEstado): JSX.Element {
  const indice = e.etapas.findIndex(([codigo]) => codigo === e.etapa);
  const anterior = e.etapas[indice - 1];
  const proxima = e.etapas[indice + 1];
  return (
    <footer className="barra-totais rodape-assistente" ref={e.rodape} aria-label="Totais e gravação da DTC">
      <TotaisRodapeDtc resultado={e.resultado} />
      <div className="acoes">
        {e.podeEditar && <GravacaoRodapeDtc e={e} />}
        {anterior && (
          <button type="button" className="secundario" onClick={() => e.irPara(anterior[0])}>
            Anterior: {anterior[1]}
          </button>
        )}
        {proxima && (
          <button type="button" onClick={() => e.irPara(proxima[0])}>
            Próximo: {proxima[1]}
          </button>
        )}
      </div>
    </footer>
  );
}

function TotaisRodapeDtc({ resultado }: { resultado: ResultadoCalculoDtc | null }): JSX.Element {
  return (
    <dl>
      <div>
        <dt>Dias no período</dt>
        <dd>{numero(resultado?.totais.diasBrutos)}</dd>
      </div>
      <div>
        <dt>Efetivo exercício</dt>
        <dd>{numero(resultado?.totais.efetivoExercicio)}</dd>
      </div>
      <div>
        <dt>Contribuição</dt>
        <dd>{numero(resultado?.totais.totalContribuicao)}</dd>
      </div>
      <div>
        <dt>Incorporações</dt>
        <dd>
          {numero(resultado ? resultado.totais.pb + resultado.totais.pv + resultado.totais.licencaPremio : undefined)}
        </dd>
      </div>
    </dl>
  );
}

/** Indicador de não salvo, motivo da alteração, "Salvar" e o motivo de não salvar agora (só para quem edita). */
function GravacaoRodapeDtc({ e }: PropsComEstado): JSX.Element {
  const { id, naoSalvo, documento, ocupado, bloqueioSalvar } = e;
  return (
    <>
      <span id={`${id}-indicador`} className={`indicador-salvo${naoSalvo ? ' nao-salvo' : ''}`} role="status">
        {naoSalvo ? 'Alterações não salvas' : documento ? 'Tudo salvo' : ''}
      </span>
      {documento && e.alterado && (
        <label className="motivo-rodape">
          Motivo da alteração
          <input
            id={`${id}-motivo`}
            value={e.motivo}
            maxLength={2000}
            onChange={(evento) => e.setMotivo(evento.target.value)}
          />
        </label>
      )}
      <button
        type="button"
        className="secundario"
        disabled={ocupado !== null || bloqueioSalvar !== null}
        aria-keyshortcuts="Control+S"
        aria-describedby={bloqueioSalvar ? `${id}-motivo-salvar` : undefined}
        onClick={() => void e.gravar('salvar')}
      >
        {ocupado === 'salvar' ? 'Salvando...' : documento ? 'Salvar alterações' : 'Salvar rascunho'}
      </button>
      <MotivoBloqueio id={`${id}-motivo-salvar`} motivo={bloqueioSalvar} />
    </>
  );
}
