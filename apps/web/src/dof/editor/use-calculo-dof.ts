import type { RascunhoDof, SolicitarCalculoDof } from '@sisdoc/contratos';
import { useMemo } from 'react';
import { hojeEmSaoPaulo } from '../../compartilhado/datas-tabela';
import type { LancamentosDof } from './use-lancamentos-dof';
import {
  anosDoPeriodo,
  celulasVazias,
  montarPedidoDof,
  periodoDoCalculo,
  previaLocalDof,
  type EntradaPedidoDof,
} from './pedido-dof';
import type { PreviaLocal } from './tipos-editor-dof';

export type EntradaCalculoDof = LancamentosDof & {
  pessoaId: string;
  vinculoId: string;
  /** Admissão da fonte, antes dos ajustes do cadastro. */
  admissao: string | null;
  rascunho: RascunhoDof | null;
};

export type CalculoDof = {
  admissaoAtual: string | null;
  inicioEfetivo: string;
  periodoValido: boolean;
  anos: number[];
  vazios: string[];
  vaziosPendentes: string[];
  acumuladoNecessario: boolean;
  comAjustes: boolean;
  pedido: SolicitarCalculoDof | null;
  previaLocal: PreviaLocal;
};

/** O pedido só muda de identidade quando um dos dados de que depende muda: a prévia local se apoia nisso. */
function usePedidoDof(entrada: EntradaPedidoDof): SolicitarCalculoDof | null {
  return useMemo(
    () =>
      montarPedidoDof({
        periodoValido: entrada.periodoValido,
        admissaoAtual: entrada.admissaoAtual,
        vazios: entrada.vazios,
        vaziosConfirmados: entrada.vaziosConfirmados,
        pessoaId: entrada.pessoaId,
        vinculoId: entrada.vinculoId,
        inicio: entrada.inicio,
        fim: entrada.fim,
        anos: entrada.anos,
        abrangencias: entrada.abrangencias,
        valores: entrada.valores,
        acumuladoNecessario: entrada.acumuladoNecessario,
        anteriorTs: entrada.anteriorTs,
        anteriorPf: entrada.anteriorPf,
        origemAnterior: entrada.origemAnterior,
        comAjustes: entrada.comAjustes,
        ajustesCadastro: entrada.ajustesCadastro,
      }),
    [
      entrada.periodoValido,
      entrada.admissaoAtual,
      entrada.vazios,
      entrada.vaziosConfirmados,
      entrada.pessoaId,
      entrada.vinculoId,
      entrada.inicio,
      entrada.fim,
      entrada.anos,
      entrada.abrangencias,
      entrada.valores,
      entrada.acumuladoNecessario,
      entrada.anteriorTs,
      entrada.anteriorPf,
      entrada.origemAnterior,
      entrada.comAjustes,
      entrada.ajustesCadastro,
    ],
  );
}

/** Período, tabela anual, vazios, pedido e totais ao vivo, recalculados só quando o que os define muda. */
export function useCalculoDof(lancamentos: EntradaCalculoDof): CalculoDof {
  const admissaoAtual = lancamentos.ajustesCadastro.admissao ?? lancamentos.admissao;
  const { inicioEfetivo, periodoValido } = periodoDoCalculo(admissaoAtual, lancamentos.inicio, lancamentos.fim);
  const anos = useMemo(
    () => anosDoPeriodo(periodoValido, inicioEfetivo, lancamentos.fim),
    [periodoValido, inicioEfetivo, lancamentos.fim],
  );
  const vazios = useMemo(() => celulasVazias(anos, lancamentos.valores), [anos, lancamentos.valores]);
  const vaziosPendentes = vazios.filter((chave) => !lancamentos.vaziosConfirmados.has(chave));
  const acumuladoNecessario = Boolean(admissaoAtual && inicioEfetivo > admissaoAtual);
  const comAjustes =
    Object.keys(lancamentos.ajustesCadastro).length > 0 || lancamentos.rascunho?.entrada.ajustesCadastro !== undefined;
  const pedido = usePedidoDof({
    ...lancamentos,
    admissaoAtual,
    periodoValido,
    anos,
    vazios,
    acumuladoNecessario,
    comAjustes,
  });
  const previaLocal = useMemo(
    () => previaLocalDof(admissaoAtual, periodoValido, vaziosPendentes.length, pedido, hojeEmSaoPaulo()),
    [admissaoAtual, periodoValido, vaziosPendentes.length, pedido],
  );
  return {
    admissaoAtual,
    inicioEfetivo,
    periodoValido,
    anos,
    vazios,
    vaziosPendentes,
    acumuladoNecessario,
    comAjustes,
    pedido,
    previaLocal,
  };
}
