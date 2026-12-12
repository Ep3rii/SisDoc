import type { RascunhoDof } from '@sisdoc/contratos';
import { useEffect, useId, useState, type JSX } from 'react';
import { api } from '../infraestrutura/api';
import { erroSemResposta } from '../compartilhado/erro-gesto-composto';
import { dataTabela } from '../compartilhado/datas-tabela';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { useTelaAtiva } from '../compartilhado/tela-ativa';

type Props = {
  rascunho: RascunhoDof;
  csrf: string;
  bloqueado: boolean;
  somenteLeitura: boolean;
  onAtualizar: (rascunho: RascunhoDof) => void;
  onOcupado: (valor: boolean) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
};

type GravacaoConfirmacaoInicio = { ocupado: boolean; confirmarAjuste: () => Promise<void> };

type SituacaoConfirmacao = { ocupado: boolean; fonteAlterada: boolean; bloqueado: boolean; confirmar: boolean };

/** Falha de rede na confirmação: a gravação pode ter ocorrido, então o operador confere antes de repetir. */
function erroConfirmacaoInicio(erro: unknown): unknown {
  return erroSemResposta(
    erro,
    'Não foi possível confirmar a gravação. Reabra o rascunho e confira antes de tentar novamente.',
  );
}

/**
 * Motivo do botão desabilitado (FR-032): fonte alterada e bloqueio já têm aviso logo acima, ao qual o botão se liga;
 * falta de confirmação ganha texto ao lado. Nada durante a gravação.
 */
function descricaoConfirmarInicio(situacao: SituacaoConfirmacao, idBase: string): string | undefined {
  if (situacao.ocupado) return undefined;
  if (situacao.fonteAlterada) return `${idBase}-fonte`;
  if (situacao.bloqueado) return `${idBase}-bloqueio`;
  if (!situacao.confirmar) return `${idBase}-motivo`;
  return undefined;
}

function motivoConfirmarInicio({ ocupado, fonteAlterada, bloqueado, confirmar }: SituacaoConfirmacao): string | null {
  if (ocupado || fonteAlterada || bloqueado || confirmar) return null;
  return 'Marque a confirmação acima para confirmar o ajuste.';
}

/** Gravação da confirmação: ocupa o assistente durante o pedido e ignora a resposta se a tela já fechou. */
function useGravacaoConfirmacaoInicio(props: Omit<Props, 'bloqueado' | 'somenteLeitura'>): GravacaoConfirmacaoInicio {
  const [ocupado, setOcupado] = useState(false);
  const ativa = useTelaAtiva();
  async function confirmarAjuste(): Promise<void> {
    try {
      props.onLimpar();
      setOcupado(true);
      props.onOcupado(true);
      const atualizado = await api.confirmarInicioDof(props.csrf, props.rascunho.id, {
        revisao: props.rascunho.revisao,
        confirmar: true,
      });
      if (ativa.current) props.onAtualizar(atualizado);
    } catch (erro) {
      if (ativa.current) props.onErro(erroConfirmacaoInicio(erro));
    } finally {
      if (ativa.current) {
        setOcupado(false);
        props.onOcupado(false);
      }
    }
  }
  return { ocupado, confirmarAjuste };
}

export function ConfirmacaoInicioDof({ bloqueado, somenteLeitura, ...gravacao }: Props): JSX.Element | null {
  const { rascunho } = gravacao;
  const [confirmar, setConfirmar] = useState(false);
  const { ocupado, confirmarAjuste } = useGravacaoConfirmacaoInicio(gravacao);
  const idBase = useId();

  useEffect(() => {
    setConfirmar(false);
  }, [rascunho.id, rascunho.revisao]);

  if (rascunho.entrada.inicio >= rascunho.resultado.admissaoConsiderada) return null;
  const fonteAlterada = rascunho.admissao !== rascunho.resultado.admissaoConsiderada;
  return (
    <section className="separado" aria-labelledby="confirmacao-inicio-titulo">
      <h4 id="confirmacao-inicio-titulo">Início ajustado à admissão</h4>
      <p>
        O início informado {dataTabela(rascunho.entrada.inicio)} é anterior à admissão considerada{' '}
        {dataTabela(rascunho.resultado.admissaoConsiderada)}; o cálculo usa a admissão como início efetivo.
      </p>
      {rascunho.inicioAjustadoConfirmado ? (
        <p role="status">O autor confirmou o ajuste para este cálculo. Isso não constitui conferência nem emissão.</p>
      ) : (
        <>
          {fonteAlterada && (
            <p id={`${idBase}-fonte`} className="aviso erro">
              A admissão na fonte mudou; reabra e confira o cálculo antes de confirmar.
            </p>
          )}
          {somenteLeitura ? (
            <p>A confirmação deve ser feita pelo autor antes do encaminhamento.</p>
          ) : (
            <AcaoConfirmarInicioDof
              idBase={idBase}
              situacao={{ ocupado, fonteAlterada, bloqueado, confirmar }}
              onConfirmar={setConfirmar}
              onGravar={() => void confirmarAjuste()}
            />
          )}
        </>
      )}
    </section>
  );
}

function AcaoConfirmarInicioDof({
  idBase,
  situacao,
  onConfirmar,
  onGravar,
}: {
  idBase: string;
  situacao: SituacaoConfirmacao;
  onConfirmar: (confirmar: boolean) => void;
  onGravar: () => void;
}): JSX.Element {
  const { ocupado, fonteAlterada, bloqueado, confirmar } = situacao;
  return (
    <>
      {bloqueado && !ocupado && (
        <p id={`${idBase}-bloqueio`} className="aviso erro">
          Salve ou conclua as demais alterações antes de confirmar.
        </p>
      )}
      <label className="marcador">
        <input
          type="checkbox"
          checked={confirmar}
          disabled={bloqueado || ocupado || fonteAlterada}
          onChange={(evento) => onConfirmar(evento.target.checked)}
        />
        Confirmei que o início efetivo deve ser ajustado à admissão informada.
      </label>
      <div className="acoes">
        <button
          type="button"
          className="secundario"
          disabled={!confirmar || bloqueado || ocupado || fonteAlterada}
          aria-describedby={descricaoConfirmarInicio(situacao, idBase)}
          onClick={onGravar}
        >
          {ocupado ? 'Confirmando...' : 'Confirmar ajuste do início'}
        </button>
        <MotivoBloqueio id={`${idBase}-motivo`} motivo={motivoConfirmarInicio(situacao)} />
      </div>
    </>
  );
}
