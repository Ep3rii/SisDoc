import type { SituacaoEmissao } from '@sisdoc/contratos';
import type { JSX, RefObject } from 'react';
import { EMISSAO_INDISPONIVEL_MODELO } from '../../compartilhado/glossario';
import { PainelEmissao } from '../../documentos/emissao';
import type { ItemDocumento } from '../../documentos/item-documento';

/** Antes da revisão (FR-018): o aviso do modelo vem antes da confirmação e dos botões; estático ao abrir. */
export function AvisoModeloDecisao({ rotulo, recusado }: { rotulo: string; recusado: boolean }): JSX.Element {
  return (
    <p className="aviso-situacao bloqueio-modelo" role={recusado ? 'status' : undefined}>
      <strong>{EMISSAO_INDISPONIVEL_MODELO}</strong>. O modelo de {rotulo} ainda não tem aprovação formal registrada; a
      emissão fica bloqueada até o responsável registrar a aprovação.
    </p>
  );
}

export function AlertasDecisao({
  id,
  prontaPrevia,
  alertas,
  pendencias,
}: {
  id: string;
  prontaPrevia: boolean;
  alertas: string[];
  pendencias: string[];
}): JSX.Element {
  return (
    <section aria-labelledby={`${id}-alertas`}>
      <h3 id={`${id}-alertas`}>Alertas</h3>
      {!prontaPrevia ? (
        <p>Os alertas aparecem com a prévia.</p>
      ) : alertas.length || pendencias.length ? (
        <ul className="alertas-revisao">
          {pendencias.map((texto) => (
            <li key={`p-${texto}`} className="pendencia-revisao">
              Pendência: {texto}
            </li>
          ))}
          {alertas.map((texto) => (
            <li key={`a-${texto}`}>{texto}</li>
          ))}
        </ul>
      ) : (
        <p>Nenhum alerta nesta revisão.</p>
      )}
    </section>
  );
}

export function ResultadoEmissaoDecisao({
  id,
  rotulo,
  emissao,
  tituloEmitida,
  proxima,
  onAbrirProxima,
  onVoltar,
  onErro,
  onLimpar,
}: {
  id: string;
  rotulo: string;
  emissao: SituacaoEmissao;
  tituloEmitida: RefObject<HTMLHeadingElement | null>;
  proxima: ItemDocumento | null;
  onAbrirProxima: () => void;
  onVoltar: () => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
}): JSX.Element {
  return (
    <section className="resultado-revisao" aria-labelledby={`${id}-emitida`}>
      <h3 id={`${id}-emitida`} ref={tituloEmitida} tabIndex={-1}>
        {rotulo} emitida
      </h3>
      <PainelEmissao situacao={emissao} onErro={onErro} onLimpar={onLimpar} />
      <div className="acoes">
        {proxima && (
          <button type="button" onClick={onAbrirProxima}>
            Abrir a próxima
          </button>
        )}
        <button type="button" className="secundario" onClick={onVoltar}>
          Voltar à lista
        </button>
      </div>
    </section>
  );
}

/** Sem conferir, emitir nem devolver: diz se é o perfil (só consulta) ou o documento (abra o rascunho). */
export function AvisoSemDecisao({
  perfilSemDecisao,
  retirarEncaminhamento,
}: {
  perfilSemDecisao: boolean;
  retirarEncaminhamento: boolean;
}): JSX.Element {
  if (perfilSemDecisao)
    return (
      <p className="aviso">Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.</p>
    );
  return (
    <p className="aviso">
      {retirarEncaminhamento
        ? 'Encaminhada para conferência: para retirar o encaminhamento ou editar, abra o rascunho.'
        : 'Nenhuma decisão disponível para você neste documento.'}
    </p>
  );
}

export function RodapeDecisao({
  podeAbrirRascunho,
  emitida,
  onAbrirNoAssistente,
  onVoltar,
}: {
  podeAbrirRascunho: boolean;
  emitida: boolean;
  onAbrirNoAssistente: () => void;
  onVoltar: () => void;
}): JSX.Element {
  return (
    <div className="acoes">
      {podeAbrirRascunho && !emitida && (
        <button type="button" className="secundario" onClick={onAbrirNoAssistente}>
          Abrir o rascunho
        </button>
      )}
      {!emitida && (
        <button type="button" className="secundario" onClick={onVoltar}>
          Voltar à lista
        </button>
      )}
    </div>
  );
}
