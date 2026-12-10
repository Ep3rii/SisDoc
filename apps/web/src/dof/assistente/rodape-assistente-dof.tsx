import type { ResultadoCalculoDof } from '@sisdoc/contratos';
import type { JSX, RefObject } from 'react';
import type { EtapaDof } from '../../aplicacao/rotas';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import { ETAPAS_ASSISTENTE, tituloEtapa } from '../contexto-editor-dof';
import type { EditorDof } from '../use-editor-dof';

const numero = (valor: number | undefined) => (valor === undefined ? '—' : valor.toLocaleString('pt-BR'));

/** Avançar a partir de Lançamentos com vazios destaca as células e leva à confirmação explícita (US2 cena 2). */
function avancar(e: EditorDof, destino: EtapaDof): void {
  if (e.etapa === 'lancamentos' && e.periodoValido && e.vaziosPendentes.length > 0 && !e.edicaoIndisponivel) {
    e.setDestacarVazios(true);
    e.irPara('lancamentos', `${e.id}-vazios`);
    return;
  }
  e.irPara(destino);
}

/** Motivo de "Salvar" ao lado do botão (FR-032): o que falta, ou que não há alteração. */
function motivoSalvarDof(e: EditorDof, editavel: boolean): string | null {
  if (!editavel || e.ocupado !== null) return null;
  if (e.naoSalvo) return e.bloqueioSalvar?.mensagem ?? null;
  if (e.rascunho) return null;
  return e.bloqueioSalvar?.mensagem ?? null;
}

/** Rodapé fixo de uma linha: totais ao vivo, gravação única (botão ou Ctrl+S) e navegação entre as etapas. */
export function RodapeAssistenteDof({
  e,
  rodape,
}: {
  e: EditorDof;
  rodape: RefObject<HTMLElement | null>;
}): JSX.Element {
  const indice = ETAPAS_ASSISTENTE.findIndex(([codigo]) => codigo === e.etapa);
  const anterior = ETAPAS_ASSISTENTE[indice - 1];
  const proxima = ETAPAS_ASSISTENTE[indice + 1];
  return (
    <footer className="barra-totais rodape-assistente" ref={rodape} aria-label="Totais e gravação da DOF">
      <TotaisDof resultado={e.previaLocal.resultado} />
      <div className="acoes">
        <AcoesGravacaoDof e={e} />
        {anterior && (
          <button type="button" className="secundario" onClick={() => e.irPara(anterior[0])}>
            Anterior: {tituloEtapa(anterior[0])}
          </button>
        )}
        {proxima && (
          <button type="button" onClick={() => avancar(e, proxima[0])}>
            Próximo: {tituloEtapa(proxima[0])}
          </button>
        )}
      </div>
    </footer>
  );
}

function TotaisDof({ resultado }: { resultado: ResultadoCalculoDof | undefined }): JSX.Element {
  return (
    <dl>
      <div>
        <dt>Dias no período</dt>
        <dd>{numero(resultado?.totais.diasBrutos)}</dd>
      </div>
      <div>
        <dt>Deduções de contribuição</dt>
        <dd>{numero(resultado?.periodo.linhas.reduce((total, linha) => total + linha.deducaoContribuicao, 0))}</dd>
      </div>
      <div>
        <dt>Efetivo exercício</dt>
        <dd>{numero(resultado?.totais.efetivoExercicio)}</dd>
      </div>
      <div>
        <dt>Contribuição</dt>
        <dd>{numero(resultado?.totais.totalContribuicao)}</dd>
      </div>
    </dl>
  );
}

/** Indicador de alterações, motivo único da gravação e "Salvar"; nada disso aparece para quem não edita. */
function AcoesGravacaoDof({ e }: { e: EditorDof }): JSX.Element | null {
  const editavel = e.podeSalvar && !e.edicaoIndisponivel;
  if (!editavel) return null;
  const rascunho = e.rascunho;
  const motivoSalvar = motivoSalvarDof(e, editavel);
  return (
    <>
      <span id={`${e.id}-indicador`} className={`indicador-salvo${e.naoSalvo ? ' nao-salvo' : ''}`} role="status">
        {e.naoSalvo ? 'Alterações não salvas' : rascunho ? 'Tudo salvo' : ''}
      </span>
      {e.exigeMotivo && (
        <label className="motivo-rodape">
          Motivo da alteração
          <input
            id={`${e.id}-motivo`}
            value={e.motivo}
            maxLength={2000}
            onChange={(evento) => e.setMotivo(evento.target.value)}
          />
        </label>
      )}
      <button
        type="button"
        className="secundario"
        disabled={e.ocupado !== null || !e.naoSalvo}
        aria-keyshortcuts="Control+S"
        aria-describedby={
          motivoSalvar ? `${e.id}-motivo-salvar` : rascunho && !e.naoSalvo ? `${e.id}-indicador` : undefined
        }
        onClick={() => void e.gravar('salvar')}
      >
        {e.ocupado === 'salvar' ? 'Salvando...' : rascunho ? 'Salvar alterações' : 'Salvar rascunho'}
      </button>
      <MotivoBloqueio id={`${e.id}-motivo-salvar`} motivo={motivoSalvar} />
    </>
  );
}
