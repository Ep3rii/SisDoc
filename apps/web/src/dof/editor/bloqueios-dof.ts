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

function bloqueioDoPerfil(s: SituacaoBloqueioDof): BloqueioSalvar | null {
  const { etapa } = s;
  if (!s.podeSalvar) return { mensagem: 'Seu perfil não grava rascunhos de DOF.', etapa };
  if (s.edicaoIndisponivel) {
    return {
      mensagem: s.rascunho?.encaminhamento
        ? 'Rascunho encaminhado: retire o encaminhamento na etapa Concluir para editar.'
        : 'Somente leitura.',
      etapa,
    };
  }
  if (s.rascunho && !s.naoSalvo) return { mensagem: 'Nenhuma alteração para salvar.', etapa };
  return null;
}

/** Só pesa na DOF nova ou quando os lançamentos mudaram: o cálculo gravado já passou por estas regras. */
function bloqueioDoCalculo(s: SituacaoBloqueioDof): BloqueioSalvar | null {
  if (s.rascunho && !s.calculoAlterado) return null;
  if (!s.admissaoAtual)
    return { mensagem: 'Admissão não informada na fonte: corrija o cadastro para calcular.', etapa: 'lancamentos' };
  if (!s.periodoValido) {
    return {
      mensagem: 'Informe o início e o fim do período; o fim não pode ser anterior ao início nem à admissão.',
      etapa: 'lancamentos',
      alvo: `${s.id}-fim`,
    };
  }
  if (s.vaziosPendentes.length) {
    return {
      mensagem: `Há ${s.vaziosPendentes.length} campo(s) vazio(s) destacado(s) na tabela anual: preencha-os ou marque a confirmação para tratá-los como zero.`,
      etapa: 'lancamentos',
      alvo: `${s.id}-vazios`,
    };
  }
  if (!s.pedido || s.previaLocal.erro) {
    return {
      mensagem: s.previaLocal.erro ?? 'Confira os dias anuais e o acumulado anterior.',
      etapa: 'lancamentos',
      alvo: `${s.id}-tabela`,
    };
  }
  if (s.anosExcluidos.length > 0 && !s.confirmouRemocao) {
    return {
      mensagem: 'Confirme a remoção dos anos fora do novo período antes de salvar.',
      etapa: 'lancamentos',
      alvo: `${s.id}-remocao`,
    };
  }
  return null;
}

function bloqueioDoProcesso(s: SituacaoBloqueioDof): BloqueioSalvar | null {
  const { processoEfetivo, mascaras } = s;
  // Campo do número apagado com processo salvo: a remoção só vale com a confirmação explícita (achado 2).
  if (s.rascunho?.processo && !s.removerProcesso && !s.processo.trim()) {
    return {
      mensagem: 'Informe o número do processo ou confirme a remoção.',
      etapa: 'texto',
      alvo: `${s.id}-processo`,
    };
  }
  if (s.processoAlterado && processoEfetivo !== null && mascaras && foraDasMascaras(processoEfetivo, mascaras)) {
    return {
      mensagem: 'O número do processo não corresponde às máscaras configuradas.',
      etapa: 'texto',
      alvo: `${s.id}-processo`,
    };
  }
  return null;
}

function bloqueioDoTexto(s: SituacaoBloqueioDof): BloqueioSalvar | null {
  if (s.blocos.reduce((total, bloco) => total + bloco.texto.length, 0) > 20000) {
    return { mensagem: 'O texto total dos blocos excede o limite técnico de 20.000 caracteres.', etapa: 'texto' };
  }
  if (s.exigeMotivo && !s.motivo.trim())
    return { mensagem: 'Informe o motivo da alteração.', etapa: s.etapa, alvo: `${s.id}-motivo` };
  return null;
}

/** Por que "Salvar" não pode gravar agora (FR-032), na ordem em que o operador resolve. */
export function motivoBloqueioSalvar(s: SituacaoBloqueioDof): BloqueioSalvar | null {
  return bloqueioDoPerfil(s) ?? bloqueioDoCalculo(s) ?? bloqueioDoProcesso(s) ?? bloqueioDoTexto(s);
}

/** Só a primeira pendência do cálculo aparece: cada uma depende de a anterior estar resolvida. */
function pendenciaDoCalculo(s: SituacaoBloqueioDof): Pendencia | null {
  if (!s.admissaoAtual)
    return {
      id: 'admissao',
      etapa: 'lancamentos',
      mensagem: 'Admissão não informada na fonte: corrija o cadastro na origem.',
    };
  if (!s.periodoValido)
    return {
      id: 'periodo',
      etapa: 'lancamentos',
      mensagem: 'Informe o fim do período (e o início, se for diferente da admissão).',
      alvo: `${s.id}-fim`,
    };
  if (s.vaziosPendentes.length) {
    return {
      id: 'vazios',
      etapa: 'lancamentos',
      alvo: `${s.id}-vazios`,
      mensagem: `${s.vaziosPendentes.length} campo(s) vazio(s) na tabela anual, sem a confirmação para tratá-los como zero.`,
    };
  }
  if (s.previaLocal.erro)
    return { id: 'calculo', etapa: 'lancamentos', mensagem: s.previaLocal.erro, alvo: `${s.id}-tabela` };
  return null;
}

function pendenciaDeRemocao(s: SituacaoBloqueioDof): Pendencia | null {
  if (!(s.anosExcluidos.length > 0 && s.calculoAlterado && !s.confirmouRemocao)) return null;
  return {
    id: 'remocao',
    etapa: 'lancamentos',
    alvo: `${s.id}-remocao`,
    mensagem: `Confirme a remoção de ${s.anosExcluidos.length} ano(s) fora do novo período.`,
  };
}

function pendenciaDoProcesso(s: SituacaoBloqueioDof): Pendencia | null {
  const { processoEfetivo, mascaras } = s;
  if (!processoEfetivo)
    return {
      id: 'processo',
      etapa: 'texto',
      mensagem: 'Informe o número do processo.',
      alvo: `${s.id}-processo`,
    };
  if (mascaras && foraDasMascaras(processoEfetivo, mascaras)) {
    return {
      id: 'mascara',
      etapa: 'texto',
      mensagem: 'O número do processo não corresponde às máscaras configuradas.',
      alvo: `${s.id}-processo`,
    };
  }
  return null;
}

/** Pendências de cada etapa, com o destino do "Corrigir" (FR-013); nada é corrigido sozinho. */
export function listarPendenciasDof(s: SituacaoBloqueioDof): Pendencia[] {
  return [pendenciaDoCalculo(s), pendenciaDeRemocao(s), pendenciaDoProcesso(s)].filter(
    (pendencia): pendencia is Pendencia => pendencia !== null,
  );
}
