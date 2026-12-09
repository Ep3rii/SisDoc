import type { PreconferenciaDof, SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect, useId, useRef, useState, type Ref } from 'react';
import { AvisoModeloSemAprovacao } from '../compartilhado/aviso-aprovacao-modelo';
import { dataTabela } from '../compartilhado/datas-tabela';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { DESCRICAO_EMITIR_AGORA, EMISSAO_INDISPONIVEL_MODELO, NOME_DOF } from '../compartilhado/glossario';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { api, ErroApi } from '../infraestrutura/api';
import type { EtapaDof } from '../aplicacao/rotas';
import { ConfirmacaoInicioDof } from './confirmacao-inicio-dof';
import { tituloEtapa } from './contexto-editor-dof';
import { EscolhaCoordenadorDof } from './encaminhamento-dof';
import type { EditorDof, Pendencia } from './use-editor-dof';

type Props = {
  e: EditorDof;
  titulo: Ref<HTMLHeadingElement>;
  ativa: boolean;
  podeConferir: boolean;
  podeEmitir: boolean;
  numeroVinculo: number | null;
  onEmitido: (situacao: SituacaoEmissao) => void;
  onFechar: (mensagem?: string) => void;
};

type Escolha = 'enviar' | 'emitir' | 'conferir';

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

/**
 * Etapa "Concluir" (fatia 10; FR-013; US2 cena 4): pendências com "Corrigir" para a etapa certa e a escolha entre
 * "Enviar para conferência" (coordenador sugerido e busca de outro), "Emitir agora" (matriz e flags, confirmado no
 * diálogo único com o resumo, nunca `window.confirm`; FR-031) e conferir sem emitir. Cada gesto grava antes, se houver
 * alteração, com o motivo único (contracts/rascunho-dof-gravacao.md §4).
 */
