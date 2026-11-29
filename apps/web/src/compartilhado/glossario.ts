// Textos do glossário da auditoria (docs/auditoria/auditoria-visual-2026-11-27.md, seção 6, "Textos e
// glossário"; spec 002 FR-033). Uma fonte única para os nomes que mais de uma tela usa.
import { ErroApi } from '../infraestrutura/api';

/**
 * Nome por extenso da DOF, igual ao título do modelo aprovado (D7). Mudar o PDF exige nova aprovação
 * formal; as telas seguem o modelo. A sigla "DOF" continua onde a tela é curta.
 */
export const NOME_DOF = 'Declaração de Ocorrências Funcionais';

/** Situações do documento, sempre no feminino (glossário, "Situações"). */
export const SITUACOES = {
  rascunho: 'Rascunho',
  encaminhada: 'Encaminhada',
  devolvida: 'Devolvida',
  conferida: 'Conferida',
  emitida: 'Emitida',
  cancelada: 'Cancelada',
} as const;

/** Um selo por situação (glossário, "Avisos"): a lista mostra o selo da aba, sem repetir o nome dela numa coluna. */
export const SELOS_SITUACAO = {
  rascunhos: 'Rascunho — prévia sem validade',
  encaminhadas: 'Encaminhada — para conferir',
  devolvidas: 'Devolvida — para ajustes',
  conferidas: 'Conferida — aguardando emissão',
} as const;

/** Siglas da tabela anual: uma grafia na tela para DOF e DTC, com legenda visível (o PDF segue o modelo aprovado). */
export const SIGLAS_TABELA: ReadonlyArray<readonly [sigla: string, significado: string]> = [
  ['T/S', 'Licença para tratamento de saúde'],
  ['P/F', 'Licença por doença em pessoa da família'],
  ['I/P', 'Licença para interesse particular'],
  ['PB', 'Incorporação de tempo público'],
  ['PV', 'Incorporação de tempo privado'],
  ['Licença-prêmio', 'Incorporação de licença-prêmio'],
];

/** Estado de emissão bloqueada porque o modelo do tipo ainda não tem aprovação formal (auditoria, "Estados que faltam"). */
export const EMISSAO_INDISPONIVEL_MODELO = 'Emissão indisponível: modelo aguardando aprovação';

/** PDF de uma emissão cuja geração falhou e será tentada de novo pelo serviço (caso-limite "PDF que falhou"). */
export const PDF_FALHOU = 'PDF falhou; nova tentativa automática';

/**
 * Recusa da emissão por falta de aprovação formal do modelo. Sem mudança na API nesta fatia, a tela só sabe
 * disso pela recusa (409 com a mensagem do serviço, `MENSAGEM_SEM_APROVACAO`); a fatia 5 traz o motivo por item
 * (`emissao.motivo = 'modelo_sem_aprovacao'`) para mostrar o estado antes de qualquer tentativa.
 */
export function recusaPorModeloSemAprovacao(erro: unknown): boolean {
  return erro instanceof ErroApi && erro.status === 409 && erro.message.startsWith('Emissão operacional bloqueada');
}

/** Efeito de "Emitir agora" (emissão direta, R2), igual na DOF e na DTC. */
export const DESCRICAO_EMITIR_AGORA = 'A emissão reserva o número oficial, grava o registro imutável e gera o PDF. A conferência fica '
  + 'registrada em seu nome, no mesmo ato da emissão, e a emissão aparece como "Emitida sem conferência" quando o documento é seu.';
