import type { JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { UltimaDevolucaoDof } from '../devolucao-dof';
import type { EditorDof } from '../use-editor-dof';

/** O que fazer quando a admissão da fonte mudou depois do cálculo salvo, conforme quem lê. */
function orientacaoAdmissaoDivergente(somenteLeitura: boolean, admissaoAtual: string | null): string {
  if (somenteLeitura) return ' Solicite ao autor o recolhimento e a conferência dos dados.';
  if (admissaoAtual) return ' Confira os lançamentos e salve de novo.';
  return ' A edição está indisponível até a correção na fonte.';
}

/** Situação do servidor e do rascunho logo abaixo do cabeçalho: revisão, última devolução e avisos de bloqueio. */
export function AvisosRascunhoDof({ e }: { e: EditorDof }): JSX.Element {
  const rascunho = e.rascunho;
  return (
    <>
      <p>
        {e.fonteEdicao.nome} — matrícula {e.fonteEdicao.matricula}. Admissão na fonte:{' '}
        {e.admissaoAtual ? dataTabela(e.admissaoAtual) : 'não informada'}.
      </p>
      {rascunho ? (
        <p>
          {rascunho.encaminhamento ? 'Rascunho encaminhado' : 'Rascunho'} — revisão {rascunho.revisao}. Ainda não
          conferido nem emitido.
        </p>
      ) : (
        <p>DOF nova: nada é gravado até você salvar.</p>
      )}
      {rascunho && e.podeSalvar && !e.somenteLeitura && (
        <UltimaDevolucaoDof rascunho={rascunho} onErro={e.onErro} onLimpar={e.onLimpar} />
      )}
      {rascunho && e.admissaoAtual !== rascunho.resultado.admissaoConsiderada && (
        <p className="aviso erro" role="alert">
          A admissão considerada no resultado salvo foi {dataTabela(rascunho.resultado.admissaoConsiderada)}, diferente
          da fonte atual.
          {orientacaoAdmissaoDivergente(e.somenteLeitura, e.admissaoAtual)}
        </p>
      )}
      {rascunho?.encaminhamento && !e.somenteLeitura && (
        <p className="aviso">Rascunho encaminhado: retire o encaminhamento na etapa Concluir para editar.</p>
      )}
    </>
  );
}
