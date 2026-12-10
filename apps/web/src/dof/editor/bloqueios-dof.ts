import {
  processoCorrespondeMascara,
  type BlocoRascunhoDof,
  type RascunhoDof,
  type SolicitarCalculoDof,
} from '@sisdoc/contratos';
import type { EtapaDof } from '../../aplicacao/rotas';
import type { BloqueioSalvar, Pendencia, PreviaLocal } from './tipos-editor-dof';

/** O retrato do render de que os bloqueios e as pendências dependem. */
export type SituacaoBloqueioDof = {
  id: string;
  etapa: EtapaDof;
  podeSalvar: boolean;
  edicaoIndisponivel: boolean;
  rascunho: RascunhoDof | null;
  naoSalvo: boolean;
  calculoAlterado: boolean;
  processoAlterado: boolean;
  exigeMotivo: boolean;
  admissaoAtual: string | null;
  periodoValido: boolean;
  vaziosPendentes: string[];
  pedido: SolicitarCalculoDof | null;
  previaLocal: PreviaLocal;
  anosExcluidos: number[];
  confirmouRemocao: boolean;
  processo: string;
  removerProcesso: boolean;
  processoEfetivo: string | null;
  mascaras: RascunhoDof['mascarasProcesso'] | null;
  blocos: BlocoRascunhoDof[];
  motivo: string;
};

function foraDasMascaras(processo: string, mascaras: RascunhoDof['mascarasProcesso']): boolean {
  return !mascaras.some((mascara) => processoCorrespondeMascara(processo, mascara));
}

function bloqueioDoPerfil(situacao: SituacaoBloqueioDof): BloqueioSalvar | null {
  const { etapa } = situacao;
  if (!situacao.podeSalvar) return { mensagem: 'Seu perfil não grava rascunhos de DOF.', etapa };
  if (situacao.edicaoIndisponivel) {
    return {
      mensagem: situacao.rascunho?.encaminhamento
        ? 'Rascunho encaminhado: retire o encaminhamento na etapa Concluir para editar.'
        : 'Somente leitura.',
      etapa,
    };
  }
  if (situacao.rascunho && !situacao.naoSalvo) return { mensagem: 'Nenhuma alteração para salvar.', etapa };
  return null;
}

/** Só pesa na DOF nova ou quando os lançamentos mudaram: o cálculo gravado já passou por estas regras. */
function bloqueioDoCalculo(situacao: SituacaoBloqueioDof): BloqueioSalvar | null {
  if (situacao.rascunho && !situacao.calculoAlterado) return null;
  if (!situacao.admissaoAtual)
    return { mensagem: 'Admissão não informada na fonte: corrija o cadastro para calcular.', etapa: 'lancamentos' };
  if (!situacao.periodoValido) {
    return {
      mensagem: 'Informe o início e o fim do período; o fim não pode ser anterior ao início nem à admissão.',
      etapa: 'lancamentos',
      alvo: `${situacao.id}-fim`,
    };
  }
  if (situacao.vaziosPendentes.length) {
    return {
      mensagem: `Há ${situacao.vaziosPendentes.length} campo(s) vazio(s) destacado(s) na tabela anual: preencha-os ou marque a confirmação para tratá-los como zero.`,
      etapa: 'lancamentos',
      alvo: `${situacao.id}-vazios`,
    };
  }
  if (!situacao.pedido || situacao.previaLocal.erro) {
    return {
      mensagem: situacao.previaLocal.erro ?? 'Confira os dias anuais e o acumulado anterior.',
      etapa: 'lancamentos',
      alvo: `${situacao.id}-tabela`,
    };
  }
  if (situacao.anosExcluidos.length > 0 && !situacao.confirmouRemocao) {
    return {
      mensagem: 'Confirme a remoção dos anos fora do novo período antes de salvar.',
      etapa: 'lancamentos',
      alvo: `${situacao.id}-remocao`,
    };
  }
  return null;
}

