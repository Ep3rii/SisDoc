import type { SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect, useRef, useState } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { NOME_DOF } from '../compartilhado/glossario';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { PreviaDocumento } from '../compartilhado/previa-documento';
import { PainelEmissao } from '../documentos/emissao';
import type { EtapaDof } from '../aplicacao/rotas';
import { BlocosDof } from './blocos-dof';
import { EtapaLancamentos } from './calculo-dof';
import { EtapaConcluir } from './concluir-dof';
import { ETAPAS_ASSISTENTE, tituloEtapa, type Props } from './contexto-editor-dof';
import { UltimaDevolucaoDof } from './devolucao-dof';
import { ProcessoDof } from './processo-dof';
import { useEditorDof } from './use-editor-dof';

const numero = (valor: number | undefined) => (valor === undefined ? '—' : valor.toLocaleString('pt-BR'));

/**
 * Assistente da DOF em 3 etapas (fatia 10; US2; FR-010 a FR-014): Lançamentos, Texto e processo e Concluir, com uma
 * gravação única (botão ou Ctrl+S) e no máximo um motivo, indicador de alterações não salvas, totais ao vivo no rodapé
 * de uma linha e prévia recolhível. Trocar de etapa não grava nada; a etapa vai ao endereço por replaceState.
 */
