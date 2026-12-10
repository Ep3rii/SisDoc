import type { DocumentoDtc } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { AvisoDoTipo } from '../../compartilhado/aviso-aprovacao-modelo';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { FaixaDevolucaoDtc } from '../devolucao-dtc';
import type { PropsParteAssistenteDtc } from './use-assistente-dtc';

/** Situação do rascunho logo abaixo do título: nova, conferida ou rascunho (encaminhado ou não), com a revisão. */
function situacaoDoRascunho(documento: DocumentoDtc | null, conferida: boolean, encaminhado: boolean): string {
  if (!documento) return 'DTC nova: nada é gravado até você salvar.';
  if (conferida) return `Conferida — revisão ${documento.revisao}. A emissão é feita na revisão, em Conferidas.`;
  return `${encaminhado ? 'Rascunho encaminhado' : 'Rascunho'} — revisão ${documento.revisao}. Ainda não conferido nem emitido.`;
}

/** Cabeçalho do assistente: título e saída, identificação do servidor, situação, aviso do tipo, devolução e conflito. */
export function CabecalhoAssistenteDtc({ assistente }: PropsParteAssistenteDtc): JSX.Element {
  const { documento, encaminhamento, conferida } = assistente;
  return (
    <>
      <div className="cabecalho-assistente">
        <div>
          <p className="identificador-documento">{assistente.rotulo} · declaração de tempo de contribuição</p>
          <h2 id={`${assistente.id}-titulo`} ref={assistente.titulo} tabIndex={-1}>
            {assistente.rotulo} — {assistente.nomeTela}
          </h2>
        </div>
        <button type="button" className="secundario" disabled={assistente.ocupado !== null} onClick={assistente.fechar}>
          {assistente.props.rotuloFechar}
        </button>
      </div>
      <IdentificacaoServidorDtc assistente={assistente} />
      <p>{situacaoDoRascunho(documento, conferida, Boolean(encaminhamento))}</p>
      <AvisoDoTipo tipo={assistente.props.tipo} />
      {assistente.aindaDevolvida && documento && !encaminhamento && !conferida && assistente.autorDoRascunho && (
        <FaixaDevolucaoDtc
          id={documento.id}
          revisao={documento.revisao}
          onIrParaEtapa={assistente.podeEditar ? () => assistente.irPara('periodos') : null}
        />
      )}
      {assistente.conflito && <AvisoConflitoDtc assistente={assistente} conflito={assistente.conflito} />}
    </>
  );
}

function IdentificacaoServidorDtc({ assistente }: PropsParteAssistenteDtc): JSX.Element {
  const { documento, fonteEdicao, fonteOriginal, numeroVinculo } = assistente;
  const servidor = assistente.props.servidor;
  const admissao = documento?.admissao ?? fonteOriginal?.admissao;
  return (
    <p>
      {assistente.nomeTela} — matrícula{' '}
      <span className="nowrap">{documento?.matricula ?? fonteEdicao?.matricula ?? servidor.matricula}</span>
      {numeroVinculo !== null ? ` · vínculo ${numeroVinculo}` : ''}. Admissão na fonte:{' '}
      {admissao ? dataTabela(admissao) : 'não informada'}.
    </p>
  );
}

/** Edição concorrente: nada foi gravado; "Recarregar a DTC" relê a revisão atual, se o operador aceitar descartar. */
function AvisoConflitoDtc({ assistente, conflito }: PropsParteAssistenteDtc & { conflito: string }): JSX.Element {
  const { props } = assistente;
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
