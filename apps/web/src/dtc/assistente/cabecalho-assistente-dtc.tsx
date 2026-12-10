import type { DocumentoDtc } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { AvisoDoTipo } from '../../compartilhado/aviso-aprovacao-modelo';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { FaixaDevolucaoDtc } from '../devolucao-dtc';
import type { EstadoAssistenteDtc } from './use-assistente-dtc';

type PropsComEstado = { e: EstadoAssistenteDtc };

/** Situação do rascunho logo abaixo do título: nova, conferida ou rascunho (encaminhado ou não), com a revisão. */
function situacaoDoRascunho(documento: DocumentoDtc | null, conferida: boolean, encaminhado: boolean): string {
  if (!documento) return 'DTC nova: nada é gravado até você salvar.';
  if (conferida) return `Conferida — revisão ${documento.revisao}. A emissão é feita na revisão, em Conferidas.`;
  return `${encaminhado ? 'Rascunho encaminhado' : 'Rascunho'} — revisão ${documento.revisao}. Ainda não conferido nem emitido.`;
}

/** Cabeçalho do assistente: título e saída, identificação do servidor, situação, aviso do tipo, devolução e conflito. */
export function CabecalhoAssistenteDtc({ e }: PropsComEstado): JSX.Element {
  const { documento, encaminhamento, conferida } = e;
  return (
    <>
      <div className="cabecalho-assistente">
        <div>
          <p className="identificador-documento">{e.rotulo} · declaração de tempo de contribuição</p>
          <h2 id={`${e.id}-titulo`} ref={e.titulo} tabIndex={-1}>
            {e.rotulo} — {e.nomeTela}
          </h2>
        </div>
        <button type="button" className="secundario" disabled={e.ocupado !== null} onClick={e.fechar}>
          {e.props.rotuloFechar}
        </button>
      </div>
      <IdentificacaoServidorDtc e={e} />
      <p>{situacaoDoRascunho(documento, conferida, Boolean(encaminhamento))}</p>
      <AvisoDoTipo tipo={e.props.tipo} />
      {e.aindaDevolvida && documento && !encaminhamento && !conferida && e.autorDoRascunho && (
        <FaixaDevolucaoDtc
          id={documento.id}
          revisao={documento.revisao}
          onIrParaEtapa={e.podeEditar ? () => e.irPara('periodos') : null}
        />
      )}
      {e.conflito && <AvisoConflitoDtc e={e} conflito={e.conflito} />}
    </>
  );
}

function IdentificacaoServidorDtc({ e }: PropsComEstado): JSX.Element {
  const { documento, fonteEdicao, fonteOriginal, numeroVinculo } = e;
  const servidor = e.props.servidor;
  const admissao = documento?.admissao ?? fonteOriginal?.admissao;
  return (
    <p>
      {e.nomeTela} — matrícula{' '}
      <span className="nowrap">{documento?.matricula ?? fonteEdicao?.matricula ?? servidor.matricula}</span>
      {numeroVinculo !== null ? ` · vínculo ${numeroVinculo}` : ''}. Admissão na fonte:{' '}
      {admissao ? dataTabela(admissao) : 'não informada'}.
    </p>
  );
}

/** Edição concorrente: nada foi gravado; "Recarregar a DTC" relê a revisão atual, se o operador aceitar descartar. */
function AvisoConflitoDtc({ e, conflito }: PropsComEstado & { conflito: string }): JSX.Element {
  const { props } = e;
  return (
    <div className="aviso erro conflito-edicao" role="alert">
      <p>
        <strong>Esta DTC foi alterada em outra aba ou por outra pessoa depois que você a abriu.</strong> Nada foi
        gravado nem sobrescrito; o que você digitou continua nesta tela. Recarregue a DTC para ver a revisão atual e
        refaça as alterações.
      </p>
      <p className="detalhe-conflito">{conflito}</p>
      {props.onRecarregar && (
        <button
          type="button"
          className="secundario"
          onClick={() => {
            if (!props.confirmarSaida()) return;
            props.onPendente(false);
            props.onRecarregar?.();
          }}
        >
          Recarregar a DTC
        </button>
      )}
    </div>
  );
}
