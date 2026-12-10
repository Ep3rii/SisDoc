import { useId, type JSX } from 'react';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { EstadoConteudo } from '../compartilhado/estado-conteudo';
import { EMISSAO_INDISPONIVEL_MODELO } from '../compartilhado/glossario';
import { DocumentoFila } from './fila/documento-fila';
import { ForaDaFila, ResumoFila } from './fila/resumo-fila';
import { useFilaEmissao, type FilaEmissaoEstado, type PropsFilaEmissao } from './fila/use-fila-emissao';

/** O que a fila mostra depois de lida: os de fora, o documento atual ou o resumo, e o aviso de fila vazia. */
function ConteudoFila({
  id,
  fila,
  props,
}: {
  id: string;
  fila: FilaEmissaoEstado;
  props: PropsFilaEmissao;
}): JSX.Element {
  const { naFila, fora, atual, item } = fila;
  const { onVoltar, onErro, onLimpar } = props;
  return (
    <>
      {fora.length > 0 && <ForaDaFila id={id} quantidade={fora.length} />}
      {atual && item ? (
        <DocumentoFila id={id} fila={fila} atual={atual} item={item} onVoltar={onVoltar} onLimpar={onLimpar} />
      ) : (
        naFila.length > 0 && (
          <ResumoFila
            id={id}
            naFila={naFila}
            tituloResumo={fila.tituloResumo}
            onVoltar={onVoltar}
            onErro={onErro}
            onLimpar={onLimpar}
          />
        )
      )}
      {!naFila.length && (
        <EstadoConteudo
          tipo="vazio"
          texto="Nenhum documento selecionado continua em Conferidas."
          acao={
            <button type="button" className="secundario" onClick={onVoltar}>
              Voltar a Conferidas
            </button>
          }
        />
      )}
    </>
  );
}

/**
 * Fila de emissão (fatia 11; US3 cenas 3 e 4; FR-016, FR-017; contracts/listas-documentos.md §3): uma prévia por vez,
 * "Revisei e autorizo: emitir" (a autorização daquele documento, com a sua chave), "Pular" e "Devolver"; no fim, o
 * resumo com os números e a situação dos PDFs. Interrompida (F5, aba fechada), o que foi emitido continua emitido: os
 * emitidos saem de Conferidas e a fila os mostra fora dela, sem emitir de novo.
 */
export function FilaEmissao(props: PropsFilaEmissao): JSX.Element {
  const confirmar = useConfirmacao();
  const id = useId();
  const fila = useFilaEmissao(props, confirmar);
  const { entradas, falha, naFila } = fila;
  const modeloSemAprovacao = naFila.some((entrada) => entrada.item?.emissao?.motivo === 'modelo_sem_aprovacao');
  return (
    <section className="fila-emissao" aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`} ref={fila.titulo} tabIndex={-1}>
        Emissão em fila
      </h2>
      <p>
        Uma prévia por vez. "Revisei e autorizo: emitir" registra a autorização daquele documento; cada emissão tem
        número, registro e PDF próprios, e uma falha não desfaz as anteriores.
      </p>
      {modeloSemAprovacao && (
        <p className="aviso-situacao bloqueio-modelo">
          <strong>{EMISSAO_INDISPONIVEL_MODELO}</strong>. Há documento desta fila cujo modelo ainda não tem aprovação
          formal registrada.
        </p>
      )}
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível abrir a fila."
          detalhe={falha}
          onTentarDeNovo={() => {
            props.onLimpar();
            fila.setVersao((atual) => atual + 1);
          }}
        />
      ) : entradas === null ? (
        <EstadoConteudo tipo="carregando" texto="Carregando a fila..." />
      ) : !entradas.length ? (
        <EstadoConteudo
          tipo="vazio"
          texto="Nenhum documento selecionado para a fila."
          proximo='Selecione documentos em Conferidas e use "Revisar e emitir selecionadas".'
          acao={
            <button type="button" className="secundario" onClick={props.onVoltar}>
              Ir para Conferidas
            </button>
          }
        />
      ) : (
        <ConteudoFila id={id} fila={fila} props={props} />
      )}
    </section>
  );
}