export function EtapaConcluir({
  e,
  titulo,
  ativa,
  podeConferir,
  podeEmitir,
  numeroVinculo,
  onEmitido,
  onFechar,
}: Props) {
  const confirmar = useConfirmacao();
  const idBase = useId();
  const rascunho = e.rascunho;
  const editavel = e.podeSalvar && !e.somenteLeitura;
  const [escolha, setEscolha] = useState<Escolha>('enviar');
  const [destinatario, setDestinatario] = useState<{ id: string; nome: string } | null>(null);
  const [verificacao, setVerificacao] = useState<{ revisao: number; relatorio: PreconferenciaDof } | null>(null);
  const [provaFonte, setProvaFonte] = useState<{ revisao: number; prova: string } | null>(null);
  const [verificando, setVerificando] = useState(false);
  /** A lista de coordenadores só é pedida quando o operador chega a Concluir (nada é consultado antes). */
  const [visitada, setVisitada] = useState(ativa);
  useEffect(() => {
    if (ativa) setVisitada(true);
  }, [ativa]);
  /** Voltar à janela (outra aba, outro programa) relê a fonte: a prova da verificação acompanha a fonte atual. */
  const [atualizacao, setAtualizacao] = useState(0);
  useEffect(() => {
    if (!ativa) return undefined;
    const reler = () => {
      setProvaFonte(null);
      setVerificacao(null);
      setAtualizacao((valor) => valor + 1);
    };
    window.addEventListener('focus', reler);
    return () => window.removeEventListener('focus', reler);
  }, [ativa]);
  const modeloSemAprovacao = e.modeloSemAprovacao;

  // A verificação do servidor roda sozinha ao abrir a etapa com o rascunho salvo (sem alterações locais pendentes).
  // O autor com o rascunho encaminhado não confere nem emite: nada a verificar até retirar o encaminhamento.
  const precisaVerificar =
    ativa &&
    rascunho !== null &&
    !e.naoSalvo &&
    (podeConferir || podeEmitir) &&
    e.ocupado === null &&
    !e.edicaoIndisponivel &&
    !e.somenteLeitura;
  const revisao = rascunho?.revisao;
  const documento = rascunho?.id;
  const verificarRelatorio = editavel && !e.edicaoIndisponivel;
  const avisarErro = useRef(e.onErro);
  avisarErro.current = e.onErro;
  useEffect(() => {
    if (!precisaVerificar || !documento || revisao === undefined) return undefined;
    if (provaFonte?.revisao === revisao && (!verificarRelatorio || verificacao?.revisao === revisao)) return undefined;
    let corrente = true;
    setVerificando(true);
    (async () => {
      const fonte = await api.obterPreviaDof(documento);
      if (!corrente) return;
      if (fonte.documentoId !== documento || fonte.revisao !== revisao) {
        throw new ErroApi(409, 'O rascunho mudou durante a verificação. Reabra-o e confira a prévia de novo.');
      }
      setProvaFonte({ revisao, prova: fonte.provaFonte });
      if (!verificarRelatorio) return;
      const relatorio = await api.verificarPreconferenciaDof(documento, fonte.provaFonte);
      if (corrente && relatorio.documentoId === documento && relatorio.revisao === revisao)
        setVerificacao({ revisao, relatorio });
    })()
      .catch((erro: unknown) => {
        if (corrente) avisarErro.current(erro);
      })
      .finally(() => {
        if (corrente) setVerificando(false);
      });
    return () => {
      corrente = false;
    };
  }, [
    precisaVerificar,
    documento,
    revisao,
    verificarRelatorio,
    provaFonte?.revisao,
    verificacao?.revisao,
    atualizacao,
  ]);

  const relatorio = verificacao && verificacao.revisao === revisao && !e.naoSalvo ? verificacao.relatorio : null;
  const pendenciasServidor: Pendencia[] = (relatorio?.bloqueios ?? [])
    .filter((item) => !(item.codigo === 'processo_ausente' && e.pendencias.some((local) => local.id === 'processo')))
    .map((item) => ({
      id: `servidor-${item.codigo}`,
      etapa: ETAPA_BLOQUEIO[item.codigo] ?? 'concluir',
      mensagem: item.mensagem,
    }));
  const pendencias = [...e.pendencias, ...pendenciasServidor];
  const ocupado = e.ocupado !== null;
  const opcoes: Array<[Escolha, string]> = [
    ['enviar', 'Enviar para conferência'],
    ...(podeEmitir ? [['emitir', 'Emitir agora'] as [Escolha, string]] : []),
    ...(podeConferir ? [['conferir', 'Conferir eu mesmo, sem emitir'] as [Escolha, string]] : []),
  ];
  const escolhaAtual = opcoes.some(([codigo]) => codigo === escolha) ? escolha : 'enviar';
  const salvarAntes = !rascunho || e.naoSalvo;
  /** Por que a ação final não pode rodar agora (FR-032), ao lado do botão. */
  const motivoAcao = ocupado
    ? null
    : salvarAntes && e.bloqueioSalvar
      ? e.bloqueioSalvar.mensagem
      : escolhaAtual !== 'enviar' && pendencias.length
        ? `Resolva as pendências acima para ${escolhaAtual === 'emitir' ? 'emitir' : 'conferir'}.`
        : escolhaAtual === 'emitir' && modeloSemAprovacao
          ? `${EMISSAO_INDISPONIVEL_MODELO}.`
          : escolhaAtual === 'enviar' && !destinatario
            ? 'Escolha o coordenador que vai conferir.'
            : !e.revisouPrevia
              ? 'Marque "Revisei a prévia" para concluir.'
              : null;

  async function concluir() {
    if (motivoAcao) return;
    if (escolhaAtual === 'enviar' && destinatario) {
      await e.encaminhar(destinatario.id, destinatario.nome);
      return;
    }
    if (escolhaAtual === 'conferir') {
      if (await e.conferir()) {
        onFechar('DOF conferida. Ela aparece em Conferidas para emissão, conforme as aprovações do modelo e da regra.');
      }
      return;
    }
    // Emitir agora: diálogo único com o resumo do documento; nada é gravado se o operador cancelar (FR-031).
    if (
      !(await confirmar({
        titulo: 'Emitir agora',
        rotuloAcao: 'Emitir agora',
        descricao: DESCRICAO_EMITIR_AGORA,
        resumo: [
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
        ],
      }))
    )
      return;
    const situacao = await e.emitir();
    if (situacao) onEmitido(situacao);
  }

  async function retirar() {
    if (!rascunho?.encaminhamento) return;
    const motivo = await confirmar({
      titulo: 'Retirar encaminhamento',
      rotuloAcao: 'Retirar encaminhamento',
      descricao: 'O rascunho volta para você e pode ser editado de novo. O coordenador deixa de vê-lo na fila dele.',
      resumo: [
        ['Documento', `DOF — ${NOME_DOF}`],
        ['Servidor', rascunho.nome],
        ['Encaminhada a', rascunho.encaminhamento.destinatarioNome],
      ],
      motivo: { rotulo: 'Motivo da retirada' },
    });
    if (motivo) await e.recolher(motivo);
  }

  const rotuloAcao =
    escolhaAtual === 'enviar'
      ? salvarAntes
        ? 'Salvar e encaminhar'
        : 'Encaminhar'
      : escolhaAtual === 'emitir'
        ? 'Emitir agora'
        : salvarAntes
          ? 'Salvar e conferir'
          : 'Conferir';
  const rotuloOcupado =
    e.ocupado === 'salvar' || (e.ocupado === 'encaminhar' && salvarAntes)
      ? 'Salvando...'
      : e.ocupado === 'encaminhar'
        ? 'Encaminhando...'
        : e.ocupado === 'emitir'
          ? 'Emitindo...'
          : e.ocupado === 'conferir'
            ? 'Conferindo...'
            : null;
  return (
    <>
      <h3 id={`${e.id}-titulo-concluir`} ref={titulo} tabIndex={-1}>
        3. Concluir
      </h3>
      <section aria-labelledby={`${idBase}-pendencias`}>
        <h4 id={`${idBase}-pendencias`}>Pendências</h4>
        {verificando && <p role="status">Verificando pendências no servidor...</p>}
        {pendencias.length === 0 ? (
          <p>Nenhuma pendência encontrada{relatorio ? ' nesta verificação' : ''}.</p>
        ) : (
          <ul className="pendencias-dof">
            {pendencias.map((pendencia) => (
              <li key={pendencia.id}>
                <span id={`${idBase}-${pendencia.id}`}>
                  {tituloEtapa(pendencia.etapa)}: {pendencia.mensagem}
                </span>
                {pendencia.etapa !== 'concluir' && !e.edicaoIndisponivel && (
                  <button
                    type="button"
                    className="secundario"
                    aria-describedby={`${idBase}-${pendencia.id}`}
                    onClick={() => e.irPara(pendencia.etapa, pendencia.alvo)}
                  >
                    Corrigir
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {relatorio && relatorio.avisos.length > 0 && (
          <details>
            <summary>Avisos da verificação ({relatorio.avisos.length})</summary>
            <ul>
              {relatorio.avisos.map((item) => (
                <li key={item.codigo}>{item.mensagem}</li>
              ))}
            </ul>
          </details>
        )}
        {editavel && e.naoSalvo && (
          <p className="aviso">
            Com alterações ainda não salvas, a verificação completa do servidor roda depois de salvar; a ação escolhida
            abaixo salva antes{rascunho ? ', com o motivo informado no rodapé' : ''}.
          </p>
        )}
      </section>
      {rascunho && (e.podeSalvar || e.somenteLeitura) && (
        <ConfirmacaoInicioDof
          rascunho={rascunho}
          csrf={e.csrf}
          bloqueado={e.naoSalvo || ocupado}
          somenteLeitura={e.edicaoIndisponivel}
          onAtualizar={e.setRascunho}
          onOcupado={(valor) => e.setOcupado(valor ? 'confirmar-inicio' : null)}
          onErro={e.onErro}
          onLimpar={e.onLimpar}
        />
      )}
      {editavel && rascunho?.encaminhamento ? (
        <section className="separado" aria-labelledby={`${idBase}-encaminhada`}>
          <h4 id={`${idBase}-encaminhada`}>Encaminhada para conferência</h4>
          <p>
            Encaminhada a <strong>{rascunho.encaminhamento.destinatarioNome}</strong>, desde{' '}
            {dataTabela(rascunho.encaminhamento.encaminhadoEm.slice(0, 10))}. As edições ficam bloqueadas até a retirada
            ou a devolução.
          </p>
          {!rascunho.encaminhamento.destinatarioDisponivel && (
            <p className="aviso erro" role="alert">
              O destinatário deixou de ser coordenador ativo. Retire o encaminhamento e escolha outro.
            </p>
          )}
          <button type="button" className="secundario" disabled={ocupado} onClick={() => void retirar()}>
            {e.ocupado === 'recolher' ? 'Retirando...' : 'Retirar encaminhamento'}
          </button>
        </section>
      ) : editavel ? (
        <section className="separado" aria-labelledby={`${idBase}-acao`}>
          <h4 id={`${idBase}-acao`}>Como concluir</h4>
          <fieldset disabled={ocupado} className="escolha-conclusao">
            <legend className="sr-only">Escolha como concluir a DOF</legend>
            {opcoes.map(([codigo, rotulo]) => (
              <label key={codigo} className="marcador">
                <input
                  type="radio"
                  name={`${idBase}-escolha`}
                  value={codigo}
                  checked={escolhaAtual === codigo}
                  onChange={() => setEscolha(codigo)}
                />
                {rotulo}
              </label>
            ))}
          </fieldset>
          {visitada && (
            <div hidden={escolhaAtual !== 'enviar'}>
              <EscolhaCoordenadorDof
                id={idBase}
                destinatario={destinatario}
                desabilitado={ocupado}
                onEscolher={setDestinatario}
                onErro={e.onErro}
              />
            </div>
          )}
          {escolhaAtual === 'emitir' && modeloSemAprovacao && <AvisoModeloSemAprovacao tipo="DOF" />}
          <label className="marcador">
            <input
              type="checkbox"
              checked={e.revisouPrevia}
              disabled={ocupado}
              onChange={(evento) => e.setRevisouPrevia(evento.target.checked)}
            />
            Revisei a prévia
          </label>
          <div className="acoes">
            <button
              type="button"
              disabled={motivoAcao !== null || ocupado}
              aria-describedby={motivoAcao ? `${idBase}-motivo` : undefined}
              onClick={() => {
                void concluir().catch(e.onErro);
              }}
            >
              {rotuloOcupado ?? rotuloAcao}
            </button>
            <MotivoBloqueio id={`${idBase}-motivo`} motivo={motivoAcao} />
          </div>
        </section>
      ) : null}
      {/* Fatia 11: o destinatário confere, emite ou devolve na tela de revisão; aqui, quem só lê vê o aviso. */}
      {rascunho && e.somenteLeitura && (
        <p className="aviso">Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.</p>
      )}
    </>
  );
}
