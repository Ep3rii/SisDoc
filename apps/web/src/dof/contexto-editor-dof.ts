import type { RascunhoDof } from '@sisdoc/contratos';
import type { EtapaDof } from '../aplicacao/rotas';

export type Props = {
  pessoaId: string;
  vinculoId: string;
  nome: string;
  matricula: string;
  admissao: string | null;
  csrf: string;
  /** Grava (criar ou alterar o rascunho): matriz e regra de linha. Sem ela, a DOF fica só para cálculo e leitura. */
  podeSalvar: boolean;
  somenteLeitura?: boolean;
  /**
   * Ações por item vindas da API (matriz única + regra de linha; contracts/listas-documentos.md §1). Na DOF nova, quem
   * abre passa a matriz do próprio perfil (o autor é a sessão).
   */
  podeConferir?: boolean;
  podeEmitir?: boolean;
  rascunhoInicial?: RascunhoDof;
  /** Leva o foco ao título do assistente ao abrir (rascunho aberto pela lista ou criado por "Copiar como rascunho"). */
  focarTitulo?: boolean;
  /** Etapa aberta ao montar (etapa vinda do endereço); sem ela, Lançamentos. */
  etapaInicial?: EtapaDof;
  /** Troca de etapa pelo operador: o endereço guarda a etapa por replaceState, sem remontar o assistente. */
  onEtapa?: (etapa: EtapaDof) => void;
  /** Rascunho gravado: a DOF nova ganha o endereço do documento no primeiro salvamento. */
  onSalvo?: (rascunho: RascunhoDof) => void;
  onFechar: (mensagem?: string) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
};

export const campos = [
  ['faltas', 'Faltas'],
  ['ts', 'T/S'],
  ['pf', 'P/F'],
  ['ip', 'I/P'],
  ['outros', 'Outros'],
  ['pb', 'PB'],
  ['pv', 'PV'],
  ['licencaPremio', 'Licença-prêmio'],
] as const;
export type Campo = (typeof campos)[number][0];
export type ValoresAno = Partial<Record<Campo, string>>;

/** As 3 etapas do assistente (US2; contracts/rotas-web.md §2): código do endereço e título. */
export const ETAPAS_ASSISTENTE: ReadonlyArray<readonly [EtapaDof, string]> = [
  ['lancamentos', 'Lançamentos'],
  ['texto', 'Texto e processo'],
  ['concluir', 'Concluir'],
];
export const tituloEtapa = (etapa: EtapaDof): string =>
  ETAPAS_ASSISTENTE.find(([codigo]) => codigo === etapa)?.[1] ?? etapa;

/** Chave de uma célula da tabela anual ("2000.faltas"): destaque dos vazios e confirmação explícita. */
export const chaveCelula = (ano: number, campo: Campo): string => `${ano}.${campo}`;
