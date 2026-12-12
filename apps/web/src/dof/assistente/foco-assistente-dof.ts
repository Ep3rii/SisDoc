import { useEffect, type RefObject } from 'react';
import type { EtapaDof } from '../../aplicacao/rotas';
import { focarAposTrocaDeEtapa } from '../../compartilhado/abas-etapas';
import type { EditorDof } from '../use-editor-dof';

export type TitulosEtapasDof = Record<EtapaDof, RefObject<HTMLHeadingElement | null>>;

/**
 * Foco do assistente: o título ao abrir (quando pedido) e, a cada troca de etapa pedida pelo operador, o título da
 * etapa, o campo que o "Corrigir" apontou ou, pelas setas, Home e End, a aba ativada (roving tabindex). Alvo
 * desabilitado ou oculto não recebe foco: vai ao título.
 */
export function useFocoAssistenteDof(
  focarTitulo: boolean | undefined,
  e: EditorDof,
  titulo: RefObject<HTMLHeadingElement | null>,
  titulos: TitulosEtapasDof,
): void {
  useEffect(() => {
    if (focarTitulo) titulo.current?.focus();
  }, [focarTitulo, titulo]);
  useEffect(() => {
    if (e.focoEtapa === 0) return;
    focarAposTrocaDeEtapa(e.alvoFoco.current, titulos[e.etapa].current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só a troca pedida pelo operador move o foco
  }, [e.focoEtapa]);
}
