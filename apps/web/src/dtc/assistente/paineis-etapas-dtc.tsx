import type { JSX, Ref } from 'react';
import type { EtapaDtc } from '../../aplicacao/rotas';
import { PainelEtapa } from '../../compartilhado/abas-etapas';
import { EtapaCargos } from '../etapas/etapa-cargos-dtc';
import { EtapaDados } from '../etapas/etapa-dados-dtc';
import { EtapaDocumentacao } from '../etapas/etapa-documentacao-dtc';
import { EtapaPeriodos } from '../etapas/etapa-periodos-dtc';
import { EtapaRevisarDtc } from '../etapas/etapa-revisar-dtc';
import type { PropsParteAssistenteDtc } from './use-assistente-dtc';

/** Os painéis das etapas: Dados, Períodos, a do tipo (Cargos ou Documentação) e Revisar. */
export function PaineisEtapasDtc({ assistente }: PropsParteAssistenteDtc): JSX.Element {
  const { id, etapa, titulos, podeEditar } = assistente;
  const tipo = assistente.props.tipo;
  const numeroEtapa = (codigo: EtapaDtc): number => assistente.etapas.findIndex(([item]) => item === codigo) + 1;
  const baseEtapa = {
    id,
    tipo,
    conteudo: assistente.conteudo,
    bloqueado: assistente.bloqueado,
    alterar: assistente.alterar,
  };
  return (
    <>
      <PainelEtapa id={id} codigo="dados" etapa={etapa}>
        <EtapaDados
          {...baseEtapa}
          numero={numeroEtapa('dados')}
          titulo={titulos.dados as Ref<HTMLHeadingElement>}
          somenteLeitura={!podeEditar}
          fonteOriginal={podeEditar ? assistente.fonteOriginal : null}
          fonteLeitura={assistente.fonteEdicao ?? assistente.fonteLeitura}
          numeroVinculo={assistente.numeroVinculo}
          mascaras={assistente.documento?.mascarasProcesso ?? []}
        />
      </PainelEtapa>
      <PainelEtapa id={id} codigo="periodos" etapa={etapa}>
        <EtapaPeriodos
          {...baseEtapa}
          numero={numeroEtapa('periodos')}
          titulo={titulos.periodos as Ref<HTMLHeadingElement>}
        />
      </PainelEtapa>
      {tipo === 'DTC_COMISSIONADO' && (
        <PainelEtapa id={id} codigo="cargos" etapa={etapa}>
          <EtapaCargos
            {...baseEtapa}
            numero={numeroEtapa('cargos')}
            titulo={titulos.cargos as Ref<HTMLHeadingElement>}
          />
        </PainelEtapa>
      )}
      {tipo === 'DTC_INSS' && (
        <PainelEtapa id={id} codigo="documentacao" etapa={etapa}>
          <EtapaDocumentacao
            {...baseEtapa}
            numero={numeroEtapa('documentacao')}
            titulo={titulos.documentacao as Ref<HTMLHeadingElement>}
          />
        </PainelEtapa>
      )}
      <PainelEtapa id={id} codigo="revisar" etapa={etapa}>
        <EtapaRevisarDtc assistente={assistente} numero={numeroEtapa('revisar')} />
      </PainelEtapa>
    </>
  );
}
