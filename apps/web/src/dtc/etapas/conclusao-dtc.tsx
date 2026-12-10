import type { DocumentoDtc } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { AvisoModeloSemAprovacao } from '../../compartilhado/aviso-aprovacao-modelo';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import { EscolhaCoordenadorDof } from '../../dof/encaminhamento-dof';
import type { EstadoAssistenteDtc } from '../assistente/use-assistente-dtc';

type PropsComEstado = { e: EstadoAssistenteDtc };

/** "Como concluir": a conferência da prévia e os gestos que a sessão pode fazer (encaminhar, conferir, emitir). */
export function ConclusaoDtc({ e }: PropsComEstado): JSX.Element {
  const { id, ocupado, salvarAntes } = e;
  return (
    <section className="separado conclusao-dtc" aria-labelledby={`${id}-concluir`}>
      <h4 id={`${id}-concluir`}>Como concluir</h4>
      {salvarAntes && (
        <p className="aviso">
          {e.documento
            ? 'A ação escolhida salva antes as alterações, com o motivo informado no rodapé.'
            : 'A ação escolhida cria o rascunho (sem motivo) e conclui no mesmo gesto.'}
        </p>
      )}
      <label className="marcador">
        <input
          type="checkbox"
          checked={e.conferiu}
          disabled={ocupado !== null || !e.html}
          onChange={(evento) => e.setConferidoEm(evento.target.checked ? e.textoConteudo : null)}
        />
        Conferi a prévia com os documentos
      </label>
      {e.podeEncaminhar && e.visitouRevisar && (
        <div className="gesto-dtc">
          <EscolhaCoordenadorDof
            id={id}
            destinatario={e.destinatario}
            desabilitado={ocupado !== null}
            onEscolher={e.setDestinatario}
            onErro={e.props.onErro}
          />
          <BotaoGesto
            id={`${id}-enviar`}
            rotulo={salvarAntes ? 'Salvar e encaminhar' : 'Enviar para conferência'}
            ocupado={ocupado === 'encaminhar' ? 'Enviando...' : null}
            motivo={e.motivoAcao('encaminhar')}
            principal
            onClick={() => void e.concluir('encaminhar')}
          />
        </div>
      )}
      {(e.podeConferir || e.podeEmitir) && <GestosConferirEmitirDtc e={e} />}
      {e.podeEmitir && e.modeloSemAprovacao && <AvisoModeloSemAprovacao tipo={e.rotulo} />}
    </section>
  );
}

function GestosConferirEmitirDtc({ e }: PropsComEstado): JSX.Element {
  const { id, ocupado } = e;
  return (
    <div className="gesto-dtc">
      {e.podeConferir && (
        <BotaoGesto
          id={`${id}-conferir`}
          rotulo={e.salvarAntes ? 'Salvar e conferir' : 'Conferir'}
          ocupado={ocupado === 'conferir' ? 'Conferindo...' : null}
          motivo={e.motivoAcao('conferir')}
          principal={!e.podeEncaminhar}
          onClick={() => void e.concluir('conferir')}
        />
      )}
      {e.podeEmitir && (
        <BotaoGesto
          id={`${id}-emitir`}
          rotulo="Emitir agora"
          ocupado={ocupado === 'emitir' ? 'Emitindo...' : null}
          motivo={e.motivoAcao('emitir')}
          onClick={() => void e.concluir('emitir')}
        />
      )}
    </div>
  );
}

/** A DTC encaminhada pelo autor: a quem, desde quando e a retirada enquanto o coordenador não agir. */
export function EncaminhadaDtc({
  e,
  encaminhamento,
}: PropsComEstado & { encaminhamento: NonNullable<DocumentoDtc['encaminhamento']> }): JSX.Element {
  const { id, ocupado } = e;
  return (
    <section className="separado" aria-labelledby={`${id}-encaminhada`}>
      <h4 id={`${id}-encaminhada`} ref={e.tituloEncaminhada} tabIndex={-1}>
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
      <button type="button" className="secundario" disabled={ocupado !== null} onClick={() => void e.retirar()}>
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