export function AssistenteDof(props: Props) {
  const e = useEditorDof(props);
  const [emitida, setEmitida] = useState<SituacaoEmissao | null>(null);
  const [previaRecolhida, setPreviaRecolhida] = useState(false);
  const rodape = useRef<HTMLElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const titulos = {
    lancamentos: useRef<HTMLHeadingElement>(null),
    texto: useRef<HTMLHeadingElement>(null),
    concluir: useRef<HTMLHeadingElement>(null),
  };
  useEffect(() => {
    if (props.focarTitulo) titulo.current?.focus();
  }, [props.focarTitulo]);
  // Etapa trocada pelo operador: o foco vai ao título da etapa, ao campo que o "Corrigir" apontou ou, pelas setas,
  // Home e End, fica na aba ativada (roving tabindex). Alvo desabilitado ou oculto não recebe foco: vai ao título.
  useEffect(() => {
    if (e.focoEtapa === 0) return;
    const alvo = e.alvoFoco.current ? document.getElementById(e.alvoFoco.current) : null;
    const focavel =
      alvo && !alvo.matches(':disabled') && !alvo.closest('[hidden]') && alvo.getClientRects().length > 0 ? alvo : null;
    (focavel ?? titulos[e.etapa].current)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só a troca pedida pelo operador move o foco
  }, [e.focoEtapa]);
  // Altura real do rodapé fixo para o espaço inferior e o scroll-padding: o foco por Tab nunca fica sob o rodapé,
  // mesmo quando ele quebra em mais de uma linha (achado 7 da revisão).
  useEffect(() => {
    const elemento = rodape.current;
    if (!elemento || typeof ResizeObserver === 'undefined') return undefined;
    const raiz = document.documentElement;
    const medir = () =>
      raiz.style.setProperty('--altura-rodape', `${Math.ceil(elemento.getBoundingClientRect().height)}px`);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    return () => {
      observador.disconnect();
      raiz.style.removeProperty('--altura-rodape');
    };
  }, [emitida]);
  const tituloEmitida = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (emitida) tituloEmitida.current?.focus();
  }, [emitida]);

  const numeroVinculo = e.fonteCompleta?.numeroVinculo ?? null;
  if (emitida) {
    return (
      <section className="painel" aria-labelledby="dof-emitida-titulo">
        <h2 id="dof-emitida-titulo" ref={tituloEmitida} tabIndex={-1}>
          DOF emitida
        </h2>
        <p>
          {e.rascunho?.nome ?? e.nome} — matrícula {e.rascunho?.matricula ?? e.matricula}.
        </p>
        <PainelEmissao situacao={emitida} onErro={e.onErro} onLimpar={e.onLimpar} />
        <button
          type="button"
          className="secundario"
          onClick={() => {
            props.onPendente(false);
            props.onFechar();
          }}
        >
          Voltar às DOFs
        </button>
      </section>
    );
  }

  const indice = ETAPAS_ASSISTENTE.findIndex(([codigo]) => codigo === e.etapa);
  const anterior = ETAPAS_ASSISTENTE[indice - 1];
  const proxima = ETAPAS_ASSISTENTE[indice + 1];
  /** Avançar a partir de Lançamentos com vazios destaca as células e leva à confirmação explícita (US2 cena 2). */
  function avancar(destino: EtapaDof) {
    if (e.etapa === 'lancamentos' && e.periodoValido && e.vaziosPendentes.length > 0 && !e.edicaoIndisponivel) {
      e.setDestacarVazios(true);
      e.irPara('lancamentos', `${e.id}-vazios`);
      return;
    }
    e.irPara(destino);
  }
  const resultado = e.previaLocal.resultado;
  const editavel = e.podeSalvar && !e.edicaoIndisponivel;
  /** Motivo de "Salvar" ao lado do botão (FR-032): o que falta, ou que não há alteração. */
  const motivoSalvar =
    !editavel || e.ocupado !== null
      ? null
      : e.naoSalvo
        ? (e.bloqueioSalvar?.mensagem ?? null)
        : e.rascunho
          ? null
          : (e.bloqueioSalvar?.mensagem ?? null);
  const html = e.html;
  const rascunho = e.rascunho;
  return (
    <section
      className={`estudio-dof assistente-dof${previaRecolhida ? ' previa-recolhida' : ''}`}
      aria-labelledby="calculo-dof-titulo"
    >
      <div className="area-dof">
        <div className="editor-dof">
          <div className="cabecalho-assistente">
            <div>
              <p className="identificador-documento">DOF · {NOME_DOF}</p>
              <h2 id="calculo-dof-titulo" ref={titulo} tabIndex={-1}>
                DOF — {e.fonteEdicao.nome}
              </h2>
            </div>
            <button
              type="button"
              className="secundario"
              disabled={e.ocupado !== null}
              onClick={() => {
                if (props.confirmarSaida()) {
                  props.onPendente(false);
                  props.onFechar();
                }
              }}
            >
              {props.somenteLeitura && rascunho?.encaminhamento
                ? 'Voltar aos encaminhados'
                : props.rascunhoInicial
                  ? 'Voltar aos rascunhos'
                  : 'Fechar'}
            </button>
          </div>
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
              A admissão considerada no resultado salvo foi {dataTabela(rascunho.resultado.admissaoConsiderada)},
              diferente da fonte atual.
              {e.somenteLeitura
                ? ' Solicite ao autor o recolhimento e a conferência dos dados.'
                : e.admissaoAtual
                  ? ' Confira os lançamentos e salve de novo.'
                  : ' A edição está indisponível até a correção na fonte.'}
            </p>
          )}
          {rascunho?.encaminhamento && !e.somenteLeitura && (
            <p className="aviso">Rascunho encaminhado: retire o encaminhamento na etapa Concluir para editar.</p>
          )}
          <div className="abas-dof etapas-dof" role="tablist" aria-label="Etapas da DOF">
            {ETAPAS_ASSISTENTE.map(([codigo, rotulo], posicao) => (
              <button
                key={codigo}
                type="button"
                role="tab"
                id={`${e.id}-aba-${codigo}`}
                aria-controls={`${e.id}-painel-${codigo}`}
                aria-selected={e.etapa === codigo}
                tabIndex={e.etapa === codigo ? 0 : -1}
                onClick={() => {
                  if (codigo !== e.etapa) e.irPara(codigo);
                }}
                onKeyDown={(evento) => {
                  let destino: number;
                  if (evento.key === 'ArrowRight') destino = (posicao + 1) % ETAPAS_ASSISTENTE.length;
                  else if (evento.key === 'ArrowLeft')
                    destino = (posicao + ETAPAS_ASSISTENTE.length - 1) % ETAPAS_ASSISTENTE.length;
                  else if (evento.key === 'Home') destino = 0;
                  else if (evento.key === 'End') destino = ETAPAS_ASSISTENTE.length - 1;
                  else return;
                  evento.preventDefault();
                  const alvo = ETAPAS_ASSISTENTE[destino][0];
                  if (alvo !== e.etapa) e.irPara(alvo, `${e.id}-aba-${alvo}`);
                }}
              >
                {posicao + 1}. {rotulo}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id={`${e.id}-painel-lancamentos`}
            aria-labelledby={`${e.id}-aba-lancamentos`}
            hidden={e.etapa !== 'lancamentos'}
          >
            <EtapaLancamentos
              e={e}
              pessoaId={props.pessoaId}
              vinculoId={props.vinculoId}
              titulo={titulos.lancamentos}
            />
          </div>
          <div
            role="tabpanel"
            id={`${e.id}-painel-texto`}
            aria-labelledby={`${e.id}-aba-texto`}
            hidden={e.etapa !== 'texto'}
          >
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
              pessoaId={props.pessoaId}
              vinculoId={props.vinculoId}
              blocos={e.blocos}
              salvos={new Set(rascunho?.blocos.map((bloco) => bloco.id) ?? [])}
              somenteLeitura={e.edicaoIndisponivel}
              onAlterar={e.alterarBlocos}
              onErro={e.onErro}
              onLimpar={e.onLimpar}
            />
          </div>
          <div
            role="tabpanel"
            id={`${e.id}-painel-concluir`}
            aria-labelledby={`${e.id}-aba-concluir`}
            hidden={e.etapa !== 'concluir'}
          >
            <EtapaConcluir
              e={e}
              titulo={titulos.concluir}
              ativa={e.etapa === 'concluir'}
              podeConferir={props.podeConferir ?? false}
              podeEmitir={props.podeEmitir ?? false}
              numeroVinculo={numeroVinculo}
              onEmitido={(situacao) => {
                props.onPendente(false);
                setEmitida(situacao);
              }}
              onFechar={(mensagem) => {
                props.onPendente(false);
                props.onFechar(mensagem);
              }}
            />
          </div>
          {e.mensagem && (
            <p className="aviso sucesso" role="status">
              {e.mensagem}
            </p>
          )}
        </div>
        <aside className="painel-previa" aria-label="Prévia do documento">
          <p className="identificador-documento">Prévia do documento · sem validade oficial</p>
          {!previaRecolhida && (
            <p>
              Reflete o que está na tela, inclusive o que ainda não foi salvo. Contém dados pessoais: proteja a tela.
            </p>
          )}
          {html ? (
            <PreviaDocumento
              titulo="Prévia provisória da DOF"
              html={html}
              rodape={rodape}
              recolhivel
              recolhida={previaRecolhida}
              onRecolher={setPreviaRecolhida}
            />
          ) : (
            <>
              {!previaRecolhida && (
                <p className="aviso" role="status">
                  {e.previaLocal.erro}
                </p>
              )}
              <button
                type="button"
                className="secundario"
                aria-expanded={!previaRecolhida}
                onClick={() => setPreviaRecolhida((valor) => !valor)}
              >
                {previaRecolhida ? 'Mostrar prévia' : 'Recolher prévia'}
              </button>
            </>
          )}
        </aside>
      </div>
      <footer className="barra-totais rodape-assistente" ref={rodape} aria-label="Totais e gravação da DOF">
        <dl>
          <div>
            <dt>Dias no período</dt>
            <dd>{numero(resultado?.totais.diasBrutos)}</dd>
          </div>
          <div>
            <dt>Deduções de contribuição</dt>
            <dd>{numero(resultado?.periodo.linhas.reduce((total, linha) => total + linha.deducaoContribuicao, 0))}</dd>
          </div>
          <div>
            <dt>Efetivo exercício</dt>
            <dd>{numero(resultado?.totais.efetivoExercicio)}</dd>
          </div>
          <div>
            <dt>Contribuição</dt>
            <dd>{numero(resultado?.totais.totalContribuicao)}</dd>
          </div>
        </dl>
        <div className="acoes">
          {editavel && (
            <span id={`${e.id}-indicador`} className={`indicador-salvo${e.naoSalvo ? ' nao-salvo' : ''}`} role="status">
              {e.naoSalvo ? 'Alterações não salvas' : rascunho ? 'Tudo salvo' : ''}
            </span>
          )}
          {editavel && e.exigeMotivo && (
            <label className="motivo-rodape">
              Motivo da alteração
              <input
                id={`${e.id}-motivo`}
                value={e.motivo}
                maxLength={2000}
                onChange={(evento) => e.setMotivo(evento.target.value)}
              />
            </label>
          )}
          {editavel && (
            <button
              type="button"
              className="secundario"
              disabled={e.ocupado !== null || !e.naoSalvo}
              aria-keyshortcuts="Control+S"
              aria-describedby={
                motivoSalvar ? `${e.id}-motivo-salvar` : rascunho && !e.naoSalvo ? `${e.id}-indicador` : undefined
              }
              onClick={() => void e.gravar('salvar')}
            >
              {e.ocupado === 'salvar' ? 'Salvando...' : rascunho ? 'Salvar alterações' : 'Salvar rascunho'}
            </button>
          )}
          {editavel && <MotivoBloqueio id={`${e.id}-motivo-salvar`} motivo={motivoSalvar} />}
          {anterior && (
            <button type="button" className="secundario" onClick={() => e.irPara(anterior[0])}>
              Anterior: {tituloEtapa(anterior[0])}
            </button>
          )}
          {proxima && (
            <button type="button" onClick={() => avancar(proxima[0])}>
              Próximo: {tituloEtapa(proxima[0])}
            </button>
          )}
        </div>
      </footer>
    </section>
  );
}
