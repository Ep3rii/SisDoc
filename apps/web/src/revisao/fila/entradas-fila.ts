import type { SituacaoEmissao } from '@sisdoc/contratos';
import {
  EMISSAO_INDISPONIVEL_MODELO,
  recusaPorModeloSemAprovacao,
  SELOS_INELEGIBILIDADE,
} from '../../compartilhado/glossario';
import { api, ErroApi } from '../../infraestrutura/api';
import type { GrupoDocumento, ItemDocumento } from '../../documentos/item-documento';
import { conflitoTransitorio, ehConflito, novaChave } from '../gestos-revisao';
import { previaDoItem, type PreviaRevisao } from '../previa-revisao';

export type Resultado = 'pendente' | 'emitida' | 'pulada' | 'devolvida' | 'nao_emitida';
export type Entrada = {
  id: string;
  /** `null`: o documento selecionado não está mais em Conferidas (emitido, devolvido ou fora do acesso desta sessão). */
  item: ItemDocumento | null;
  resultado: Resultado;
  /** Uma `Idempotency-Key` por documento, gerada ao abrir a fila e repetida na nova tentativa do mesmo pedido. */
  chave: string;
  situacao: SituacaoEmissao | null;
  erro: string;
  /**
   * A conexão caiu durante a autorização: o servidor pode ter gravado a emissão. Até uma nova tentativa com a mesma chave
   * (que devolve a emissão existente) responder, "Pular" fica bloqueado, para o resumo nunca dizer "Pulada" de uma emitida.
   */
  incerta: boolean;
  /** Motivo de uma devolução que falhou: volta preenchido no diálogo (como na revisão). */
  motivo: string;
};

/** Páginas de Conferidas lidas para achar a seleção (50 por página; sem endpoint novo). */
const PAGINAS_MAXIMAS = 20;

/** Lê as páginas de Conferidas até achar toda a seleção (ou acabar a lista), sem reler o que já foi achado. */
export async function lerSelecaoEmConferidas(
  grupo: GrupoDocumento,
  ids: readonly string[],
): Promise<Map<string, ItemDocumento>> {
  const achados = new Map<string, ItemDocumento>();
  for (let pagina = 1; pagina <= PAGINAS_MAXIMAS && achados.size < ids.length; pagina += 1) {
    const lista = await api.listarDocumentos({
      grupo,
      aba: 'conferidas',
      pagina,
      ordem: 'atualizadoEm',
      direcao: 'desc',
      limite: 50,
    });
    lista.itens.filter((item) => ids.includes(item.id)).forEach((item) => achados.set(item.id, item));
    if (pagina >= lista.totalPaginas) break;
  }
  return achados;
}

/** Uma entrada por documento selecionado, na ordem da seleção; os que não podem ser emitidos ficam fora da fila. */
export function entradasDaFila(ids: readonly string[], achados: Map<string, ItemDocumento>): Entrada[] {
  return ids.map((documento) => {
    const item = achados.get(documento) ?? null;
    return {
      id: documento,
      item: item && item.acoes.emitir ? item : null,
      resultado: 'pendente',
      chave: novaChave(),
      situacao: null,
      erro: '',
      incerta: false,
      motivo: '',
    };
  });
}

/** O que a falha da autorização muda na entrada; a fila segue para o próximo só quando o documento não foi emitido. */
export function falhaDaAutorizacao(erro: unknown): Partial<Entrada> {
  if (recusaPorModeloSemAprovacao(erro))
    return { resultado: 'nao_emitida', erro: `${EMISSAO_INDISPONIVEL_MODELO}.`, incerta: false };
  // A fonte está sendo atualizada: o documento continua na fila, com a mesma chave, para a nova tentativa.
  if (conflitoTransitorio(erro))
    return { erro: erro instanceof Error ? erro.message : 'A fonte está sendo atualizada. Tente de novo.' };
  // O documento mudou (outra emissão, devolução ou nova revisão): não foi emitido; a fila segue.
  if (ehConflito(erro))
    return {
      resultado: 'nao_emitida',
      erro: `${erro instanceof Error ? erro.message : 'O documento mudou.'} Não foi emitido.`,
      incerta: false,
    };
  if (erro instanceof ErroApi && erro.status === 0)
    return {
      incerta: true,
      erro: 'Não foi possível confirmar a emissão. Tente de novo: a mesma solicitação não gera número duplicado.',
    };
  return {
    erro: erro instanceof Error ? erro.message : 'Falha inesperada; o documento não foi confirmado como emitido.',
  };
}

export function falhaDaDevolucao(erro: unknown): Partial<Entrada> {
  if (ehConflito(erro))
    return { resultado: 'nao_emitida', erro: `${erro instanceof Error ? erro.message : ''} Não foi devolvido.`.trim() };
  return { erro: erro instanceof Error ? erro.message : 'Falha inesperada na devolução.' };
}

/** Selo que impede a emissão do documento atual: o da lista ou, com a prévia pronta, a fonte que mudou. */
export function inelegivelFila(item: ItemDocumento | null, previa: PreviaRevisao | null): string | null {
  if (item && item.emissao && !item.emissao.elegivel && item.emissao.motivo)
    return SELOS_INELEGIBILIDADE[item.emissao.motivo];
  if (item !== null && previaDoItem(previa, item) && previa.fonteAlterada) return SELOS_INELEGIBILIDADE.dados_mudaram;
  return null;
}

export function motivoPular(ocupado: boolean, atual: Entrada | null): string | null {
  if (ocupado || !atual?.incerta) return null;
  return 'A emissão anterior não foi confirmada: tente de novo antes de pular (a mesma solicitação não gera número duplicado).';
}

export function motivoAutorizar(ocupado: boolean, prontaPrevia: boolean, inelegivel: string | null): string | null {
  if (ocupado) return null;
  if (!prontaPrevia) return 'Aguarde a prévia carregar para revisar.';
  if (inelegivel) return `${inelegivel}.`;
  return null;
}

export function textoResultadoFila(entrada: Entrada): string {
  if (entrada.resultado === 'emitida' && entrada.situacao) return `Emitida: ${entrada.situacao.numero}`;
  if (entrada.resultado === 'pulada') return 'Pulada';
  if (entrada.resultado === 'devolvida') return 'Devolvida ao autor';
  return `Não emitida: ${entrada.erro}`;
}
