import type { SituacaoEmissao } from '@sisdoc/contratos';
import { useState, type JSX, type RefObject } from 'react';
import { useAcompanhamentoPdf } from '../../documentos/acompanhamento-pdf';
import { baixarPdfEmissao, rotuloPdf } from '../../documentos/emissao';
import { rotuloTipo } from '../../documentos/item-documento';
import { textoResultadoFila, type Entrada, type Resultado } from './entradas-fila';

/** Situação do PDF de uma emissão no resumo, acompanhada até ficar disponível ou falhar de vez. */
function SituacaoPdf({
  inicial,
  onErro,
  onLimpar,
}: {
  inicial: SituacaoEmissao;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
}): JSX.Element {
  const [situacao, setSituacao] = useState(inicial);
  const [baixando, setBaixando] = useState(false);
  useAcompanhamentoPdf(situacao, setSituacao, onErro);
  return (
    <>
      {rotuloPdf(situacao)}
      {situacao.pdf.disponivel && (
        <button
          type="button"
          className="secundario botao-linha"
          disabled={baixando}
          aria-label={`Baixar PDF da emissão ${situacao.numero}`}
          onClick={() => {
            onLimpar();
            setBaixando(true);
            baixarPdfEmissao(situacao.emissaoId)
              .catch(onErro)
              .finally(() => setBaixando(false));
          }}
        >
          {baixando ? 'Baixando...' : 'Baixar PDF'}
        </button>
      )}
    </>
  );
}

/** Os selecionados que saíram de Conferidas: visíveis, e nunca emitidos de novo por aqui. */
export function ForaDaFila({ id, quantidade }: { id: string; quantidade: number }): JSX.Element {
  return (
    <section className="fora-da-fila" aria-labelledby={`${id}-fora`}>
      <h3 id={`${id}-fora`}>Fora da fila ({quantidade})</h3>
      <p>
        Não está mais em Conferidas:{' '}
        {quantidade === 1
          ? 'um documento selecionado pode ter sido emitido, devolvido ou alterado'
          : `${quantidade} documentos selecionados podem ter sido emitidos, devolvidos ou alterados`}
        . Nada foi emitido de novo; consulte Documentos emitidos.
      </p>
    </section>
  );
}

function LinhaResumoFila({
  entrada,
  onErro,
  onLimpar,
}: {
  entrada: Entrada;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
}): JSX.Element {
  return (
    <tr>
      <td>
        {rotuloTipo(entrada.item!.tipo)} — {entrada.item!.nome} ·{' '}
        <span className="nowrap">{entrada.item!.matricula}</span>
      </td>
      <td>{textoResultadoFila(entrada)}</td>
      <td>{entrada.situacao ? <SituacaoPdf inicial={entrada.situacao} onErro={onErro} onLimpar={onLimpar} /> : '—'}</td>
    </tr>
  );
}

/** Resumo da fila concluída: a contagem por resultado e, por documento, o número e a situação do PDF. */
export function ResumoFila({
  id,
  naFila,
  tituloResumo,
  onVoltar,
  onErro,
  onLimpar,
}: {
  id: string;
  naFila: Entrada[];
  tituloResumo: RefObject<HTMLHeadingElement | null>;
  onVoltar: () => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
}): JSX.Element {
  const contar = (resultado: Resultado): number => naFila.filter((entrada) => entrada.resultado === resultado).length;
  return (
    <section className="resumo-fila" aria-labelledby={`${id}-resumo`}>
      <h3 id={`${id}-resumo`} ref={tituloResumo} tabIndex={-1}>
        Resumo da fila
      </h3>
      <p role="status">{`Emitidas: ${contar('emitida')} · Puladas: ${contar('pulada')} · Devolvidas: ${contar('devolvida')} · Não emitidas: ${contar('nao_emitida')}`}</p>
      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th scope="col">Documento</th>
              <th scope="col">Resultado</th>
              <th scope="col">Situação do PDF</th>
            </tr>
          </thead>
          <tbody>
            {naFila.map((entrada) => (
              <LinhaResumoFila key={entrada.id} entrada={entrada} onErro={onErro} onLimpar={onLimpar} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="acoes">
        <button type="button" onClick={onVoltar}>
          Voltar a Conferidas
        </button>
      </div>
    </section>
  );
}
