import type { DocumentoDtc } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { AvisoModeloSemAprovacao } from '../../compartilhado/aviso-aprovacao-modelo';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import { EscolhaCoordenador } from '../../compartilhado/escolha-coordenador';
import type { PropsParteAssistenteDtc } from '../assistente/use-assistente-dtc';

/** "Como concluir": a conferência da prévia e os gestos que a sessão pode fazer (encaminhar, conferir, emitir). */
export function ConclusaoDtc({ assistente }: PropsParteAssistenteDtc): JSX.Element {
  const { id, ocupado, salvarAntes } = assistente;
  return (
    <section className="separado conclusao-dtc" aria-labelledby={`${id}-concluir`}>
      <h4 id={`${id}-concluir`}>Como concluir</h4>
      {salvarAntes && (
        <p className="aviso">
          {assistente.documento
            ? 'A ação escolhida salva antes as alterações, com o motivo informado no rodapé.'
            : 'A ação escolhida cria o rascunho (sem motivo) e conclui no mesmo gesto.'}
        </p>
      )}
      <label className="marcador">
        <input
          type="checkbox"
          checked={assistente.conferiu}
          disabled={ocupado !== null || !assistente.html}
          onChange={(evento) => assistente.setConferidoEm(evento.target.checked ? assistente.textoConteudo : null)}
        />
        Conferi a prévia com os documentos
      </label>
      {assistente.podeEncaminhar && assistente.visitouRevisar && (
        <div className="gesto-dtc">
          <EscolhaCoordenador
            id={id}
            destinatario={assistente.destinatario}
            desabilitado={ocupado !== null}
            onEscolher={assistente.setDestinatario}
            onErro={assistente.props.onErro}
          />
          <BotaoGesto
            id={`${id}-enviar`}
            rotulo={salvarAntes ? 'Salvar e encaminhar' : 'Enviar para conferência'}
            ocupado={ocupado === 'encaminhar' ? 'Enviando...' : null}
            motivo={assistente.motivoAcao('encaminhar')}
            principal
            onClick={() => void assistente.concluir('encaminhar')}
          />
        </div>
      )}
      {(assistente.podeConferir || assistente.podeEmitir) && <GestosConferirEmitirDtc assistente={assistente} />}
      {assistente.podeEmitir && assistente.modeloSemAprovacao && <AvisoModeloSemAprovacao tipo={assistente.rotulo} />}
    </section>
  );
}

function GestosConferirEmitirDtc({ assistente }: PropsParteAssistenteDtc): JSX.Element {
  const { id, ocupado } = assistente;
  return (
    <div className="gesto-dtc">
      {assistente.podeConferir && (
        <BotaoGesto
          id={`${id}-conferir`}
          rotulo={assistente.salvarAntes ? 'Salvar e conferir' : 'Conferir'}
          ocupado={ocupado === 'conferir' ? 'Conferindo...' : null}
          motivo={assistente.motivoAcao('conferir')}
          principal={!assistente.podeEncaminhar}
          onClick={() => void assistente.concluir('conferir')}
        />
      )}
      {assistente.podeEmitir && (
        <BotaoGesto
          id={`${id}-emitir`}
          rotulo="Emitir agora"
          ocupado={ocupado === 'emitir' ? 'Emitindo...' : null}
          motivo={assistente.motivoAcao('emitir')}
          onClick={() => void assistente.concluir('emitir')}
        />
      )}
    </div>
  );
}

/** A DTC encaminhada pelo autor: a quem, desde quando e a retirada enquanto o coordenador não agir. */
export function EncaminhadaDtc({
  assistente,
  encaminhamento,
}: PropsParteAssistenteDtc & { encaminhamento: NonNullable<DocumentoDtc['encaminhamento']> }): JSX.Element {
  const { id, ocupado } = assistente;
  return (
    <section className="separado" aria-labelledby={`${id}-encaminhada`}>
      <h4 id={`${id}-encaminhada`} ref={assistente.tituloEncaminhada} tabIndex={-1}>
        Encaminhada para conferência
      </h4>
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
      <button
        type="button"
        className="secundario"
        disabled={ocupado !== null}
        onClick={() => void assistente.retirar()}
      >
        {ocupado === 'recolher' ? 'Retirando...' : 'Retirar encaminhamento'}
      </button>
    </section>
  );
}

/** Botão de um gesto da etapa Revisar, com o motivo do bloqueio em texto ao lado (FR-032). */
function BotaoGesto({
  id,
  rotulo,
  ocupado,
  motivo,
  principal = false,
  onClick,
}: {
  id: string;
  rotulo: string;
  ocupado: string | null;
  motivo: string | null;
  principal?: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <div className="acoes">
      <button
        type="button"
        className={principal ? undefined : 'secundario'}
        disabled={motivo !== null || ocupado !== null}
        aria-describedby={motivo ? `${id}-motivo` : undefined}
        onClick={onClick}
      >
        {ocupado ?? rotulo}
      </button>
      <MotivoBloqueio id={`${id}-motivo`} motivo={motivo} />
    </div>
  );
}
