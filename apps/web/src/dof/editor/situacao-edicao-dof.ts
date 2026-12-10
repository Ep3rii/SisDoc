import type { BlocoRascunhoDof, RascunhoDof, SolicitarCalculoDof } from '@sisdoc/contratos';
import { mesmoPedido, retrato, type EstadoCalculoDof } from './comparacao-dof';
import type { BaseGravadaDof } from './use-rascunho-em-edicao-dof';

export type EntradaSituacaoDof = {
  rascunho: RascunhoDof | null;
  anos: number[];
  estadoCalculo: EstadoCalculoDof;
  base: BaseGravadaDof;
  pedido: SolicitarCalculoDof | null;
  admissaoAtual: string | null;
  blocos: BlocoRascunhoDof[];
  processo: string;
  removerProcesso: boolean;
  somenteLeitura: boolean;
};

export type SituacaoEdicaoDof = {
  anosExcluidos: number[];
  calculoAlterado: boolean;
  blocosAlterados: boolean;
  processoAlterado: boolean;
  naoSalvo: boolean;
  edicaoIndisponivel: boolean;
  exigeMotivo: boolean;
};

/** O que mudou desde a última gravação e se o rascunho ainda pode ser editado. */
export function situacaoEdicaoDof(entrada: EntradaSituacaoDof): SituacaoEdicaoDof {
  const { rascunho, pedido } = entrada;
  const anosExcluidos = rascunho
    ? rascunho.entrada.anos.map((ano) => ano.ano).filter((ano) => !entrada.anos.includes(ano))
    : [];
  // Com rascunho e pedido válido, o "alterado" do cálculo é o do pedido normalizado (o que a API compara), não o do
  // texto da tela; enquanto o pedido estiver incompleto, vale o retrato do que foi digitado.
  const calculoAlterado =
    retrato(entrada.estadoCalculo) !== entrada.base.calculo &&
    !(
      rascunho &&
      pedido &&
      entrada.admissaoAtual === rascunho.resultado.admissaoConsiderada &&
      mesmoPedido(pedido, rascunho.entrada)
    );
  const blocosAlterados = retrato(entrada.blocos) !== entrada.base.blocos;
  const processoAlterado =
    entrada.removerProcesso || entrada.processo.trim().toUpperCase() !== (rascunho?.processo ?? '');
  const naoSalvo = calculoAlterado || blocosAlterados || processoAlterado;
  const edicaoIndisponivel = entrada.somenteLeitura || Boolean(rascunho?.encaminhamento);
  const exigeMotivo = Boolean(rascunho) && naoSalvo;
  return {
    anosExcluidos,
    calculoAlterado,
    blocosAlterados,
    processoAlterado,
    naoSalvo,
    edicaoIndisponivel,
    exigeMotivo,
  };
}
