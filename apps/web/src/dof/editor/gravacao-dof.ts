import {
  criarRascunhoDofSchema,
  salvarRascunhoDofSchema,
  type BlocoRascunhoDof,
  type CriarRascunhoDof,
  type RascunhoDof,
  type SalvarRascunhoDof,
  type SolicitarCalculoDof,
} from '@sisdoc/contratos';
import type { RefObject } from 'react';
import { api, ErroApi } from '../../infraestrutura/api';
import { retrato, type EstadoCalculoDof } from './comparacao-dof';
import type { FontesPreviaDof } from './previa-editor-dof';
import type { BloqueioSalvar, Gesto } from './tipos-editor-dof';
import type { EtapaEditorDof } from './use-etapa-dof';
import type { LancamentosDof } from './use-lancamentos-dof';
import type { RascunhoEmEdicaoDof } from './use-rascunho-em-edicao-dof';

const SEM_CONEXAO = 'Não foi possível confirmar a gravação. Reabra seus rascunhos e confira antes de tentar novamente.';

/**
 * Retrato do render em que o gesto começou: valores, setters e refs. Os gestos leem os valores daqui (nunca dos
 * refs), para que a resposta atrasada compare e grave o que foi enviado, não o que veio depois.
 */
export type EntradaGestosDof = Pick<EtapaEditorDof, 'irPara'> &
  Pick<LancamentosDof, 'ajustesCadastro' | 'setAbrangencias' | 'setDestacarVazios'> &
  Pick<FontesPreviaDof, 'fonteCompleta'> &
  Omit<RascunhoEmEdicaoDof, 'base' | 'previaRevisada'> & {
    id: string;
    csrf: string;
    podeSalvar: boolean;
    edicaoIndisponivel: boolean;
    naoSalvo: boolean;
    bloqueioSalvar: BloqueioSalvar | null;
    pedido: SolicitarCalculoDof | null;
    admissaoAtual: string | null;
    processoEfetivo: string | null;
    calculoAlterado: boolean;
    blocosAlterados: boolean;
    processoAlterado: boolean;
    anosExcluidos: number[];
    estadoCalculo: EstadoCalculoDof;
    ativa: RefObject<boolean>;
    onSalvo?: (rascunho: RascunhoDof) => void;
    onErro: (erro: unknown) => void;
    onLimpar: () => void;
  };

export type ContextoGestosDof = EntradaGestosDof & {
  avisarSalvo: RefObject<((rascunho: RascunhoDof) => void) | undefined>;
  /** Valores na tela agora (não os da renderização em que o gesto começou): a resposta não sobrescreve o que veio depois. */
  blocosNaTela: RefObject<BlocoRascunhoDof[]>;
  processoNaTela: RefObject<{ processo: string; removerProcesso: boolean }>;
  salvando: RefObject<boolean>;
  chaveEmissao: RefObject<{ revisao: number; valor: string } | null>;
};

/** Os dois passos de que os gestos compostos dependem, ambos do mesmo render. */
export type PassosGravacaoDof = {
  gravar: (gesto?: Gesto) => Promise<RascunhoDof | null>;
  aplicarSalvo: (salvo: RascunhoDof) => void;
};

/**
 * Novo ponto de partida depois de gravar. A base passa a ser o retrato do que foi enviado (os valores da renderização
 * em que o gesto começou); o que o operador digitou enquanto a gravação corria continua na tela como "não salvo"
 * (achado 1 da revisão: a resposta atrasada não sobrescreve um estado mais novo).
 */
export function criarAplicarSalvo(ctx: ContextoGestosDof): (salvo: RascunhoDof) => void {
  return (salvo) => {
    const blocosMudaramDepois = ctx.blocosNaTela.current !== ctx.blocos;
    const processoMudouDepois =
      ctx.processoNaTela.current.processo !== ctx.processo ||
      ctx.processoNaTela.current.removerProcesso !== ctx.removerProcesso;
    ctx.substituirRascunho(salvo);
    if (!blocosMudaramDepois) ctx.setBlocos(salvo.blocos);
    if (!processoMudouDepois) {
      ctx.setProcesso(salvo.processo ?? '');
      ctx.setRemoverProcesso(false);
    }
    ctx.setMotivo('');
    ctx.setConfirmouRemocao(false);
    ctx.setAbrangencias(Object.fromEntries(salvo.entrada.anos.map((ano) => [ano.ano, ano.abrangencia])));
    ctx.setBase({
      calculo: retrato(ctx.estadoCalculo),
      blocos: retrato(blocosMudaramDepois ? ctx.blocos : salvo.blocos),
    });
    ctx.avisarSalvo.current?.(salvo);
  };
}

