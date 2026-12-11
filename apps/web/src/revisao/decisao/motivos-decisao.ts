import { perfilPermiteAcao, type Papel } from '@sisdoc/contratos';
import { EMISSAO_INDISPONIVEL_MODELO, SELOS_INELEGIBILIDADE } from '../../compartilhado/glossario';
import type { ItemDocumento } from '../../documentos/item-documento';
import { previaDoItem, type PreviaRevisao } from '../previa-revisao';

export type PermissoesDecisao = {
  podeConferir: boolean;
  podeEmitir: boolean;
  podeDevolver: boolean;
  podeAbrirRascunho: boolean;
  /** Confere ou emite: a marcação "Revisei a prévia" e os botões da decisão aparecem. */
  decide: boolean;
  /** O perfil não confere, não emite nem recebe encaminhamento: a revisão é só consulta. */
  perfilSemDecisao: boolean;
};

/** Ações oferecidas a esta sessão, pelas flags do item (matriz + regra de linha) e pela matriz do perfil. */
export function permissoesDecisao(item: ItemDocumento, indisponivel: boolean, papel: Papel): PermissoesDecisao {
  const conferida = item.situacao === 'conferidas';
  const podeConferir = !indisponivel && !conferida && item.acoes.conferir;
  const podeEmitir = !indisponivel && item.acoes.emitir;
  return {
    podeConferir,
    podeEmitir,
    podeDevolver: !indisponivel && item.acoes.devolver,
    podeAbrirRascunho: !indisponivel && (item.acoes.editar || item.acoes.retirarEncaminhamento),
    decide: podeConferir || podeEmitir,
    perfilSemDecisao: !(['conferir', 'emitir', 'receber_encaminhamento'] as const).some((acao) =>
      perfilPermiteAcao(papel, acao),
    ),
  };
}

export type SituacaoDecisao = {
  conferida: boolean;
  /** A prévia carregada é a desta revisão do item. */
  prontaPrevia: boolean;
  fonteAlterada: boolean;
  pendencias: string[];
  /** DOF em rascunho cuja prévia veio sem a prova da verificação de pendências. */
  semProvaVerificacao: boolean;
};

export function situacaoDecisao(item: ItemDocumento, previa: PreviaRevisao | null): SituacaoDecisao {
  const conferida = item.situacao === 'conferidas';
  const prontaPrevia = previaDoItem(previa, item);
  return {
    conferida,
    prontaPrevia,
    fonteAlterada: item.emissao?.motivo === 'dados_mudaram' || (prontaPrevia && previa.fonteAlterada),
    pendencias: prontaPrevia ? previa.pendencias : [],
    semProvaVerificacao: item.tipo === 'DOF' && !conferida && prontaPrevia && previa.provaRelatorio === null,
  };
}

type EstadoMotivos = SituacaoDecisao & { ocupado: boolean; revisado: boolean; modeloSemAprovacao: boolean };

const SEM_VERIFICACAO = 'A verificação de pendências não foi concluída; recarregue a revisão.';
const MARQUE_REVISEI = 'Marque "Revisei a prévia"';

/** Por que conferir não pode rodar agora (FR-032), na ordem em que o operador resolve. */
export function motivoConferir(estado: EstadoMotivos): string | null {
  if (estado.ocupado) return null;
  if (!estado.prontaPrevia) return 'Aguarde a prévia carregar.';
  if (estado.pendencias.length) return 'Resolva as pendências acima para conferir.';
  if (estado.semProvaVerificacao) return SEM_VERIFICACAO;
  if (!estado.revisado) return `${MARQUE_REVISEI} para conferir.`;
  return null;
}

/** Por que emitir não pode rodar agora (FR-032), na ordem em que o operador resolve. */
export function motivoEmitir(estado: EstadoMotivos): string | null {
  if (estado.ocupado) return null;
  if (estado.modeloSemAprovacao) return `${EMISSAO_INDISPONIVEL_MODELO}.`;
  if (!estado.prontaPrevia) return 'Aguarde a prévia carregar.';
  if (estado.fonteAlterada) return `${SELOS_INELEGIBILIDADE.dados_mudaram}.`;
  if (!estado.conferida && estado.pendencias.length) return 'Resolva as pendências acima para emitir.';
  if (estado.semProvaVerificacao) return SEM_VERIFICACAO;
  if (!estado.revisado) return `${MARQUE_REVISEI} para emitir.`;
  return null;
}

/** O mesmo motivo nos dois botões (falta marcar "Revisei a prévia") aparece uma vez só, ligado aos dois. */
export function motivoComum(
  permissoes: PermissoesDecisao,
  conferir: string | null,
  emitir: string | null,
): string | null {
  if (!permissoes.podeConferir || !permissoes.podeEmitir) return null;
  if (!conferir?.startsWith(MARQUE_REVISEI) || !emitir?.startsWith(MARQUE_REVISEI)) return null;
  return `${MARQUE_REVISEI} para conferir ou emitir.`;
}

/** Alertas antes das ações: a fonte que mudou depois da conferência e os avisos da prévia. */
export function alertasDecisao(fonteAlterada: boolean, avisosPrevia: string[]): string[] {
  return [
    ...(fonteAlterada
      ? [
          `${SELOS_INELEGIBILIDADE.dados_mudaram}. A pessoa ou o vínculo mudou depois da conferência; devolva ao autor antes de emitir.`,
        ]
      : []),
    ...avisosPrevia,
  ];
}

export function mensagemDevolvido(rotulo: string, conferida: boolean): string {
  return conferida
    ? `${rotulo} devolvida ao autor como rascunho. A conferência anterior foi preservada no registro.`
    : `${rotulo} devolvida ao autor para ajustes. Ela continua não conferida.`;
}
