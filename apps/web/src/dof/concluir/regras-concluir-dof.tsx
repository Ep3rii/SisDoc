import type { PreconferenciaDof, RascunhoDof } from '@sisdoc/contratos';
import type { EtapaDof } from '../../aplicacao/rotas';
import type { ItemResumo } from '../../compartilhado/dialogo-confirmacao';
import { EMISSAO_INDISPONIVEL_MODELO, NOME_DOF } from '../../compartilhado/glossario';
import type { BloqueioSalvar } from '../editor/tipos-editor-dof';
import type { EditorDof, Gesto, Pendencia } from '../use-editor-dof';

export type EscolhaConclusao = 'enviar' | 'emitir' | 'conferir';
export type OpcaoConclusao = [EscolhaConclusao, string];

/** Etapa de cada bloqueio da verificação do servidor ("Corrigir"); os do cadastro se corrigem na origem. */
const ETAPA_BLOQUEIO: Partial<Record<PreconferenciaDof['bloqueios'][number]['codigo'], EtapaDof>> = {
  processo_ausente: 'texto',
  processo_invalido: 'texto',
  mascaras_ausentes: 'texto',
  variaveis_ausentes: 'texto',
  variaveis_malformadas: 'texto',
  periodo_inconsistente: 'lancamentos',
  calculo_invalido: 'lancamentos',
  calculo_divergente: 'lancamentos',
  admissao_alterada: 'lancamentos',
};

/** Bloqueios do servidor como pendências; o processo ausente já aparece na pendência local, sem repetir. */
function pendenciasDoServidor(relatorio: PreconferenciaDof | null, locais: Pendencia[]): Pendencia[] {
  return (relatorio?.bloqueios ?? [])
    .filter((item) => !(item.codigo === 'processo_ausente' && locais.some((local) => local.id === 'processo')))
    .map((item) => ({
      id: `servidor-${item.codigo}`,
      etapa: ETAPA_BLOQUEIO[item.codigo] ?? 'concluir',
      mensagem: item.mensagem,
    }));
}

function opcoesConclusao(podeEmitir: boolean, podeConferir: boolean): OpcaoConclusao[] {
  return [
    ['enviar', 'Enviar para conferência'],
    ...(podeEmitir ? [['emitir', 'Emitir agora'] as OpcaoConclusao] : []),
    ...(podeConferir ? [['conferir', 'Conferir eu mesmo, sem emitir'] as OpcaoConclusao] : []),
  ];
}

type SituacaoAcao = {
  ocupado: boolean;
  salvarAntes: boolean;
  bloqueioSalvar: BloqueioSalvar | null;
  escolha: EscolhaConclusao;
  pendencias: number;
  modeloSemAprovacao: boolean;
  temDestinatario: boolean;
  revisouPrevia: boolean;
};

/** Por que a ação final não pode rodar agora (FR-032), ao lado do botão; a ordem é a prioridade das mensagens. */
function motivoAcaoConcluir(situacao: SituacaoAcao): string | null {
  if (situacao.ocupado) return null;
  if (situacao.salvarAntes && situacao.bloqueioSalvar) return situacao.bloqueioSalvar.mensagem;
  if (situacao.escolha !== 'enviar' && situacao.pendencias) {
    return `Resolva as pendências acima para ${situacao.escolha === 'emitir' ? 'emitir' : 'conferir'}.`;
  }
  if (situacao.escolha === 'emitir' && situacao.modeloSemAprovacao) return `${EMISSAO_INDISPONIVEL_MODELO}.`;
  if (situacao.escolha === 'enviar' && !situacao.temDestinatario) return 'Escolha o coordenador que vai conferir.';
  if (!situacao.revisouPrevia) return 'Marque "Revisei a prévia" para concluir.';
  return null;
}