function corpoCriacaoDof(ctx: ContextoGestosDof): CriarRascunhoDof {
  const criacao = criarRascunhoDofSchema.safeParse({
    calculo: ctx.pedido,
    admissaoEsperada: ctx.admissaoAtual,
    ...(ctx.blocos.length ? { blocos: ctx.blocos } : {}),
    ...(ctx.processoEfetivo ? { processo: ctx.processoEfetivo } : {}),
  });
  if (!criacao.success) throw new ErroApi(400, 'Confira o período, os dias anuais, os textos e o número do processo.');
  return criacao.data;
}

/** `PATCH /documentos/:id/completo` só com as seções alteradas e o motivo; devolve o rascunho relido. */
async function salvarAlteracaoDof(ctx: ContextoGestosDof, rascunho: RascunhoDof): Promise<RascunhoDof> {
  const corpo: Record<string, unknown> = { revisao: rascunho.revisao, motivo: ctx.motivo };
  if (ctx.calculoAlterado) {
    corpo.calculo = ctx.pedido;
    corpo.admissaoEsperada = ctx.admissaoAtual;
    if (ctx.anosExcluidos.length) corpo.anosRemovidosConfirmados = ctx.anosExcluidos;
  }
  if (ctx.blocosAlterados) corpo.blocos = ctx.blocos;
  if (ctx.processoAlterado) {
    corpo.processo = ctx.processoEfetivo;
    if (ctx.removerProcesso) corpo.confirmarRemocaoProcesso = true;
  }
  const dados = salvarRascunhoDofSchema.safeParse(corpo);
  if (!dados.success) throw new ErroApi(400, dados.error.issues[0]?.message ?? 'Confira as alterações e o motivo.');
  const resposta = await api.salvarRascunhoDof(ctx.csrf, rascunho.id, dados.data as SalvarRascunhoDof);
  const salvo = await api.obterRascunhoDof(resposta.documentoId);
  if (salvo.revisao !== resposta.revisao) {
    throw new ErroApi(409, 'O rascunho mudou logo depois de salvo. Reabra-o antes de continuar.');
  }
  return salvo;
}

function mensagemSalvo(salvo: RascunhoDof): string {
  return salvo.admissao !== salvo.resultado.admissaoConsiderada
    ? `Rascunho salvo na revisão ${salvo.revisao}, mas a admissão mudou na fonte. Confira os lançamentos.`
    : `Rascunho salvo na revisão ${salvo.revisao}. Ele não foi conferido nem emitido.`;
}

/** Bloqueio avisado na tela: destaca os vazios, se for o caso, e leva o operador ao campo a corrigir. */
function recusarGravacao(ctx: ContextoGestosDof, bloqueio: BloqueioSalvar): void {
  if (bloqueio.alvo === `${ctx.id}-vazios`) ctx.setDestacarVazios(true);
  ctx.onErro(new ErroApi(400, bloqueio.mensagem));
  if (bloqueio.alvo) ctx.irPara(bloqueio.etapa, bloqueio.alvo);
}

/**
 * A gravação única: `POST /documentos` no primeiro salvamento (sem motivo, D4) ou `PATCH /documentos/:id/completo`
 * com só as seções alteradas e um motivo. Devolve o rascunho gravado ou `null` (nada gravado; o motivo fica na tela).
 */
export async function gravarRascunhoDof(
  ctx: ContextoGestosDof,
  aplicarSalvo: (salvo: RascunhoDof) => void,
  gesto: Gesto,
): Promise<RascunhoDof | null> {
  const { rascunho } = ctx;
  if (rascunho && !ctx.naoSalvo) return rascunho;
  if (ctx.salvando.current) return null;
  if (ctx.bloqueioSalvar) {
    recusarGravacao(ctx, ctx.bloqueioSalvar);
    return null;
  }
  ctx.salvando.current = true;
  try {
    ctx.onLimpar();
    ctx.setMensagem('');
    ctx.setOcupado(gesto);
    const salvo = rascunho
      ? await salvarAlteracaoDof(ctx, rascunho)
      : await api.criarRascunhoDof(ctx.csrf, corpoCriacaoDof(ctx));
    if (!ctx.ativa.current) return null;
    aplicarSalvo(salvo);
    ctx.setMensagem(mensagemSalvo(salvo));
    return salvo;
  } catch (erro) {
    if (ctx.ativa.current)
      ctx.onErro(erro instanceof ErroApi && erro.status === 0 ? new ErroApi(0, SEM_CONEXAO) : erro);
    return null;
  } finally {
    ctx.salvando.current = false;
    if (ctx.ativa.current) ctx.setOcupado(null);
  }
}
