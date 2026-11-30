import {
  type RascunhoDof
} from '@sisdoc/contratos';

export type Props = {
  pessoaId: string;
  vinculoId: string;
  nome: string;
  matricula: string;
  admissao: string | null;
  csrf: string;
  podeSalvar: boolean;
  somenteLeitura?: boolean;
  /**
   * Ações por item vindas da API (matriz única + regra de linha; contracts/listas-documentos.md §1). Sem a
   * lista (DOF nova), conferir segue podeSalvar (o autor) e emitir/devolver ficam indisponíveis.
   */
  podeConferir?: boolean;
  podeEmitir?: boolean;
  podeDevolver?: boolean;
  rascunhoInicial?: RascunhoDof;
  /** Leva o foco ao título do editor ao abrir (rascunho criado por "Copiar como rascunho"). */
  focarTitulo?: boolean;
  /** Aba aberta ao montar (etapa vinda do endereço, fatia 6); sem ela, Tabela no rascunho e Período na DOF nova. */
  abaInicial?: Aba;
  /** Troca de aba pelo operador (fatia 6): o endereço guarda a etapa por replaceState, sem remontar o editor. */
  onAba?: (aba: Aba) => void;
  /** Rascunho gravado (fatia 6): a DOF nova ganha o endereço do documento no primeiro salvamento. */
  onSalvo?: (rascunho: RascunhoDof) => void;
  onFechar: (mensagem?: string) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
};
export const campos = [
  ['faltas', 'Faltas'], ['ts', 'T/S'], ['pf', 'P/F'], ['ip', 'I/P'],
  ['outros', 'Outros'], ['pb', 'PB'], ['pv', 'PV'], ['licencaPremio', 'Licença-prêmio'],
] as const;
export type Campo = typeof campos[number][0];
export type ValoresAno = Partial<Record<Campo, string>>;
export type Tabela = { inicio: string; fim: string; anos: number[] };
export const tamanhoPagina = 20;
export const abas = [
  ['dados', 'Dados do servidor'], ['periodo', 'Período'], ['tabela', 'Tabela ano a ano'],
  ['blocos', 'Blocos de texto'], ['conferencia', 'Conferência'],
] as const;
export type Aba = typeof abas[number][0];