function rotuloAcaoConcluir(escolha: EscolhaConclusao, salvarAntes: boolean): string {
  if (escolha === 'enviar') return salvarAntes ? 'Salvar e encaminhar' : 'Encaminhar';
  if (escolha === 'emitir') return 'Emitir agora';
  return salvarAntes ? 'Salvar e conferir' : 'Conferir';
}

/** Rótulo do botão durante o gesto; encaminhar com alterações começa salvando. */
function rotuloOcupadoConcluir(ocupado: Gesto | null, salvarAntes: boolean): string | null {
  if (ocupado === 'salvar' || (ocupado === 'encaminhar' && salvarAntes)) return 'Salvando...';
  if (ocupado === 'encaminhar') return 'Encaminhando...';
  if (ocupado === 'emitir') return 'Emitindo...';
  if (ocupado === 'conferir') return 'Conferindo...';
  return null;
}

export type SituacaoConcluirDof = {
  /** Locais e do servidor, nessa ordem. */
  pendencias: Pendencia[];
  ocupado: boolean;
  opcoes: OpcaoConclusao[];
  /** A escolha do operador, ou "enviar" quando a escolha deixou de estar disponível. */
  escolha: EscolhaConclusao;
  salvarAntes: boolean;
  motivoAcao: string | null;
  rotulo: string;
};

type EntradaSituacao = {
  e: EditorDof;
  relatorio: PreconferenciaDof | null;
  escolha: EscolhaConclusao;
  temDestinatario: boolean;
  podeEmitir: boolean;
  podeConferir: boolean;
};

/** Tudo o que a etapa Concluir mostra a partir do editor, da verificação do servidor e da escolha do operador. */
export function situacaoConcluirDof({
  e,
  relatorio,
  escolha,
  temDestinatario,
  podeEmitir,
  podeConferir,
}: EntradaSituacao): SituacaoConcluirDof {
  const pendencias = [...e.pendencias, ...pendenciasDoServidor(relatorio, e.pendencias)];
  const ocupado = e.ocupado !== null;
  const opcoes = opcoesConclusao(podeEmitir, podeConferir);
  const escolhaAtual = opcoes.some(([codigo]) => codigo === escolha) ? escolha : 'enviar';
  const salvarAntes = !e.rascunho || e.naoSalvo;
  const motivoAcao = motivoAcaoConcluir({
    ocupado,
    salvarAntes,
    bloqueioSalvar: e.bloqueioSalvar,
    escolha: escolhaAtual,
    pendencias: pendencias.length,
    modeloSemAprovacao: e.modeloSemAprovacao,
    temDestinatario,
    revisouPrevia: e.revisouPrevia,
  });
  const rotulo = rotuloOcupadoConcluir(e.ocupado, salvarAntes) ?? rotuloAcaoConcluir(escolhaAtual, salvarAntes);
  return { pendencias, ocupado, opcoes, escolha: escolhaAtual, salvarAntes, motivoAcao, rotulo };
}

/** Resumo do diálogo "Emitir agora" (FR-031): o documento, o servidor e a situação do rascunho. */
export function resumoEmitirAgoraDof(
  e: EditorDof,
  numeroVinculo: number | null,
  salvarAntes: boolean,
  rascunho: RascunhoDof | null,
): ItemResumo[] {
  return [
    ['Documento', `DOF — ${NOME_DOF}`],
    ['Servidor', e.fonteEdicao.nome],
    [
      'Matrícula e vínculo',
      <>
        <span className="nowrap">{e.fonteEdicao.matricula}</span>
        {numeroVinculo !== null ? ` · vínculo ${numeroVinculo}` : ''}
      </>,
    ],
    ['Conferência', 'Sem conferência anterior: a sua conferência fica registrada no mesmo ato da emissão.'],
    [
      'Rascunho',
      salvarAntes
        ? 'Com alterações não salvas: serão salvas antes de emitir.'
        : `Revisão ${rascunho?.revisao ?? 1}, salva.`,
    ],
  ];
}
