import { useEffect, useId, useState, type JSX } from 'react';
import { useConfirmacao, type ItemResumo } from '../compartilhado/dialogo-confirmacao';
import { NOME_DOF } from '../compartilhado/glossario';
import { rotuloTipo, type ItemDocumento } from '../documentos/item-documento';
import { textoConferenciaItem } from '../documentos/texto-conferencia';
import { DadosDocumentoRevisao } from './dados-revisao';
import { BotoesDecisao } from './decisao/botoes-decisao';
import { alertasDecisao } from './decisao/motivos-decisao';
import {
  AlertasDecisao,
  AvisoModeloDecisao,
  AvisoSemDecisao,
  ResultadoEmissaoDecisao,
  RodapeDecisao,
} from './decisao/secoes-decisao';
import { useAcoesDecisao, type AcoesDecisao, type PropsPainelDecisao } from './decisao/use-acoes-decisao';
import { previaDoItem } from './previa-revisao';

/** Resumo do documento no diálogo da emissão (FR-031): a DOF com o nome por extenso. */
function resumoDecisao(item: ItemDocumento, rotulo: string): ItemResumo[] {
  const conferencia = textoConferenciaItem(item);
  return [
    ['Documento', item.tipo === 'DOF' ? `DOF — ${NOME_DOF}` : rotulo],
    ['Servidor', item.nome],
    [
      'Matrícula e vínculo',
      <>
        <span className="nowrap">{item.matricula}</span>
        {` · vínculo ${item.numeroVinculo}`}
      </>,
    ],
    [
      'Conferência',
      conferencia ?? 'Sem conferência anterior: a sua conferência fica registrada no mesmo ato da emissão.',
    ],
  ];
}

/** Depois dos alertas: o resultado da emissão, o aviso de indisponível ou os botões da decisão. */
function CorpoDecisao({
  id,
  rotulo,
  acoes,
  props,
  revisado,
  onRevisado,
}: {
  id: string;
  rotulo: string;
  acoes: AcoesDecisao;
  props: PropsPainelDecisao;
  revisado: boolean;
  onRevisado: (valor: boolean) => void;
}): JSX.Element {
  const { emissao, permissoes } = acoes;
  if (emissao)
    return (
      <ResultadoEmissaoDecisao
        id={id}
        rotulo={rotulo}
        emissao={emissao}
        tituloEmitida={acoes.tituloEmitida}
        proxima={props.proxima}
        onAbrirProxima={props.onAbrirProxima}
        onVoltar={props.onVoltar}
        onErro={props.onErro}
        onLimpar={props.onLimpar}
      />
    );
  if (props.indisponivel)
    return (
      <p className="aviso" role="status">
        Este documento mudou de situação e não está mais disponível para esta ação. Consulte as listas ou Documentos
        emitidos.
      </p>
    );
  return (
    <>
      <BotoesDecisao
        id={id}
        rotulo={rotulo}
        acoes={acoes}
        proxima={props.proxima}
        revisado={revisado}
        onRevisado={onRevisado}
      />
      {!permissoes.decide && !permissoes.podeDevolver && (
        <AvisoSemDecisao
          perfilSemDecisao={permissoes.perfilSemDecisao}
          retirarEncaminhamento={props.item.acoes.retirarEncaminhamento}
        />
      )}
    </>
  );
}

/**
 * Painel de decisão da revisão (fatia 11; FR-015, FR-018, FR-019, FR-031): dados do documento, alertas antes das ações
 * e só as ações que as flags da API dão a esta sessão (matriz + regra de linha). "Emitir" e "Devolver ao autor" passam
 * pelo diálogo único com o resumo do documento, nunca pela confirmação do navegador.
 */
export function PainelDecisao(props: PropsPainelDecisao): JSX.Element {
  const { item, previa, onVoltar } = props;
  const confirmar = useConfirmacao();
  const id = useId();
  const [revisado, setRevisado] = useState(false);
  const rotulo = rotuloTipo(item.tipo);
  const acoes = useAcoesDecisao(props, revisado, confirmar, () => resumoDecisao(item, rotulo));
  // Prévia nova (outra prova da fonte ou outro relatório de pendências, como depois de um 409 na mesma revisão): o
  // operador revisa de novo antes de conferir ou emitir; a marcação feita na prévia anterior não vale para esta.
  useEffect(() => {
    setRevisado(false);
  }, [previa]);

  const { situacao, permissoes, emissao } = acoes;
  const avisosPrevia = previaDoItem(previa, item) ? previa.avisos : [];
  return (
    <aside className="painel-decisao" aria-label="Decisão">
      <DadosDocumentoRevisao item={item} comEncaminhamento />
      {permissoes.podeEmitir && acoes.modeloSemAprovacao && (
        <AvisoModeloDecisao rotulo={rotulo} recusado={acoes.modeloRecusado} />
      )}
      <AlertasDecisao
        id={id}
        prontaPrevia={situacao.prontaPrevia}
        alertas={alertasDecisao(situacao.fonteAlterada, avisosPrevia)}
        pendencias={situacao.pendencias}
      />
      <CorpoDecisao id={id} rotulo={rotulo} acoes={acoes} props={props} revisado={revisado} onRevisado={setRevisado} />
      <RodapeDecisao
        podeAbrirRascunho={permissoes.podeAbrirRascunho}
        emitida={emissao !== null}
        onAbrirNoAssistente={props.onAbrirNoAssistente}
        onVoltar={onVoltar}
      />
    </aside>
  );
}
