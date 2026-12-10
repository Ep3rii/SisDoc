import { ROTULOS_DTC } from '@sisdoc/contratos';
import type { Confirmar } from '../../compartilhado/dialogo-confirmacao';
import { useFonteReferenciaDtc } from './fonte-dtc';
import { permissoesDaDtc, type PermissoesDtc } from './permissoes-dtc';
import { etapasDoTipo, type EtapasDtc, type PropsAssistenteDtc } from './tipos-assistente-dtc';
import { useCalculoDtc, type CalculoDtc } from './use-calculo-dtc';
import { useEstadoDtc, type EstadoDtc } from './use-estado-dtc';
import { useFocoAssistenteDtc, type FocoAssistenteDtc } from './use-foco-assistente-dtc';
import { useGestosDtc, type GestosDtc } from './use-gestos-dtc';
import { useGravacaoDtc, type GravacaoDtc } from './use-gravacao-dtc';

type BaseAssistenteDtc = {
  /** Prefixo dos ids da tela (abas, painéis, campos e alvos de "Corrigir"). */
  id: string;
  props: PropsAssistenteDtc;
  rotulo: string;
  etapas: EtapasDtc;
  /** Sai do assistente pelo botão do cabeçalho, se o operador aceitar descartar o que não salvou. */
  fechar: () => void;
};

/** Tudo o que as partes do assistente da DTC leem: o estado, as permissões, os derivados, o foco e os gestos. */
export type EstadoAssistenteDtc = BaseAssistenteDtc &
  EstadoDtc &
  PermissoesDtc &
  CalculoDtc &
  FocoAssistenteDtc &
  GravacaoDtc &
  GestosDtc;

/** Props das partes do assistente da DTC: todas leem o mesmo estado. */
export type PropsParteAssistenteDtc = { assistente: EstadoAssistenteDtc };

/**
 * O assistente da DTC em partes, chamadas na ordem dos efeitos: tela ativa e visita a Revisar (estado), leitura do
 * cadastro de referência, "não salvo" avisado ao pai (cálculo), foco e rodapé, e por último o Ctrl+S (gravação).
 */
export function useAssistenteDtc(props: PropsAssistenteDtc, id: string, confirmar: Confirmar): EstadoAssistenteDtc {
  const estado = useEstadoDtc(props);
  const permissoes = permissoesDaDtc(props.papel, estado.documento, estado.acoes, estado.ocupado !== null);
  useFonteReferenciaDtc(props.servidor, permissoes.podeEditar, props.onErro, estado.setFonteOriginal);
  const calculo = useCalculoDtc({ ...estado, ...permissoes, id, props });
  const foco = useFocoAssistenteDtc({ ...estado, props });
  const gravacao = useGravacaoDtc({ ...estado, ...permissoes, ...calculo, props });
  const rotulo = ROTULOS_DTC[props.tipo];
  const parcial = { ...estado, ...permissoes, ...calculo, ...foco, ...gravacao, props, rotulo };
  const gestos = useGestosDtc(parcial, confirmar);
  const fechar = (): void => {
    if (!props.confirmarSaida()) return;
    props.onPendente(false);
    props.onFechar();
  };
  return { ...parcial, ...gestos, id, etapas: etapasDoTipo(props.tipo), fechar };
}
