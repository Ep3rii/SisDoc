import type { JSX } from 'react';
import { avisoDoTipo } from '../../compartilhado/aviso-aprovacao-modelo';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import { rotuloTipo, type ItemDocumento } from '../../documentos/item-documento';
import { ConteudoPrevia, DadosDocumentoRevisao } from '../dados-revisao';
import type { Entrada } from './entradas-fila';
import type { FilaEmissaoEstado } from './use-fila-emissao';

type Props = {
  id: string;
  fila: FilaEmissaoEstado;
  atual: Entrada;
  item: ItemDocumento;
  onVoltar: () => void;
  onLimpar: () => void;
};

function BotoesDecisaoFila({ id, fila, atual, item }: Omit<Props, 'onVoltar' | 'onLimpar'>): JSX.Element {
  const { ocupado, motivoAutorizar, motivoPular } = fila;
  return (
    <div className="acoes acoes-decisao">
      <button
        type="button"
        disabled={motivoAutorizar !== null || ocupado !== null}
        aria-describedby={motivoAutorizar ? `${id}-motivo` : undefined}
        onClick={() => void fila.autorizar()}
      >
        {ocupado === 'emitir' ? 'Emitindo...' : 'Revisei e autorizo: emitir'}
      </button>
      <button
        type="button"
        className="secundario"
        disabled={ocupado !== null || atual.incerta}
        aria-describedby={motivoPular ? `${id}-motivo-pular` : undefined}
        onClick={fila.pular}
      >
        Pular
      </button>
      {item.acoes.devolver && (
        <button type="button" className="secundario" disabled={ocupado !== null} onClick={() => void fila.devolver()}>
          {ocupado === 'devolver' ? 'Devolvendo...' : 'Devolver'}
        </button>
      )}
    </div>
  );
}

function DecisaoFila({ id, fila, atual, item, onVoltar }: Omit<Props, 'onLimpar'>): JSX.Element {
  const { previa, prontaPrevia, ocupado } = fila;
  return (
    <div className="painel-decisao">
      <p className="identificador-documento" aria-live="polite">
        Documento {fila.posicao} de {fila.naFila.length}
      </p>
      <h3 ref={fila.tituloItem} tabIndex={-1}>
        {rotuloTipo(item.tipo)} — {item.nome}
      </h3>
      <DadosDocumentoRevisao item={item} comEncaminhamento={false} />
      {prontaPrevia && previa && previa.avisos.length > 0 && (
        <ul className="alertas-revisao">
          {previa.avisos.map((texto) => (
            <li key={texto}>{texto}</li>
          ))}
        </ul>
      )}
      {atual.erro && (
        <p className="aviso erro" role="alert">
          {atual.erro}
        </p>
      )}
      <BotoesDecisaoFila id={id} fila={fila} atual={atual} item={item} />
      <MotivoBloqueio id={`${id}-motivo`} motivo={fila.motivoAutorizar} />
      <MotivoBloqueio id={`${id}-motivo-pular`} motivo={fila.motivoPular} />
      <div className="acoes">
        <button type="button" className="secundario" disabled={ocupado !== null} onClick={onVoltar}>
          Interromper e voltar a Conferidas
        </button>
      </div>
    </div>
  );
}

/** O documento atual da fila: a prévia à esquerda e a autorização à direita. */
export function DocumentoFila(props: Props): JSX.Element {
  const { fila, item, onLimpar } = props;
  return (
    <div className="revisao-corpo">
      <div className="painel-previa previa-documento">
        {avisoDoTipo(item.tipo) && <p>{avisoDoTipo(item.tipo)}</p>}
        <ConteudoPrevia
          falha={fila.falhaPrevia}
          tituloErro="Não foi possível carregar a prévia deste documento."
          html={fila.prontaPrevia && fila.previa ? fila.previa.html : null}
          rotulo={rotuloTipo(item.tipo)}
          onTentarDeNovo={() => {
            onLimpar();
            fila.setVersaoPrevia((atualVersao) => atualVersao + 1);
          }}
        />
      </div>
      <DecisaoFila {...props} />
    </div>
  );
}
