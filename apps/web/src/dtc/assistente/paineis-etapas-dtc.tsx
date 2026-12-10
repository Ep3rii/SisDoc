import type { JSX, ReactNode, Ref } from 'react';
import type { EtapaDtc } from '../../aplicacao/rotas';
import { EtapaCargos } from '../etapas/etapa-cargos-dtc';
import { EtapaDados } from '../etapas/etapa-dados-dtc';
import { EtapaDocumentacao } from '../etapas/etapa-documentacao-dtc';
import { EtapaPeriodos } from '../etapas/etapa-periodos-dtc';
import { EtapaRevisarDtc } from '../etapas/etapa-revisar-dtc';
import type { EstadoAssistenteDtc } from './use-assistente-dtc';

/** Painel de uma etapa: todos ficam montados e só o da etapa aberta aparece (o que foi digitado não se perde). */
function PainelEtapaDtc({
  id,
  codigo,
  etapa,
  children,
}: {
  id: string;
  codigo: EtapaDtc;
  etapa: EtapaDtc;
  children: ReactNode;
}): JSX.Element {
  return (
    <div
      role="tabpanel"
      id={`${id}-painel-${codigo}`}
      aria-labelledby={`${id}-aba-${codigo}`}
      hidden={etapa !== codigo}
    >
      {children}
    </div>
  );
}

/** Os painéis das etapas: Dados, Períodos, a do tipo (Cargos ou Documentação) e Revisar. */
export function PaineisEtapasDtc({ e }: { e: EstadoAssistenteDtc }): JSX.Element {
  const { id, etapa, titulos, podeEditar } = e;
  const tipo = e.props.tipo;
  const numeroEtapa = (codigo: EtapaDtc): number => e.etapas.findIndex(([item]) => item === codigo) + 1;
  const baseEtapa = { id, tipo, conteudo: e.conteudo, bloqueado: e.bloqueado, alterar: e.alterar };
  return (
    <>
      <PainelEtapaDtc id={id} codigo="dados" etapa={etapa}>
        <EtapaDados
          {...baseEtapa}
          numero={numeroEtapa('dados')}
          titulo={titulos.dados as Ref<HTMLHeadingElement>}
          somenteLeitura={!podeEditar}
          fonteOriginal={podeEditar ? e.fonteOriginal : null}
          fonteLeitura={e.fonteEdicao ?? e.fonteLeitura}
          numeroVinculo={e.numeroVinculo}
          mascaras={e.documento?.mascarasProcesso ?? []}
        />
      </PainelEtapaDtc>
      <PainelEtapaDtc id={id} codigo="periodos" etapa={etapa}>
        <EtapaPeriodos
          {...baseEtapa}
          numero={numeroEtapa('periodos')}
          titulo={titulos.periodos as Ref<HTMLHeadingElement>}
        />
      </PainelEtapaDtc>
      {tipo === 'DTC_COMISSIONADO' && (
        <PainelEtapaDtc id={id} codigo="cargos" etapa={etapa}>
          <EtapaCargos
            {...baseEtapa}
            numero={numeroEtapa('cargos')}
            titulo={titulos.cargos as Ref<HTMLHeadingElement>}
          />
        </PainelEtapaDtc>
      )}
      {tipo === 'DTC_INSS' && (
        <PainelEtapaDtc id={id} codigo="documentacao" etapa={etapa}>
          <EtapaDocumentacao
            {...baseEtapa}
            numero={numeroEtapa('documentacao')}
            titulo={titulos.documentacao as Ref<HTMLHeadingElement>}
          />
        </PainelEtapaDtc>
      )}
      <PainelEtapaDtc id={id} codigo="revisar" etapa={etapa}>
        <EtapaRevisarDtc e={e} numero={numeroEtapa('revisar')} />
      </PainelEtapaDtc>
    </>
  );
}
