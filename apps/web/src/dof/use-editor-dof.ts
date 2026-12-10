import { useEffect, useId } from 'react';
import { useTelaAtiva } from '../compartilhado/tela-ativa';
import type { Props } from './contexto-editor-dof';
import { criarAlteracoesDof } from './editor/alteracoes-dof';
import { listarPendenciasDof, motivoBloqueioSalvar } from './editor/bloqueios-dof';
import { estadoDoCalculo } from './editor/comparacao-dof';
import { fontesDaPrevia, previaNaTela } from './editor/previa-editor-dof';
import { situacaoEdicaoDof } from './editor/situacao-edicao-dof';
import type { EditorDof } from './editor/tipos-editor-dof';
import { useCalculoDof } from './editor/use-calculo-dof';
import { useEtapaDof } from './editor/use-etapa-dof';
import { useGestosDof } from './editor/use-gestos-dof';
import { useLancamentosDof } from './editor/use-lancamentos-dof';
import { useReferenciaDof } from './editor/use-referencia-dof';
import { useRascunhoEmEdicaoDof } from './editor/use-rascunho-em-edicao-dof';

export type { EditorDof, Gesto, Pendencia } from './editor/tipos-editor-dof';

/**
 * Estado único do assistente da DOF (fatia 10; contracts/rascunho-dof-gravacao.md §4): 3 etapas, alterações não salvas
 * de cálculo, texto e processo juntas, uma gravação (botão ou Ctrl+S) com no máximo um motivo e os gestos compostos
 * "Salvar e encaminhar", "Emitir agora" e "Salvar e conferir". Nada é gravado sem o operador pedir.
 */
export function useEditorDof(props: Props): EditorDof {
  const { pessoaId, vinculoId, nome, matricula, admissao, csrf, podeSalvar, onErro, onLimpar, onPendente } = props;
  const somenteLeitura = props.somenteLeitura ?? false;
  const id = useId();
  const etapa = useEtapaDof(props.etapaInicial, props.onEtapa);
  const { referencia, referenciaLidaEm } = useReferenciaDof(pessoaId, vinculoId, onErro);
  const lancamentos = useLancamentosDof(props.rascunhoInicial, admissao);
  const estadoCalculo = estadoDoCalculo(lancamentos);
  const edicao = useRascunhoEmEdicaoDof(props.rascunhoInicial, estadoCalculo);
  const { rascunho, ocupado } = edicao;
  const ativa = useTelaAtiva();
  const calculo = useCalculoDof({ ...lancamentos, pessoaId, vinculoId, admissao, rascunho });
  const situacao = situacaoEdicaoDof({ ...edicao, ...calculo, estadoCalculo, somenteLeitura });
  const { naoSalvo } = situacao;
  useEffect(() => {
    onPendente(naoSalvo || ocupado !== null);
  }, [naoSalvo, ocupado, onPendente]);
  const fontes = fontesDaPrevia({ ...lancamentos, referencia, referenciaLidaEm, rascunho, nome, matricula, admissao });
  const previa = previaNaTela({ ...edicao, ...fontes, previaLocal: calculo.previaLocal });
  const estadoDoEditor = {
    ...etapa,
    ...lancamentos,
    ...edicao,
    ...calculo,
    ...situacao,
    ...fontes,
    ...previa,
    id,
    podeSalvar,
  };
  const bloqueioSalvar = motivoBloqueioSalvar(estadoDoEditor);
  const gestos = useGestosDof({
    ...estadoDoEditor,
    csrf,
    bloqueioSalvar,
    estadoCalculo,
    ativa,
    onSalvo: props.onSalvo,
    onErro,
    onLimpar,
  });
  const alteracoes = criarAlteracoesDof({ ...estadoDoEditor, onErro });
  return {
    ...estadoDoEditor,
    nome,
    matricula,
    csrf,
    onErro,
    onLimpar,
    somenteLeitura,
    referencia,
    bloqueioSalvar,
    pendencias: listarPendenciasDof(estadoDoEditor),
    ...gestos,
    ...alteracoes,
  };
}
