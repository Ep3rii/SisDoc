import type { RascunhoDof } from '@sisdoc/contratos';
import { useEffect, useId, useRef, useState } from 'react';
import { api, ErroApi } from '../infraestrutura/api';
import { dataTabela } from '../compartilhado/datas-tabela';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';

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

export function ConfirmacaoInicioDof({
  rascunho,
  csrf,
  bloqueado,
  somenteLeitura,
  onAtualizar,
  onOcupado,
  onErro,
  onLimpar,
}: Props) {
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const ativa = useRef(true);
  const idBase = useId();

  useEffect(() => {
    ativa.current = true;
    return () => {
      ativa.current = false;
    };
  }, []);

  useEffect(() => {
    setConfirmar(false);
  }, [rascunho.id, rascunho.revisao]);

  async function confirmarAjuste() {
    try {
      onLimpar();
      setOcupado(true);
      onOcupado(true);
      const atualizado = await api.confirmarInicioDof(csrf, rascunho.id, {
        revisao: rascunho.revisao,
        confirmar: true,
      });
      if (ativa.current) onAtualizar(atualizado);
    } catch (erro) {
      if (ativa.current) {
        onErro(
          erro instanceof ErroApi && erro.status === 0
            ? new ErroApi(
                0,
                'Não foi possível confirmar a gravação. Reabra o rascunho e confira antes de tentar novamente.',
              )
            : erro,
        );
      }
    } finally {
      if (ativa.current) {
        setOcupado(false);
        onOcupado(false);
      }
    }
  }

  if (rascunho.entrada.inicio >= rascunho.resultado.admissaoConsiderada) return null;
  const fonteAlterada = rascunho.admissao !== rascunho.resultado.admissaoConsiderada;
  /**
   * Motivo do botão desabilitado (FR-032): fonte alterada e bloqueio já têm aviso logo acima, ao qual o
   * botão se liga; falta de confirmação ganha texto ao lado. Nada durante a gravação.
   */
  const descricaoConfirmar = ocupado
    ? undefined
    : fonteAlterada
      ? `${idBase}-fonte`
      : bloqueado
        ? `${idBase}-bloqueio`
        : !confirmar
          ? `${idBase}-motivo`
          : undefined;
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
                  onChange={(evento) => setConfirmar(evento.target.checked)}
                />
                Confirmei que o início efetivo deve ser ajustado à admissão informada.
              </label>
              <div className="acoes">
                <button
                  type="button"
                  className="secundario"
                  disabled={!confirmar || bloqueado || ocupado || fonteAlterada}
                  aria-describedby={descricaoConfirmar}
                  onClick={() => void confirmarAjuste()}
                >
                  {ocupado ? 'Confirmando...' : 'Confirmar ajuste do início'}
                </button>
                <MotivoBloqueio
                  id={`${idBase}-motivo`}
                  motivo={
                    !ocupado && !fonteAlterada && !bloqueado && !confirmar
                      ? 'Marque a confirmação acima para confirmar o ajuste.'
                      : null
                  }
                />
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
