import type { AtualizarBlocosDof, RascunhoDof, ResultadoCalculoDof, SolicitarCalculoDof } from '@sisdoc/contratos';
import { calcularDofNaTransacao } from '../../calculos/calculos';
import { entradaOrdenada, mudancas, type LinhaRascunho, type Mudanca } from '../contexto-dof';
import type { Falha } from '../resultado-transacao';
import type { OperacaoRascunho } from './dependencias-rascunho';
import { auditarDocumento, validarProcessoContraMascaras } from './guardas-rascunho';

export type BlocoDof = AtualizarBlocosDof['blocos'][number];

/** Bloco na posição final; `novo` distingue inserção de atualização. */
export type BlocoPlanejado = { bloco: BlocoDof; ordem: number; novo: boolean };

export type PlanoBlocos = BlocoPlanejado[];

export type DadosCalculo = {
  calculo: SolicitarCalculoDof;
  admissaoEsperada: string;
  anosRemovidosConfirmados?: number[];
};

/** Todo ano que sai do cálculo precisa ter sido confirmado explicitamente pelo usuário, nem mais nem menos. */
function anosRemovidosConfirmados(
  entrada: SolicitarCalculoDof,
  anterior: RascunhoDof,
  confirmados: number[] | undefined,
): boolean {
  const anosAtuais = new Set(entrada.anos.map((ano) => ano.ano));
  const anosRemovidos = anterior.entrada.anos
    .map((ano) => ano.ano)
    .filter((ano) => !anosAtuais.has(ano))
    .sort((a, b) => a - b);
  const anosConfirmados = [...(confirmados ?? [])].sort((a, b) => a - b);
  return (
    anosRemovidos.length === anosConfirmados.length &&
    anosRemovidos.every((ano, indice) => ano === anosConfirmados[indice])
  );
}

/** Passo do cálculo, sem gravar: identidade fixa, anos removidos confirmados e as mudanças por campo. */
export function prepararCalculo(
  linha: LinhaRascunho,
  anterior: RascunhoDof,
  dados: DadosCalculo,
): { falha: Falha } | { entrada: SolicitarCalculoDof; alteracoes: Mudanca[] } {
  const entrada = entradaOrdenada(dados.calculo);
  if (entrada.pessoaId !== linha.pessoa_id || entrada.vinculoId !== linha.vinculo_id) {
    return { falha: { tipo: 'invalido', mensagem: 'Pessoa e vínculo do rascunho não podem ser alterados.' } };
  }
  if (!anosRemovidosConfirmados(entrada, anterior, dados.anosRemovidosConfirmados)) {
    return { falha: { tipo: 'invalido', mensagem: 'Confirme explicitamente todos os anos removidos do rascunho.' } };
  }
  const alteracoes = mudancas(anterior.entrada, entrada);
  if (anterior.resultado.admissaoConsiderada !== dados.admissaoEsperada) {
    alteracoes.push({
      campo: 'admissao_considerada',
      anterior: anterior.resultado.admissaoConsiderada,
      novo: dados.admissaoEsperada,
    });
  }
  return { entrada, alteracoes };
}

/** Rascunho gravado com versão de regra que não é a disponível para cálculo. */
export async function falhaRegraIncompativel(operacao: OperacaoRascunho, pessoaId: string): Promise<{ falha: Falha }> {
  await auditarDocumento(operacao, 'rascunho_regra_incompativel', pessoaId);
  return {
    falha: {
      tipo: 'conflito',
      mensagem: 'A versão de regra deste rascunho não é a versão disponível para cálculo. Contate o administrador.',
    },
  };
}

/** Recalcula pela fonte bloqueada (regra atual exigida); não grava o documento. */
export async function calcularSecao(
  operacao: OperacaoRascunho,
  linha: LinhaRascunho,
  entrada: SolicitarCalculoDof,
  admissaoEsperada: string,
): Promise<{ falha: Falha } | { resultado: ResultadoCalculoDof }> {
  if (!linha.regra_atual) return falhaRegraIncompativel(operacao, linha.pessoa_id);
  const { cliente, sessao, ip } = operacao;
  const calculo = await calcularDofNaTransacao(cliente, sessao, ip, entrada, admissaoEsperada);
  if ('erro' in calculo) return { falha: { tipo: 'invalido', mensagem: calculo.erro } };
  if ('conflito' in calculo) {
    await auditarDocumento(operacao, 'rascunho_admissao_alterada', entrada.pessoaId);
    return { falha: { tipo: 'conflito', mensagem: calculo.conflito } };
  }
  return { resultado: calculo.resultado };
}

/** Passo dos blocos, sem gravar: preserva os existentes e lista as mudanças por bloco. */
export function prepararBlocos(
  anterior: RascunhoDof,
  blocos: BlocoDof[],
): { falha: Falha } | { alteracoes: Mudanca[]; plano: PlanoBlocos } {
  const antigos = new Map(anterior.blocos.map((bloco, indice) => [bloco.id, { ...bloco, ordem: indice + 1 }]));
  const novos = new Map(blocos.map((bloco) => [bloco.id, bloco]));
  if ([...antigos.keys()].some((blocoId) => !novos.has(blocoId))) {
    return {
      falha: {
        tipo: 'invalido',
        mensagem: 'Blocos existentes não podem ser apagados; desative-os para preservá-los.',
      },
    };
  }
  if (blocos.some((bloco) => antigos.has(bloco.id) && antigos.get(bloco.id)?.codigo !== bloco.codigo)) {
    return { falha: { tipo: 'invalido', mensagem: 'O tipo de um bloco existente não pode ser alterado.' } };
  }
  const alteracoes: Mudanca[] = [];
  const plano: PlanoBlocos = [];
  for (const [indice, bloco] of blocos.entries()) {
    const antigo = antigos.get(bloco.id) ?? null;
    const novo = { ...bloco, ordem: indice + 1 };
    if (JSON.stringify(antigo) === JSON.stringify(novo)) continue;
    alteracoes.push({ campo: `blocos.${bloco.id}`, anterior: antigo, novo });
    plano.push({ bloco, ordem: indice + 1, novo: antigo === null });
  }
  return { alteracoes, plano };
}

/** Passo do processo, sem gravar: confere as máscaras configuradas. */
export function prepararProcesso(
  mascaras: string[],
  anterior: RascunhoDof,
  processo: string | null,
): { falha: Falha } | { alteracoes: Mudanca[] } {
  const processoInvalido = validarProcessoContraMascaras(processo, mascaras);
  if (processoInvalido) return processoInvalido;
  return {
    alteracoes:
      anterior.processo === processo ? [] : [{ campo: 'processo', anterior: anterior.processo, novo: processo }],
  };
}
