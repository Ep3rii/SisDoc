import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { ID_TIPOS_NOVA_DTC } from './tipos-ficha';

export type EscolhaTipoDtc = {
  escolhendoTipo: boolean;
  setEscolhendoTipo: Dispatch<SetStateAction<boolean>>;
  botaoNovaDtc: RefObject<HTMLButtonElement | null>;
};

/** Grupo dos tipos da nova DTC, aberto pelo botão "Nova DTC ▾" da faixa. */
export function useEscolhaTipoDtc(): EscolhaTipoDtc {
  const [escolhendoTipo, setEscolhendoTipo] = useState(false);
  const botaoNovaDtc = useRef<HTMLButtonElement>(null);
  // Esc fecha o seletor do tipo da nova DTC e devolve o foco ao botão que o abriu (o padrão que a lista usava até a fatia 12).
  useEffect(() => {
    if (!escolhendoTipo) return undefined;
    function tecla(evento: KeyboardEvent): void {
      if (evento.key !== 'Escape') return;
      // Só com o foco no grupo ou no próprio botão: Esc em outro campo (o seletor de vínculo) mantém o comportamento nativo.
      const ativo = document.activeElement;
      if (!(ativo instanceof Element)) return;
      if (!(ativo === botaoNovaDtc.current || ativo.closest(`#${ID_TIPOS_NOVA_DTC}`))) return;
      setEscolhendoTipo(false);
      botaoNovaDtc.current?.focus();
    }
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [escolhendoTipo]);
  return { escolhendoTipo, setEscolhendoTipo, botaoNovaDtc };
}
