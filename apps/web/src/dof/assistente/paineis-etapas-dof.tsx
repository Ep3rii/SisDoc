import type { SituacaoEmissao } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { EtapaConcluir } from '../concluir-dof';
import { EtapaLancamentos } from '../lancamentos/calculo-dof';
import { BlocosDof } from '../texto/blocos-dof';
import { ProcessoDof } from '../texto/processo-dof';
import type { EditorDof } from '../use-editor-dof';
import type { TitulosEtapasDof } from './foco-assistente-dof';

type Props = {
  e: EditorDof;
  pessoaId: string;
  vinculoId: string;
  titulos: TitulosEtapasDof;
  podeConferir: boolean;
  podeEmitir: boolean;
  numeroVinculo: number | null;
  onEmitido: (situacao: SituacaoEmissao) => void;
  onFechar: (mensagem?: string) => void;
};

/**
 * Os 3 painéis das etapas, sempre montados e alternados por `hidden`: trocar de etapa preserva o estado de cada uma
 * (blocos, histórico, coordenadores) e não repete consultas.
 */
export function PaineisEtapasDof({ e, pessoaId, vinculoId, titulos, ...concluir }: Props): JSX.Element {
  return (
    <>
      <div
        role="tabpanel"
        id={`${e.id}-painel-lancamentos`}
        aria-labelledby={`${e.id}-aba-lancamentos`}
        hidden={e.etapa !== 'lancamentos'}
      >
        <EtapaLancamentos e={e} pessoaId={pessoaId} vinculoId={vinculoId} titulo={titulos.lancamentos} />
      </div>
      <div
        role="tabpanel"
        id={`${e.id}-painel-texto`}
        aria-labelledby={`${e.id}-aba-texto`}
        hidden={e.etapa !== 'texto'}
      >
        <PainelTextoDof e={e} pessoaId={pessoaId} vinculoId={vinculoId} titulos={titulos} />
      </div>
      <div
        role="tabpanel"
        id={`${e.id}-painel-concluir`}
        aria-labelledby={`${e.id}-aba-concluir`}
        hidden={e.etapa !== 'concluir'}
      >
        <EtapaConcluir e={e} titulo={titulos.concluir} ativa={e.etapa === 'concluir'} {...concluir} />
      </div>
    </>
  );
}

function PainelTextoDof({
  e,
  pessoaId,
  vinculoId,
  titulos,
}: Pick<Props, 'e' | 'pessoaId' | 'vinculoId' | 'titulos'>): JSX.Element {
  const rascunho = e.rascunho;
  return (
    <>
      <h3 id={`${e.id}-titulo-texto`} ref={titulos.texto} tabIndex={-1}>
        2. Texto e processo
      </h3>
      <ProcessoDof
        id={e.id}
        processo={e.processo}
        remover={e.removerProcesso}
        salvo={rascunho?.processo ?? null}
        mascaras={rascunho?.mascarasProcesso ?? null}
        somenteLeitura={e.edicaoIndisponivel}
        onAlterar={e.alterarProcesso}
      />
      <BlocosDof
        pessoaId={pessoaId}
        vinculoId={vinculoId}
        blocos={e.blocos}
        salvos={new Set(rascunho?.blocos.map((bloco) => bloco.id) ?? [])}
        somenteLeitura={e.edicaoIndisponivel}
        onAlterar={e.alterarBlocos}
        onErro={e.onErro}
        onLimpar={e.onLimpar}
      />
    </>
  );
}
