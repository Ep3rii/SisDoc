import type { TipoDtc } from '@sisdoc/contratos';
import { EMISSAO_INDISPONIVEL_MODELO } from './glossario';

export type TipoDocumento = 'DOF' | TipoDtc;

/** Trecho próprio de cada tipo no aviso sobre a emissão oficial: só o tipo da tela aparece (glossário, "Avisos"). */
const TRECHOS_TIPO: Partial<Record<TipoDocumento, string>> = {
  DTC_COMISSIONADO: 'Os totais da DTC Comissionado são inferidos.',
  DTC_INSS: 'O modelo da DTC INSS permanece provisório.',
};

/**
 * Aviso sobre a emissão oficial, só com o trecho dos tipos da tela (DOF não fala de DTC). Sem mudança na API
 * nesta fatia, a tela não sabe se o modelo do tipo já foi aprovado: o aviso continua para todos os tipos até a
 * fatia 5 trazer o estado por item. Quando a recusa já mostrou "Emissão indisponível", a tela esconde este aviso.
 */
export function AvisoAprovacaoModelo({ tipos }: { tipos: ReadonlyArray<TipoDocumento> }) {
  const trechos = [...new Set(tipos)].flatMap((tipo) => TRECHOS_TIPO[tipo] ?? []);
  return (
    <details className="situacao-implantacao">
      <summary>Sobre a emissão oficial</summary>
      <p>
        A emissão com número e PDF depende da aprovação formal da regra e do
        modelo para este tipo de documento. Até lá, regras e prévias podem ser
        provisórias.{trechos.length > 0 && ` ${trechos.join(' ')}`}
      </p>
    </details>
  );
}

/**
 * Aviso unificado por situação (glossário, "Avisos"): um selo por situação ("Conferida — aguardando emissão")
 * e, quando o modelo do tipo ainda não tem aprovação formal, o estado de emissão indisponível, mostrado antes
 * da revisão. Sem mudança na API nesta fatia, o estado do modelo vem da recusa da emissão; a fatia 5 o traz por
 * item (`emissao.motivo = 'modelo_sem_aprovacao'`). O selo é estático, sem região viva: nada mudou quando a
 * tela abre.
 */
export function AvisoSituacao({ selo }: { selo: string }) {
  return <p className="aviso-situacao selo-documento"><strong>{selo}</strong></p>;
}

/** Estado que muda depois da tentativa de emissão: anunciado como status. */
export function AvisoModeloSemAprovacao({ tipo, id }: { tipo: string; id?: string }) {
  return <p id={id} className="aviso-situacao bloqueio-modelo" role="status">
    <strong>{EMISSAO_INDISPONIVEL_MODELO}</strong>. O modelo de {tipo} ainda não tem aprovação formal registrada; a emissão
    fica bloqueada até o responsável registrar a aprovação.
  </p>;
}
