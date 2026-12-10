import { useEffect, useRef, type RefObject } from 'react';
import type { EtapaDtc } from '../../aplicacao/rotas';
import { useAlturaRodape } from '../../compartilhado/altura-rodape';
import { useFocoAposRecarga } from '../../compartilhado/foco-apos-recarga';
import type { PropsAssistenteDtc } from './tipos-assistente-dtc';
import type { EstadoDtc } from './use-estado-dtc';

type Titulo = RefObject<HTMLHeadingElement | null>;

export type FocoAssistenteDtc = {
  titulo: Titulo;
  titulos: Record<EtapaDtc, Titulo>;
  tituloEncaminhada: Titulo;
  tituloEmitida: Titulo;
  rodape: RefObject<HTMLElement | null>;
  irPara: (destino: EtapaDtc, alvo?: string) => void;
  focarAposAcao: () => void;
};

/**
 * Foco e medidas do assistente, nesta ordem de efeitos: o título ao abrir (quando pedido), a troca de etapa pedida pelo
 * operador, o título que aparece depois de encaminhar ou retirar, a altura do rodapé e o título da DTC emitida.
 */
export function useFocoAssistenteDtc(estado: EstadoDtc & { props: PropsAssistenteDtc }): FocoAssistenteDtc {
  const { alvoFoco, setEtapa, setFocoEtapa, focoEtapa, etapa, emissao } = estado;
  const focarTitulo = estado.props.focarTitulo;
  function irPara(destino: EtapaDtc, alvo?: string): void {
    alvoFoco.current = alvo ?? null;
    setEtapa(destino);
    setFocoEtapa((atual) => atual + 1);
    estado.props.onEtapa?.(destino);
  }
  const titulo = useRef<HTMLHeadingElement>(null);
  const titulos: Record<EtapaDtc, Titulo> = {
    dados: useRef<HTMLHeadingElement>(null),
    periodos: useRef<HTMLHeadingElement>(null),
    cargos: useRef<HTMLHeadingElement>(null),
    documentacao: useRef<HTMLHeadingElement>(null),
    revisar: useRef<HTMLHeadingElement>(null),
  };
  useEffect(() => {
    if (focarTitulo) titulo.current?.focus();
  }, [focarTitulo]);
  // Etapa trocada pelo operador: o foco vai ao título da etapa, ao campo de "Corrigir" ou, pelas setas, fica na aba.
  useEffect(() => {
    if (focoEtapa === 0) return;
    const alvo = alvoFoco.current ? document.getElementById(alvoFoco.current) : null;
    const focavel =
      alvo && !alvo.matches(':disabled') && !alvo.closest('[hidden]') && alvo.getClientRects().length > 0 ? alvo : null;
    (focavel ?? titulos[etapa].current)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só a troca pedida pelo operador move o foco
  }, [focoEtapa]);
  const tituloEncaminhada = useRef<HTMLHeadingElement>(null);
  /**
   * Encaminhar e retirar tiram da tela o botão acionado (a seção muda): o foco vai ao título da seção que aparece
   * ("Encaminhada para conferência") ou ao da etapa Revisar, e não cai no <body> (WCAG 2.4.3).
   */
  const focarAposAcao = useFocoAposRecarga(
    estado.ocupado === null,
    () => tituloEncaminhada.current ?? titulos.revisar.current,
  );
  const rodape = useRef<HTMLElement>(null);
  useAlturaRodape(rodape, emissao);
  const tituloEmitida = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (emissao) tituloEmitida.current?.focus();
  }, [emissao]);
  return { titulo, titulos, tituloEncaminhada, tituloEmitida, rodape, irPara, focarAposAcao };
}
