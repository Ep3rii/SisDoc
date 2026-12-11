import type { JSX } from 'react';
import { EstadoConteudo } from '../compartilhado/estado-conteudo';
import { PreviaDocumento } from '../compartilhado/previa-documento';
import { dataCivil } from '../documentos/texto-conferencia';
import type { ItemDocumento } from '../documentos/item-documento';
import { textoConferenciaItem } from '../documentos/texto-conferencia';

/**
 * Dados do documento em decisão, iguais na revisão e na fila: matrícula e vínculo, autor e conferência vigente. A
 * revisão mostra também o encaminhamento.
 */
export function DadosDocumentoRevisao({
  item,
  comEncaminhamento,
}: {
  item: ItemDocumento;
  comEncaminhamento: boolean;
}): JSX.Element {
  const conferencia = textoConferenciaItem(item);
  return (
    <dl className="dados-servidor dados-revisao">
      <div>
        <dt>Matrícula e vínculo</dt>
        <dd>
          <span className="nowrap">{item.matricula}</span> · vínculo {item.numeroVinculo}
        </dd>
      </div>
      <div>
        <dt>Autor</dt>
        <dd>{item.autorNome}</dd>
      </div>
      {comEncaminhamento && item.encaminhamento && (
        <div>
          <dt>Encaminhamento</dt>
          <dd>{`Encaminhada a ${item.encaminhamento.destinatarioNome} em ${dataCivil(item.encaminhamento.encaminhadoEm)}`}</dd>
        </div>
      )}
      {conferencia && (
        <div>
          <dt>Conferência</dt>
          <dd>{conferencia}</dd>
        </div>
      )}
    </dl>
  );
}

/** Prévia do documento em decisão: a falha com "Tentar de novo", a prévia pronta (`html`) ou o carregamento. */
export function ConteudoPrevia({
  falha,
  tituloErro,
  html,
  rotulo,
  onTentarDeNovo,
}: {
  falha: string | null;
  tituloErro: string;
  /** HTML da prévia desta revisão do item; `null` enquanto carrega. */
  html: string | null;
  rotulo: string;
  onTentarDeNovo: () => void;
}): JSX.Element {
  if (falha !== null)
    return <EstadoConteudo tipo="erro" titulo={tituloErro} detalhe={falha} onTentarDeNovo={onTentarDeNovo} />;
  if (html !== null) return <PreviaDocumento titulo={`Prévia da ${rotulo}`} html={html} />;
  return <EstadoConteudo tipo="carregando" texto="Carregando a prévia..." />;
}
