import { useId, type JSX } from 'react';
import { AbasEtapas } from '../compartilhado/abas-etapas';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { PainelPreviaAssistente } from '../compartilhado/previa-assistente';
import { CabecalhoAssistenteDtc } from './assistente/cabecalho-assistente-dtc';
import { DtcEmitida } from './assistente/dtc-emitida';
import { PaineisEtapasDtc } from './assistente/paineis-etapas-dtc';
import { RodapeAssistenteDtc } from './assistente/rodape-assistente-dtc';
import type { PropsAssistenteDtc } from './assistente/tipos-assistente-dtc';
import { useAssistenteDtc } from './assistente/use-assistente-dtc';

/**
 * DTC em tela única por etapas (fatia 12; US4 cenas 2 e 3; FR-020, FR-022): Dados, Períodos, Cargos (Comissionado) ou
 * Documentação (INSS) e Revisar, com a etapa no endereço, o aviso do tipo uma vez no cabeçalho, a prévia ao vivo e o
 * rodapé com os totais, o indicador de não salvo, o motivo único (só a partir do 2º salvamento) e "Salvar" (ou Ctrl+S).
 * Na etapa Revisar, "Conferi a prévia com os documentos" e um gesto — "Enviar para conferência", "Conferir" ou
 * "Emitir agora" (este, confirmado no diálogo único de useConfirmacao) — fazem no máximo uma gravação (`POST /dtc` ou
 * `PATCH /dtc/:id`) e a ação. Um conflito de revisão (outra aba ou outra pessoa) é avisado sem sobrescrever nada.
 */
export function AssistenteDtc(props: PropsAssistenteDtc): JSX.Element {
  // O id sai daqui, uma vez: abas, painéis, campos e alvos de "Corrigir" dependem dele.
  const id = useId().replace(/:/g, '');
  const confirmar = useConfirmacao();
  const assistente = useAssistenteDtc(props, id, confirmar);
  if (assistente.emissao) return <DtcEmitida assistente={assistente} emissao={assistente.emissao} />;
  return (
    <section
      className={`estudio-dof assistente-dof assistente-dtc${assistente.previaRecolhida ? ' previa-recolhida' : ''}`}
      aria-labelledby={`${id}-titulo`}
    >
      <div className="area-dof">
        <div className="editor-dof">
          <CabecalhoAssistenteDtc assistente={assistente} />
          <AbasEtapas
            id={id}
            etapas={assistente.etapas}
            etapa={assistente.etapa}
            irPara={assistente.irPara}
            rotulo="Etapas da DTC"
          />
          <PaineisEtapasDtc assistente={assistente} />
          {assistente.mensagem && (
            <p className="aviso sucesso" role="status">
              {assistente.mensagem}
            </p>
          )}
        </div>
        <PainelPreviaAssistente
          titulo={`Prévia da ${assistente.rotulo}`}
          html={assistente.html}
          rodape={assistente.rodape}
          recolhida={assistente.previaRecolhida}
          onRecolher={assistente.setPreviaRecolhida}
          aviso={
            assistente.calculoLocal && 'erro' in assistente.calculoLocal
              ? assistente.calculoLocal.erro
              : 'Preparando a prévia...'
          }
        />
      </div>
      <RodapeAssistenteDtc assistente={assistente} />
    </section>
  );
}
