// Textos do glossário da auditoria (docs/auditoria/auditoria-visual-2026-11-27.md, seção 6, "Textos e
// glossário"; spec 002 FR-033). Uma fonte única para os nomes que mais de uma tela usa.
import { PREFIXO_EMISSAO_SEM_APROVACAO, type AnoCalculo, type MotivoInelegibilidade } from '@sisdoc/contratos';
import { ErroApi } from '../infraestrutura/api';

/**
 * Nome por extenso da DOF, igual ao título do modelo aprovado (D7). Mudar o PDF exige nova aprovação
 * formal; as telas seguem o modelo. A sigla "DOF" continua onde a tela é curta.
 */
export const NOME_DOF = 'Declaração de Ocorrências Funcionais';

/** Campos anuais da tabela da DOF e da grade da DTC (ordem da colagem de planilha): deduções e incorporações. */
export type CampoAnual = Exclude<keyof AnoCalculo, 'ano' | 'abrangencia'>;
export const DEDUCOES_ANUAIS = [
  ['faltas', 'Faltas'],
  ['ts', 'T/S'],
  ['pf', 'P/F'],
  ['ip', 'I/P'],
  ['outros', 'Outros'],
] as const satisfies ReadonlyArray<readonly [CampoAnual, string]>;
export const INCORPORACOES_ANUAIS = [
  ['pb', 'PB'],
  ['pv', 'PV'],
  ['licencaPremio', 'Licença-prêmio'],
] as const satisfies ReadonlyArray<readonly [CampoAnual, string]>;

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
 * Recusa da emissão por falta de aprovação formal do modelo (409 com a mensagem do serviço, `MENSAGEM_SEM_APROVACAO`).
 * Desde a fatia 5 o motivo também vem por item da lista (`emissao.motivo = 'modelo_sem_aprovacao'`), e a tela aberta
 * pela lista já mostra o estado antes de qualquer tentativa; a recusa continua valendo para os demais caminhos.
 */
export function recusaPorModeloSemAprovacao(erro: unknown): boolean {
  return erro instanceof ErroApi && erro.status === 409 && erro.message.startsWith(PREFIXO_EMISSAO_SEM_APROVACAO);
}

/** Efeito de "Emitir agora" (emissão direta, R2), igual na DOF e na DTC. */
export const DESCRICAO_EMITIR_AGORA =
  'A emissão reserva o número oficial, grava o registro imutável e gera o PDF. A conferência fica ' +
  'registrada em seu nome, no mesmo ato da emissão, e a emissão aparece como "Emitida sem conferência" quando o documento é seu.';

/**
 * Selo de cada motivo de inelegibilidade da emissão (fatia 5; FR-017, FR-018; contracts/listas-documentos.md §1).
 * O item continua na lista e na seleção do lote, bloqueado, com o selo ao lado.
 */
export const SELOS_INELEGIBILIDADE: Readonly<Record<MotivoInelegibilidade, string>> = {
  dados_mudaram: 'Dados mudaram: devolver',
  modelo_sem_aprovacao: EMISSAO_INDISPONIVEL_MODELO,
  encaminhamento_aberto: 'Encaminhada: emissão com o coordenador destinatário',
  pendencias: 'Pendências: corrija antes de emitir',
};

/** Dia e mês (dd/mm) no fuso de São Paulo, como na faixa "Devolvida por X em dd/mm: motivo" (US3 cena 2, US4 cena 1). */
export function diaMes(valor: string): string {
  return new Date(valor).toLocaleDateString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
  });
}

/**
 * Documento pedido pela ficha que não está na página carregada (fatia 5, revisão). A ficha só oferece abrir o que a
 * lista desta sessão mostra (`abrivel` da API); se mesmo assim não achar, o item ficou fora da primeira página ou
 * mudou de situação ou de acesso depois de a ficha carregar.
 */
export const DOCUMENTO_NAO_ACHADO =
  'O documento pedido não está na primeira página desta aba ou não está mais disponível para esta sessão.';