function bloqueioDoProcesso(situacao: SituacaoBloqueioDof): BloqueioSalvar | null {
  const { processoEfetivo, mascaras } = situacao;
  // Campo do número apagado com processo salvo: a remoção só vale com a confirmação explícita (achado 2).
  if (situacao.rascunho?.processo && !situacao.removerProcesso && !situacao.processo.trim()) {
    return {
      mensagem: 'Informe o número do processo ou confirme a remoção.',
      etapa: 'texto',
      alvo: `${situacao.id}-processo`,
    };
  }
  if (situacao.processoAlterado && processoEfetivo !== null && mascaras && foraDasMascaras(processoEfetivo, mascaras)) {
    return {
      mensagem: 'O número do processo não corresponde às máscaras configuradas.',
      etapa: 'texto',
      alvo: `${situacao.id}-processo`,
    };
  }
  return null;
}

function bloqueioDoTexto(situacao: SituacaoBloqueioDof): BloqueioSalvar | null {
  if (situacao.blocos.reduce((total, bloco) => total + bloco.texto.length, 0) > 20000) {
    return { mensagem: 'O texto total dos blocos excede o limite técnico de 20.000 caracteres.', etapa: 'texto' };
  }
  if (situacao.exigeMotivo && !situacao.motivo.trim())
    return { mensagem: 'Informe o motivo da alteração.', etapa: situacao.etapa, alvo: `${situacao.id}-motivo` };
  return null;
}

/** Por que "Salvar" não pode gravar agora (FR-032), na ordem em que o operador resolve. */
export function motivoBloqueioSalvar(situacao: SituacaoBloqueioDof): BloqueioSalvar | null {
  return (
    bloqueioDoPerfil(situacao) ??
    bloqueioDoCalculo(situacao) ??
    bloqueioDoProcesso(situacao) ??
    bloqueioDoTexto(situacao)
  );
}

/** Só a primeira pendência do cálculo aparece: cada uma depende de a anterior estar resolvida. */
function pendenciaDoCalculo(situacao: SituacaoBloqueioDof): Pendencia | null {
  if (!situacao.admissaoAtual)
    return {
      id: 'admissao',
      etapa: 'lancamentos',
      mensagem: 'Admissão não informada na fonte: corrija o cadastro na origem.',
    };
  if (!situacao.periodoValido)
    return {
      id: 'periodo',
      etapa: 'lancamentos',
      mensagem: 'Informe o fim do período (e o início, se for diferente da admissão).',
      alvo: `${situacao.id}-fim`,
    };
  if (situacao.vaziosPendentes.length) {
    return {
      id: 'vazios',
      etapa: 'lancamentos',
      alvo: `${situacao.id}-vazios`,
      mensagem: `${situacao.vaziosPendentes.length} campo(s) vazio(s) na tabela anual, sem a confirmação para tratá-los como zero.`,
    };
  }
  if (situacao.previaLocal.erro)
    return { id: 'calculo', etapa: 'lancamentos', mensagem: situacao.previaLocal.erro, alvo: `${situacao.id}-tabela` };
  return null;
}

function pendenciaDeRemocao(situacao: SituacaoBloqueioDof): Pendencia | null {
  if (!(situacao.anosExcluidos.length > 0 && situacao.calculoAlterado && !situacao.confirmouRemocao)) return null;
  return {
    id: 'remocao',
    etapa: 'lancamentos',
    alvo: `${situacao.id}-remocao`,
    mensagem: `Confirme a remoção de ${situacao.anosExcluidos.length} ano(s) fora do novo período.`,
  };
}

function pendenciaDoProcesso(situacao: SituacaoBloqueioDof): Pendencia | null {
  const { processoEfetivo, mascaras } = situacao;
  if (!processoEfetivo)
    return {
      id: 'processo',
      etapa: 'texto',
      mensagem: 'Informe o número do processo.',
      alvo: `${situacao.id}-processo`,
    };
  if (mascaras && foraDasMascaras(processoEfetivo, mascaras)) {
    return {
      id: 'mascara',
      etapa: 'texto',
      mensagem: 'O número do processo não corresponde às máscaras configuradas.',
      alvo: `${situacao.id}-processo`,
    };
  }
  return null;
}

/** Pendências de cada etapa, com o destino do "Corrigir" (FR-013); nada é corrigido sozinho. */
export function listarPendenciasDof(situacao: SituacaoBloqueioDof): Pendencia[] {
  return [pendenciaDoCalculo(situacao), pendenciaDeRemocao(situacao), pendenciaDoProcesso(situacao)].filter(
    (pendencia): pendencia is Pendencia => pendencia !== null,
  );
}
