import type { PreconferenciaDof, RascunhoDof } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { AvisoModeloSemAprovacao } from '../../compartilhado/aviso-aprovacao-modelo';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import { tituloEtapa } from '../contexto-editor-dof';
import { EscolhaCoordenador, type Coordenador } from '../../compartilhado/escolha-coordenador';
import type { EditorDof, Pendencia } from '../use-editor-dof';
import type { EscolhaConclusao, OpcaoConclusao, SituacaoConcluirDof } from './regras-concluir-dof';

type Encaminhamento = NonNullable<RascunhoDof['encaminhamento']>;

/** Pendências locais e do servidor, os avisos da verificação e o lembrete de que a ação final salva antes. */
export function PendenciasConcluirDof({
  e,
  idBase,
  pendencias,
  relatorio,
  verificando,
  editavel,
}: {
  e: EditorDof;
  idBase: string;
  pendencias: Pendencia[];
  relatorio: PreconferenciaDof | null;
  verificando: boolean;
  editavel: boolean;
}): JSX.Element {
  return (
    <section aria-labelledby={`${idBase}-pendencias`}>
      <h4 id={`${idBase}-pendencias`}>Pendências</h4>
      {verificando && <p role="status">Verificando pendências no servidor...</p>}
      {pendencias.length === 0 ? (
        <p>Nenhuma pendência encontrada{relatorio ? ' nesta verificação' : ''}.</p>
      ) : (
        <ListaPendenciasDof e={e} idBase={idBase} pendencias={pendencias} />
      )}
      {relatorio && relatorio.avisos.length > 0 && (
        <details>
          <summary>Avisos da verificação ({relatorio.avisos.length})</summary>
          <ul>
            {relatorio.avisos.map((item) => (
              <li key={item.codigo}>{item.mensagem}</li>
            ))}
          </ul>
        </details>
      )}
      {editavel && e.naoSalvo && (
        <p className="aviso">
          Com alterações ainda não salvas, a verificação completa do servidor roda depois de salvar; a ação escolhida
          abaixo salva antes{e.rascunho ? ', com o motivo informado no rodapé' : ''}.
        </p>
      )}
    </section>
  );
}

/** Cada pendência com "Corrigir" para a etapa certa enquanto a edição está disponível. */
function ListaPendenciasDof({
  e,
  idBase,
  pendencias,
}: {
  e: EditorDof;
  idBase: string;
  pendencias: Pendencia[];
}): JSX.Element {
  return (
    <ul className="pendencias-dof">
      {pendencias.map((pendencia) => (
        <li key={pendencia.id}>
          <span id={`${idBase}-${pendencia.id}`}>
            {tituloEtapa(pendencia.etapa)}: {pendencia.mensagem}
          </span>
          {pendencia.etapa !== 'concluir' && !e.edicaoIndisponivel && (
            <button
              type="button"
              className="secundario"
              aria-describedby={`${idBase}-${pendencia.id}`}
              onClick={() => e.irPara(pendencia.etapa, pendencia.alvo)}
            >
              Corrigir
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Rascunho já encaminhado: o autor só pode retirar o encaminhamento (a seção da DOF não recebe foco programático). */
export function EncaminhadaDof({
  idBase,
  encaminhamento,
  ocupado,
  retirando,
  onRetirar,
}: {
  idBase: string;
  encaminhamento: Encaminhamento;
  ocupado: boolean;
  retirando: boolean;
  onRetirar: () => void;
}): JSX.Element {
  return (
    <section className="separado" aria-labelledby={`${idBase}-encaminhada`}>
      <h4 id={`${idBase}-encaminhada`}>Encaminhada para conferência</h4>
      <p>
        Encaminhada a <strong>{encaminhamento.destinatarioNome}</strong>, desde{' '}
        {dataTabela(encaminhamento.encaminhadoEm.slice(0, 10))}. As edições ficam bloqueadas até a retirada ou a
        devolução.
      </p>
      {!encaminhamento.destinatarioDisponivel && (
        <p className="aviso erro" role="alert">
          O destinatário deixou de ser coordenador ativo. Retire o encaminhamento e escolha outro.
        </p>
      )}
      <button type="button" className="secundario" disabled={ocupado} onClick={onRetirar}>
        {retirando ? 'Retirando...' : 'Retirar encaminhamento'}
      </button>
    </section>
  );
}

type PropsComoConcluir = {
  e: EditorDof;
  idBase: string;
  situacao: SituacaoConcluirDof;
  onEscolha: (escolha: EscolhaConclusao) => void;
  visitada: boolean;
  destinatario: Coordenador | null;
  onDestinatario: (coordenador: Coordenador | null) => void;
  onConcluir: () => void;
};

/**
 * A escolha de como concluir e a ação final. A lista de coordenadores monta na primeira visita e continua montada,
 * oculta, nas outras escolhas: assim é pedida uma vez só.
 */
export function ComoConcluirDof(props: PropsComoConcluir): JSX.Element {
  const { e, idBase } = props;
  const { escolha, ocupado, motivoAcao } = props.situacao;
  return (
    <section className="separado" aria-labelledby={`${idBase}-acao`}>
      <h4 id={`${idBase}-acao`}>Como concluir</h4>
      <OpcoesConclusaoDof
        idBase={idBase}
        opcoes={props.situacao.opcoes}
        escolha={escolha}
        ocupado={ocupado}
        onEscolha={props.onEscolha}
      />
      {props.visitada && (
        <div hidden={escolha !== 'enviar'}>
          <EscolhaCoordenador
            id={idBase}
            destinatario={props.destinatario}
            desabilitado={ocupado}
            onEscolher={props.onDestinatario}
            onErro={e.onErro}
          />
        </div>
      )}
      {escolha === 'emitir' && e.modeloSemAprovacao && <AvisoModeloSemAprovacao tipo="DOF" />}
      <label className="marcador">
        <input
          type="checkbox"
          checked={e.revisouPrevia}
          disabled={ocupado}
          onChange={(evento) => e.setRevisouPrevia(evento.target.checked)}
        />
        Revisei a prévia
      </label>
      <div className="acoes">
        <button
          type="button"
          disabled={motivoAcao !== null || ocupado}
          aria-describedby={motivoAcao ? `${idBase}-motivo` : undefined}
          onClick={props.onConcluir}
        >
          {props.situacao.rotulo}
        </button>
        <MotivoBloqueio id={`${idBase}-motivo`} motivo={motivoAcao} />
      </div>
    </section>
  );
}

function OpcoesConclusaoDof({
  idBase,
  opcoes,
  escolha,
  ocupado,
  onEscolha,
}: {
  idBase: string;
  opcoes: OpcaoConclusao[];
  escolha: EscolhaConclusao;
  ocupado: boolean;
  onEscolha: (escolha: EscolhaConclusao) => void;
}): JSX.Element {
  return (
    <fieldset disabled={ocupado} className="escolha-conclusao">
      <legend className="sr-only">Escolha como concluir a DOF</legend>
      {opcoes.map(([codigo, rotulo]) => (
        <label key={codigo} className="marcador">
          <input
            type="radio"
            name={`${idBase}-escolha`}
            value={codigo}
            checked={escolha === codigo}
            onChange={() => onEscolha(codigo)}
          />
          {rotulo}
        </label>
      ))}
    </fieldset>
  );
}
