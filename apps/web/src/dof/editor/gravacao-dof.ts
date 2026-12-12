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
import type { ChaveEmissaoRevisao } from '../../compartilhado/chave-emissao';
import { erroSemResposta } from '../../compartilhado/erro-gesto-composto';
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
  chaveEmissao: RefObject<ChaveEmissaoRevisao | null>;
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
export function criarAplicarSalvo(contexto: ContextoGestosDof): (salvo: RascunhoDof) => void {
  return (salvo) => {
    const blocosMudaramDepois = contexto.blocosNaTela.current !== contexto.blocos;
    const processoMudouDepois =
      contexto.processoNaTela.current.processo !== contexto.processo ||
      contexto.processoNaTela.current.removerProcesso !== contexto.removerProcesso;
    contexto.substituirRascunho(salvo);
    if (!blocosMudaramDepois) contexto.setBlocos(salvo.blocos);
    if (!processoMudouDepois) {
      contexto.setProcesso(salvo.processo ?? '');
      contexto.setRemoverProcesso(false);
    }
    contexto.setMotivo('');
    contexto.setConfirmouRemocao(false);
    contexto.setAbrangencias(Object.fromEntries(salvo.entrada.anos.map((ano) => [ano.ano, ano.abrangencia])));
    contexto.setBase({
      calculo: retrato(contexto.estadoCalculo),
      blocos: retrato(blocosMudaramDepois ? contexto.blocos : salvo.blocos),
    });
    contexto.avisarSalvo.current?.(salvo);
  };
}

function corpoCriacaoDof(contexto: ContextoGestosDof): CriarRascunhoDof {
  const criacao = criarRascunhoDofSchema.safeParse({
    calculo: contexto.pedido,
    admissaoEsperada: contexto.admissaoAtual,
    ...(contexto.blocos.length ? { blocos: contexto.blocos } : {}),
    ...(contexto.processoEfetivo ? { processo: contexto.processoEfetivo } : {}),
  });
  if (!criacao.success) throw new ErroApi(400, 'Confira o período, os dias anuais, os textos e o número do processo.');
  return criacao.data;
}

/** `PATCH /documentos/:id/completo` só com as seções alteradas e o motivo; devolve o rascunho relido. */
async function salvarAlteracaoDof(contexto: ContextoGestosDof, rascunho: RascunhoDof): Promise<RascunhoDof> {
  const corpo: Record<string, unknown> = { revisao: rascunho.revisao, motivo: contexto.motivo };
  if (contexto.calculoAlterado) {
    corpo.calculo = contexto.pedido;
    corpo.admissaoEsperada = contexto.admissaoAtual;
    if (contexto.anosExcluidos.length) corpo.anosRemovidosConfirmados = contexto.anosExcluidos;
  }
  if (contexto.blocosAlterados) corpo.blocos = contexto.blocos;
  if (contexto.processoAlterado) {
    corpo.processo = contexto.processoEfetivo;
    if (contexto.removerProcesso) corpo.confirmarRemocaoProcesso = true;
  }
  const dados = salvarRascunhoDofSchema.safeParse(corpo);
  if (!dados.success) throw new ErroApi(400, dados.error.issues[0]?.message ?? 'Confira as alterações e o motivo.');
  const resposta = await api.salvarRascunhoDof(contexto.csrf, rascunho.id, dados.data as SalvarRascunhoDof);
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
function recusarGravacao(contexto: ContextoGestosDof, bloqueio: BloqueioSalvar): void {
  if (bloqueio.alvo === `${contexto.id}-vazios`) contexto.setDestacarVazios(true);
  contexto.onErro(new ErroApi(400, bloqueio.mensagem));
  if (bloqueio.alvo) contexto.irPara(bloqueio.etapa, bloqueio.alvo);
}

/**
 * A gravação única: `POST /documentos` no primeiro salvamento (sem motivo, D4) ou `PATCH /documentos/:id/completo`
 * com só as seções alteradas e um motivo. Devolve o rascunho gravado ou `null` (nada gravado; o motivo fica na tela).
 */
export async function gravarRascunhoDof(
  contexto: ContextoGestosDof,
  aplicarSalvo: (salvo: RascunhoDof) => void,
  gesto: Gesto,
): Promise<RascunhoDof | null> {
  const { rascunho } = contexto;
  if (rascunho && !contexto.naoSalvo) return rascunho;
  if (contexto.salvando.current) return null;
  if (contexto.bloqueioSalvar) {
    recusarGravacao(contexto, contexto.bloqueioSalvar);
    return null;
  }
  contexto.salvando.current = true;
  try {
    contexto.onLimpar();
    contexto.setMensagem('');
    contexto.setOcupado(gesto);
    const salvo = rascunho
      ? await salvarAlteracaoDof(contexto, rascunho)
      : await api.criarRascunhoDof(contexto.csrf, corpoCriacaoDof(contexto));
    if (!contexto.ativa.current) return null;
    aplicarSalvo(salvo);
    contexto.setMensagem(mensagemSalvo(salvo));
    return salvo;
  } catch (erro) {
    if (contexto.ativa.current) contexto.onErro(erroSemResposta(erro, SEM_CONEXAO));
    return null;
  } finally {
    contexto.salvando.current = false;
    if (contexto.ativa.current) contexto.setOcupado(null);
  }
}
