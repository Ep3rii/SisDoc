import type { RascunhoDof, SolicitarCalculoDof } from '@sisdoc/contratos';
import { useMemo } from 'react';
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
function usePedidoDof(e: EntradaPedidoDof): SolicitarCalculoDof | null {
  return useMemo(
    () =>
      montarPedidoDof({
        periodoValido: e.periodoValido,
        admissaoAtual: e.admissaoAtual,
        vazios: e.vazios,
        vaziosConfirmados: e.vaziosConfirmados,
        pessoaId: e.pessoaId,
        vinculoId: e.vinculoId,
        inicio: e.inicio,
        fim: e.fim,
        anos: e.anos,
        abrangencias: e.abrangencias,
        valores: e.valores,
        acumuladoNecessario: e.acumuladoNecessario,
        anteriorTs: e.anteriorTs,
        anteriorPf: e.anteriorPf,
        origemAnterior: e.origemAnterior,
        comAjustes: e.comAjustes,
        ajustesCadastro: e.ajustesCadastro,
      }),
    [
      e.periodoValido,
      e.admissaoAtual,
      e.vazios,
      e.vaziosConfirmados,
      e.pessoaId,
      e.vinculoId,
      e.inicio,
      e.fim,
      e.anos,
      e.abrangencias,
      e.valores,
      e.acumuladoNecessario,
      e.anteriorTs,
      e.anteriorPf,
      e.origemAnterior,
      e.comAjustes,
      e.ajustesCadastro,
    ],
  );
}

/** Período, tabela anual, vazios, pedido e totais ao vivo, recalculados só quando o que os define muda. */
export function useCalculoDof(l: EntradaCalculoDof): CalculoDof {
  const admissaoAtual = l.ajustesCadastro.admissao ?? l.admissao;
  const { inicioEfetivo, periodoValido } = periodoDoCalculo(admissaoAtual, l.inicio, l.fim);
  const anos = useMemo(() => anosDoPeriodo(periodoValido, inicioEfetivo, l.fim), [periodoValido, inicioEfetivo, l.fim]);
  const vazios = useMemo(() => celulasVazias(anos, l.valores), [anos, l.valores]);
  const vaziosPendentes = vazios.filter((chave) => !l.vaziosConfirmados.has(chave));
  const acumuladoNecessario = Boolean(admissaoAtual && inicioEfetivo > admissaoAtual);
  const comAjustes = Object.keys(l.ajustesCadastro).length > 0 || l.rascunho?.entrada.ajustesCadastro !== undefined;
  const pedido = usePedidoDof({ ...l, admissaoAtual, periodoValido, anos, vazios, acumuladoNecessario, comAjustes });
  const previaLocal = useMemo(
    () => previaLocalDof(admissaoAtual, periodoValido, vaziosPendentes.length, pedido),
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
