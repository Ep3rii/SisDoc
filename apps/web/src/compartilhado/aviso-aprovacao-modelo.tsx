import type { TipoDtc } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { EMISSAO_INDISPONIVEL_MODELO } from './glossario';

export type TipoDocumento = 'DOF' | TipoDtc;

/**
 * Limite próprio de cada tipo (FR-022; princípio V), uma vez por tela: só o tipo da tela aparece (glossário, "Avisos").
 * Desde a fatia 11, o estado do modelo vem por item (`emissao.motivo`), e o aviso genérico "Sobre a emissão oficial" saiu:
 * a revisão e a fila dizem "Emissão indisponível: modelo aguardando aprovação" só quando é o caso.
 */
const TRECHOS_TIPO: Partial<Record<TipoDocumento, string>> = {
  DTC_COMISSIONADO: 'Os totais da DTC Comissionado são inferidos.',
  DTC_INSS: 'O modelo da DTC INSS permanece provisório.',
};
export const avisoDoTipo = (tipo: TipoDocumento): string | null => TRECHOS_TIPO[tipo] ?? null;

/** Nome curto do limite de cada tipo (US4; FR-022), à frente do trecho, no assistente da DTC (fatia 12). */
const TITULOS_TIPO: Partial<Record<TipoDocumento, string>> = {
  DTC_COMISSIONADO: 'Totais inferidos',
  DTC_INSS: 'Modelo INSS provisório',
};

/**
 * Aviso do limite do tipo, uma vez por tela (FR-022; princípio V): no assistente da DTC fica no cabeçalho, visível em
 * todas as etapas, sem repetição nas etapas nem na prévia. Estático (nada mudou quando a tela abre): sem região viva.
 */
export function AvisoDoTipo({ tipo }: { tipo: TipoDocumento }): JSX.Element | null {
  const titulo = TITULOS_TIPO[tipo];
  const trecho = TRECHOS_TIPO[tipo];
  if (!titulo || !trecho) return null;
  return (
    <p className="aviso-situacao aviso-tipo">
      <strong>{titulo}.</strong> {trecho}
    </p>
  );
}

/**
 * Aviso unificado por situação (glossário, "Avisos"): um selo por situação ("Conferida — aguardando emissão")
 * e, quando o modelo do tipo ainda não tem aprovação formal, o estado de emissão indisponível, mostrado antes
 * da revisão. Sem mudança na API nesta fatia, o estado do modelo vem da recusa da emissão; a fatia 5 o traz por
 * item (`emissao.motivo = 'modelo_sem_aprovacao'`). O selo é estático, sem região viva: nada mudou quando a
 * tela abre.
 */
export function AvisoSituacao({ selo }: { selo: string }): JSX.Element {
  return (
    <p className="aviso-situacao selo-documento">
      <strong>{selo}</strong>
    </p>
  );
}

/** Estado que muda depois da tentativa de emissão: anunciado como status. */
export function AvisoModeloSemAprovacao({ tipo, id }: { tipo: string; id?: string }): JSX.Element {
  return (
    <p id={id} className="aviso-situacao bloqueio-modelo" role="status">
      <strong>{EMISSAO_INDISPONIVEL_MODELO}</strong>. O modelo de {tipo} ainda não tem aprovação formal registrada; a
      emissão fica bloqueada até o responsável registrar a aprovação.
    </p>
  );
}
