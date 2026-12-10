import type { AcoesDocumento, CamposFilaDocumento, DocumentoDtc, PreviaDtc, TipoDtc } from '@sisdoc/contratos';
import type { EtapaDtc } from '../../aplicacao/rotas';
import type { Papel, Servidor } from '../contexto';

export type AcaoDtc = 'salvar' | 'encaminhar' | 'conferir' | 'emitir' | 'recolher';
/** Gesto da etapa Revisar: grava antes, se preciso, e conclui. */
export type GestoDtc = 'encaminhar' | 'conferir' | 'emitir';
/** Pendência local ou do servidor, com a etapa de "Corrigir" e, quando houver, o campo que recebe o foco. */
export type PendenciaDtc = { id: string; etapa: EtapaDtc; mensagem: string; alvo?: string };

export type PropsAssistenteDtc = {
  tipo: TipoDtc;
  servidor: Servidor;
  /** Número do vínculo, quando a tela que abriu já o conhece (a ficha); senão, vem do cadastro de referência. */
  numeroVinculo?: number | null;
  /** DTC salva (prévia da API: documento e fonte com a prova); `null` na DTC nova. */
  previaInicial: PreviaDtc | null;
  csrf: string;
  papel: Papel;
  /** Flags do item da lista (matriz + regra de linha da API). Sem elas, a DTC é da própria sessão (nova ou cópia). */
  acoes?: AcoesDocumento;
  /** Aberta pela aba Devolvidas (fatia 5): a faixa com o motivo, lido pela rota auditada. */
  devolvida?: boolean;
  /** Elegibilidade da emissão vinda da lista: o modelo sem aprovação aparece antes de qualquer tentativa. */
  emissaoItem?: CamposFilaDocumento['emissao'];
  etapaInicial?: EtapaDtc;
  focarTitulo?: boolean;
  /** Rótulo do botão de saída ("Fechar" na DTC nova; "Voltar à lista" na aberta pela lista). */
  rotuloFechar: string;
  /** Etapa trocada pelo operador: o endereço a guarda por replaceState. */
  onEtapa?: (etapa: EtapaDtc) => void;
  /** Primeiro salvamento (DTC nova): o endereço passa a ser o do documento, na etapa aberta. */
  onSalvo?: (documento: DocumentoDtc, etapa: EtapaDtc) => void;
  /** Sai do assistente; `aviso` é o resultado da ação (ex.: DTC conferida), mostrado na tela seguinte. */
  onFechar: (aviso?: string) => void;
  /** Relê a DTC salva (depois de um conflito de edição); sem ela, o botão "Recarregar a DTC" não aparece. */
  onRecarregar?: () => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
};

export type EtapasDtc = Array<readonly [EtapaDtc, string]>;

/** A etapa própria do tipo: Cargos (Comissionado), Documentação (INSS) ou nenhuma (IPAM). */
function etapaDoTipo(tipo: TipoDtc): EtapasDtc {
  if (tipo === 'DTC_COMISSIONADO') return [['cargos', 'Cargos'] as const];
  if (tipo === 'DTC_INSS') return [['documentacao', 'Documentação'] as const];
  return [];
}

/** Etapas da DTC por tipo (FR-020): Dados, Períodos, a do tipo (Cargos ou Documentação) e Revisar. */
export function etapasDoTipo(tipo: TipoDtc): EtapasDtc {
  return [['dados', 'Dados'], ['periodos', 'Períodos'], ...etapaDoTipo(tipo), ['revisar', 'Revisar']];
}
