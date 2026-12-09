import type { JSX, Ref } from 'react';
import type { EditorDof } from '../use-editor-dof';
import { HistoricoPeriodo } from './historico-periodo';
import { DadosServidorDof, PeriodoDof } from './periodo-dof';
import { TabelaAnualDof } from './tabela-anual-dof';

/**
 * Etapa "Lançamentos" do assistente (fatia 10; US2 cenas 1 e 2): datas, acumulado anterior, tabela anual na largura
 * toda (gerada pelas datas, sem "Preparar" nem "Calcular"), legenda, totais ao vivo no rodapé e o painel do histórico,
 * só leitura. Enter desce para o ano seguinte; colar um bloco de valores preenche várias células. Nenhuma célula vira
 * zero sem a confirmação explícita (FR-012).
 */
export function EtapaLancamentos({
  e,
  pessoaId,
  vinculoId,
  titulo,
}: {
  e: EditorDof;
  pessoaId: string;
  vinculoId: string;
  titulo: Ref<HTMLHeadingElement>;
}): JSX.Element {
  const bloqueado = e.edicaoIndisponivel || !e.admissaoAtual;
  return (
    <>
      <h3 id={`${e.id}-titulo-lancamentos`} ref={titulo} tabIndex={-1}>
        1. Lançamentos
      </h3>
      <DadosServidorDof e={e} bloqueado={bloqueado} />
      <PeriodoDof e={e} bloqueado={bloqueado} />
      {!e.periodoValido && (
        <p id={`${e.id}-tabela`}>
          {e.admissaoAtual
            ? 'Informe o fim do período: a tabela anual aparece com um ano por linha.'
            : 'Admissão não informada na fonte: corrija o cadastro para calcular.'}
        </p>
      )}
      {e.periodoValido && <TabelaAnualDof e={e} bloqueado={bloqueado} />}
      <HistoricoPeriodo
        pessoaId={pessoaId}
        vinculoId={vinculoId}
        inicio={e.inicioEfetivo || e.inicio}
        fim={e.fim}
        onErro={e.onErro}
      />
    </>
  );
}
