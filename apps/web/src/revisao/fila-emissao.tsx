import type { SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect, useId, useRef, useState } from 'react';
import { avisoDoTipo } from '../compartilhado/aviso-aprovacao-modelo';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import {
  EMISSAO_INDISPONIVEL_MODELO,
  recusaPorModeloSemAprovacao,
  SELOS_INELEGIBILIDADE,
} from '../compartilhado/glossario';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { PreviaDocumento } from '../compartilhado/previa-documento';
import { baixarPdfEmissao, rotuloPdf } from '../documentos/emissao';
import { api, ErroApi } from '../infraestrutura/api';
import {
  carregarPrevia,
  conflitoTransitorio,
  devolverDocumento,
  ehConflito,
  emitirDocumento,
  novaChave,
  rotuloTipo,
  textoConferenciaItem,
  type GrupoDocumento,
  type ItemDocumento,
  type PreviaRevisao,
} from './comum';

type Resultado = 'pendente' | 'emitida' | 'pulada' | 'devolvida' | 'nao_emitida';
type Entrada = {
  id: string;
  /** `null`: o documento selecionado não está mais em Conferidas (emitido, devolvido ou fora do acesso desta sessão). */
  item: ItemDocumento | null;
  resultado: Resultado;
  /** Uma `Idempotency-Key` por documento, gerada ao abrir a fila e repetida na nova tentativa do mesmo pedido. */
  chave: string;
  situacao: SituacaoEmissao | null;
  erro: string;
  /**
   * A conexão caiu durante a autorização: o servidor pode ter gravado a emissão. Até uma nova tentativa com a mesma chave
   * (que devolve a emissão existente) responder, "Pular" fica bloqueado, para o resumo nunca dizer "Pulada" de uma emitida.
   */
  incerta: boolean;
  /** Motivo de uma devolução que falhou: volta preenchido no diálogo (como na revisão). */
  motivo: string;
};

/** Páginas de Conferidas lidas para achar a seleção (50 por página; sem endpoint novo). */
const PAGINAS_MAXIMAS = 20;

/** Situação do PDF de uma emissão no resumo, acompanhada até ficar disponível ou falhar de vez. */
function SituacaoPdf({
  inicial,
  onErro,
  onLimpar,
}: {
  inicial: SituacaoEmissao;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
}) {
  const [situacao, setSituacao] = useState(inicial);
  const [baixando, setBaixando] = useState(false);
  const aguardando = !situacao.pdf.disponivel && !(situacao.pdf.status === 'falhou' && situacao.pdf.tentativas >= 5);
  useEffect(() => {
    if (!aguardando) return undefined;
    let corrente = true;
    const temporizador = setTimeout(() => {
      api
        .situacaoEmissao(situacao.emissaoId)
        .then((atual) => {
          if (corrente && atual.emissaoId === situacao.emissaoId) setSituacao(atual);
        })
        .catch((erro: unknown) => {
          if (corrente) onErro(erro);
        });
    }, 2000);
    return () => {
      corrente = false;
      clearTimeout(temporizador);
    };
  }, [aguardando, situacao, onErro]);
  return (
    <>
      {rotuloPdf(situacao)}
      {situacao.pdf.disponivel && (
        <button
          type="button"
          className="secundario botao-linha"
          disabled={baixando}
          aria-label={`Baixar PDF da emissão ${situacao.numero}`}
          onClick={() => {
            onLimpar();
            setBaixando(true);
            baixarPdfEmissao(situacao.emissaoId)
              .catch(onErro)
              .finally(() => setBaixando(false));
          }}
        >
          {baixando ? 'Baixando...' : 'Baixar PDF'}
        </button>
      )}
    </>
  );
}

type Props = {
  grupo: GrupoDocumento;
  /** Seleção vinda do history.state: só UUIDs (contracts/rotas-web.md §4). */
  ids: readonly string[];
  csrf: string;
  onVoltar: () => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
};

/**
 * Fila de emissão (fatia 11; US3 cenas 3 e 4; FR-016, FR-017; contracts/listas-documentos.md §3): uma prévia por vez,
 * "Revisei e autorizo: emitir" (a autorização daquele documento, com a sua chave), "Pular" e "Devolver"; no fim, o
 * resumo com os números e a situação dos PDFs. Interrompida (F5, aba fechada), o que foi emitido continua emitido: os
 * emitidos saem de Conferidas e a fila os mostra fora dela, sem emitir de novo.
 */
export function FilaEmissao({ grupo, ids, csrf, onVoltar, onErro, onLimpar, onPendente }: Props) {
  const confirmar = useConfirmacao();
  const id = useId();
  const [entradas, setEntradas] = useState<Entrada[] | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [previa, setPrevia] = useState<PreviaRevisao | null>(null);
  const [falhaPrevia, setFalhaPrevia] = useState<string | null>(null);
  const [versaoPrevia, setVersaoPrevia] = useState(0);
  const [ocupado, setOcupado] = useState<'emitir' | 'devolver' | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const tituloItem = useRef<HTMLHeadingElement>(null);
  const tituloResumo = useRef<HTMLHeadingElement>(null);
  const ativo = useRef(true);
  const avisarErro = useRef(onErro);
  avisarErro.current = onErro;
  useEffect(() => {
    ativo.current = true;
    return () => {
      ativo.current = false;
    };
  }, []);
  useEffect(() => {
    titulo.current?.focus();
  }, []);
  const chaveIds = ids.join(',');

  // A seleção é achada nas páginas de Conferidas: os que saíram dela (emitidos numa fila interrompida, devolvidos ou
  // alterados) ficam fora da fila, visíveis, e nunca são emitidos de novo por aqui.
  useEffect(() => {
    if (!ids.length) {
      setEntradas([]);
      return undefined;
    }
    let corrente = true;
    setEntradas(null);
    setFalha(null);
    (async () => {
      const achados = new Map<string, ItemDocumento>();
      for (let pagina = 1; pagina <= PAGINAS_MAXIMAS && achados.size < ids.length; pagina += 1) {
        const lista = await api.listarDocumentos({
          grupo,
          aba: 'conferidas',
          pagina,
          ordem: 'atualizadoEm',
          direcao: 'desc',
          limite: 50,
        });
        for (const item of lista.itens) if (ids.includes(item.id)) achados.set(item.id, item);
        if (pagina >= lista.totalPaginas) break;
      }
      if (!corrente) return;
      setEntradas(
        ids.map((documento) => {
          const item = achados.get(documento) ?? null;
          return {
            id: documento,
            item: item && item.acoes.emitir ? item : null,
            resultado: 'pendente',
            chave: novaChave(),
            situacao: null,
            erro: '',
            incerta: false,
            motivo: '',
          };
        }),
      );
    })().catch((erro: unknown) => {
      if (corrente) setFalha(falhaDaLista(erro, avisarErro.current));
    });
    return () => {
      corrente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a seleção é a do endereço (ids), comparada pelo conteúdo
  }, [grupo, chaveIds, versao]);

  const naFila = entradas?.filter((entrada) => entrada.item !== null) ?? [];
  const fora = entradas?.filter((entrada) => entrada.item === null) ?? [];
  const atual = naFila.find((entrada) => entrada.resultado === 'pendente') ?? null;
  const posicao = atual ? naFila.indexOf(atual) + 1 : 0;
  const item = atual?.item ?? null;

  // Uma prévia por vez, a do documento atual; a resposta atrasada de outro documento é descartada.
  useEffect(() => {
    if (!item) {
      setPrevia(null);
      return undefined;
    }
    let corrente = true;
    setPrevia(null);
    setFalhaPrevia(null);
    carregarPrevia(item, false)
      .then((resultado) => {
        if (corrente) setPrevia(resultado);
      })
      .catch((erro: unknown) => {
        if (corrente) setFalhaPrevia(falhaDaLista(erro, avisarErro.current));
      });
    return () => {
      corrente = false;
    };
  }, [item, versaoPrevia]);
  // Documento novo na fila: o foco vai ao título dele (a autorização seguinte nunca sai de um Enter repetido).
  const idAtual = atual?.id;
  useEffect(() => {
    if (idAtual && posicao > 1) tituloItem.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só a troca de documento move o foco
  }, [idAtual]);
  const concluida = entradas !== null && naFila.length > 0 && !atual;
  useEffect(() => {
    if (concluida) tituloResumo.current?.focus();
  }, [concluida]);

  function atualizar(documento: string, mudanca: Partial<Entrada>) {
    setEntradas(
      (atuais) => atuais?.map((entrada) => (entrada.id === documento ? { ...entrada, ...mudanca } : entrada)) ?? atuais,
    );
  }

  const prontaPrevia =
    previa !== null && item !== null && previa.documentoId === item.id && previa.revisao === item.revisao;
  const inelegivel =
    item && item.emissao && !item.emissao.elegivel && item.emissao.motivo
      ? SELOS_INELEGIBILIDADE[item.emissao.motivo]
      : prontaPrevia && previa.fonteAlterada
        ? SELOS_INELEGIBILIDADE.dados_mudaram
        : null;
  const motivoPular =
    ocupado || !atual?.incerta
      ? null
      : 'A emissão anterior não foi confirmada: tente de novo antes de pular (a mesma solicitação não gera número duplicado).';
  const motivoAutorizar = ocupado
    ? null
    : !prontaPrevia
      ? 'Aguarde a prévia carregar para revisar.'
      : inelegivel
        ? `${inelegivel}.`
        : null;

  async function autorizar() {
    if (!atual || !item || !previa || motivoAutorizar) return;
    onLimpar();
    setOcupado('emitir');
    onPendente(true);
    atualizar(atual.id, { erro: '' });
    try {
      const situacao = await emitirDocumento(csrf, item, previa, atual.chave);
      if (ativo.current) atualizar(atual.id, { resultado: 'emitida', situacao, incerta: false });
      window.dispatchEvent(new Event('sisdoc:alteracao'));
    } catch (erro) {
      if (!ativo.current) return;
      if (recusaPorModeloSemAprovacao(erro)) {
        atualizar(atual.id, { resultado: 'nao_emitida', erro: `${EMISSAO_INDISPONIVEL_MODELO}.`, incerta: false });
      } else if (conflitoTransitorio(erro)) {
        // A fonte está sendo atualizada: o documento continua na fila, com a mesma chave, para a nova tentativa.
        atualizar(atual.id, {
          erro: erro instanceof Error ? erro.message : 'A fonte está sendo atualizada. Tente de novo.',
        });
      } else if (ehConflito(erro)) {
        // O documento mudou (outra emissão, devolução ou nova revisão): não foi emitido; a fila segue.
        atualizar(atual.id, {
          resultado: 'nao_emitida',
          erro: `${erro instanceof Error ? erro.message : 'O documento mudou.'} Não foi emitido.`,
          incerta: false,
        });
      } else if (erro instanceof ErroApi && erro.status === 0) {
        atualizar(atual.id, {
          incerta: true,
          erro: 'Não foi possível confirmar a emissão. Tente de novo: a mesma solicitação não gera número duplicado.',
        });
      } else {
        atualizar(atual.id, {
          erro: erro instanceof Error ? erro.message : 'Falha inesperada; o documento não foi confirmado como emitido.',
        });
      }
    } finally {
      if (ativo.current) {
        setOcupado(null);
        onPendente(false);
      }
    }
  }

  async function devolver() {
    if (!atual || !item) return;
    const rotulo = rotuloTipo(item.tipo);
    const motivo = await confirmar({
      titulo: 'Devolver ao autor',
      rotuloAcao: 'Devolver ao autor',
      descricao: `A ${rotulo} volta ao autor como rascunho, com o motivo. A conferência anterior fica preservada no registro.`,
      resumo: [
        ['Documento', rotulo],
        ['Servidor', item.nome],
        ['Autor', item.autorNome],
      ],
      motivo: { rotulo: 'Motivo da devolução', inicial: atual.motivo },
    });
    if (!motivo || !ativo.current) return;
    atualizar(atual.id, { motivo });
    onLimpar();
    setOcupado('devolver');
    onPendente(true);
    try {
      await devolverDocumento(csrf, item, motivo);
      if (ativo.current) atualizar(atual.id, { resultado: 'devolvida', erro: '', motivo: '' });
      window.dispatchEvent(new Event('sisdoc:alteracao'));
    } catch (erro) {
      if (!ativo.current) return;
      if (ehConflito(erro))
        atualizar(atual.id, {
          resultado: 'nao_emitida',
          erro: `${erro instanceof Error ? erro.message : ''} Não foi devolvido.`.trim(),
        });
      else atualizar(atual.id, { erro: erro instanceof Error ? erro.message : 'Falha inesperada na devolução.' });
    } finally {
      if (ativo.current) {
        setOcupado(null);
        onPendente(false);
      }
    }
  }

  const contar = (resultado: Resultado) => naFila.filter((entrada) => entrada.resultado === resultado).length;
  const modeloSemAprovacao = naFila.some((entrada) => entrada.item?.emissao?.motivo === 'modelo_sem_aprovacao');
  return (
    <section className="fila-emissao" aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`} ref={titulo} tabIndex={-1}>
        Emissão em fila
      </h2>
      <p>
        Uma prévia por vez. "Revisei e autorizo: emitir" registra a autorização daquele documento; cada emissão tem
        número, registro e PDF próprios, e uma falha não desfaz as anteriores.
      </p>
      {modeloSemAprovacao && (
        <p className="aviso-situacao bloqueio-modelo">
          <strong>{EMISSAO_INDISPONIVEL_MODELO}</strong>. Há documento desta fila cujo modelo ainda não tem aprovação
          formal registrada.
        </p>
      )}
      {falha !== null ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível abrir a fila."
          detalhe={falha}
          onTentarDeNovo={() => {
            onLimpar();
            setVersao((atual) => atual + 1);
          }}
        />
      ) : entradas === null ? (
        <EstadoConteudo tipo="carregando" texto="Carregando a fila..." />
      ) : !entradas.length ? (
        <EstadoConteudo
          tipo="vazio"
          texto="Nenhum documento selecionado para a fila."
          proximo='Selecione documentos em Conferidas e use "Revisar e emitir selecionadas".'
          acao={
            <button type="button" className="secundario" onClick={onVoltar}>
              Ir para Conferidas
            </button>
          }
        />
      ) : (
        <>
          {fora.length > 0 && (
            <section className="fora-da-fila" aria-labelledby={`${id}-fora`}>
              <h3 id={`${id}-fora`}>Fora da fila ({fora.length})</h3>
              <p>
                Não está mais em Conferidas:{' '}
                {fora.length === 1
                  ? 'um documento selecionado pode ter sido emitido, devolvido ou alterado'
                  : `${fora.length} documentos selecionados podem ter sido emitidos, devolvidos ou alterados`}
                . Nada foi emitido de novo; consulte Documentos emitidos.
              </p>
            </section>
          )}
          {atual && item ? (
            <div className="revisao-corpo">
              <div className="painel-previa previa-documento">
                {avisoDoTipo(item.tipo) && <p>{avisoDoTipo(item.tipo)}</p>}
                {falhaPrevia !== null ? (
                  <EstadoConteudo
                    tipo="erro"
                    titulo="Não foi possível carregar a prévia deste documento."
                    detalhe={falhaPrevia}
                    onTentarDeNovo={() => {
                      onLimpar();
                      setVersaoPrevia((atualVersao) => atualVersao + 1);
                    }}
                  />
                ) : prontaPrevia ? (
                  <PreviaDocumento titulo={`Prévia da ${rotuloTipo(item.tipo)}`} html={previa.html} />
                ) : (
                  <EstadoConteudo tipo="carregando" texto="Carregando a prévia..." />
                )}
              </div>
              <div className="painel-decisao">
                <p className="identificador-documento" aria-live="polite">
                  Documento {posicao} de {naFila.length}
                </p>
                <h3 ref={tituloItem} tabIndex={-1}>
                  {rotuloTipo(item.tipo)} — {item.nome}
                </h3>
                <dl className="dados-servidor dados-revisao">
                  <div>
                    <dt>Matrícula e vínculo</dt>
                    <dd>
                      <span className="nowrap">{item.matricula}</span> · vínculo {item.numeroVinculo}
                    </dd>
                  </div>
                  <div>
                    <dt>Autor</dt>
                    <dd>{item.autorNome}</dd>
                  </div>
                  {textoConferenciaItem(item) && (
                    <div>
                      <dt>Conferência</dt>
                      <dd>{textoConferenciaItem(item)}</dd>
                    </div>
                  )}
                </dl>
                {prontaPrevia && previa.avisos.length > 0 && (
                  <ul className="alertas-revisao">
                    {previa.avisos.map((texto) => (
                      <li key={texto}>{texto}</li>
                    ))}
                  </ul>
                )}
                {atual.erro && (
                  <p className="aviso erro" role="alert">
                    {atual.erro}
                  </p>
                )}
                <div className="acoes acoes-decisao">
                  <button
                    type="button"
                    disabled={motivoAutorizar !== null || ocupado !== null}
                    aria-describedby={motivoAutorizar ? `${id}-motivo` : undefined}
                    onClick={() => void autorizar()}
                  >
                    {ocupado === 'emitir' ? 'Emitindo...' : 'Revisei e autorizo: emitir'}
                  </button>
                  <button
                    type="button"
                    className="secundario"
                    disabled={ocupado !== null || atual.incerta}
                    aria-describedby={motivoPular ? `${id}-motivo-pular` : undefined}
                    onClick={() => {
                      if (atual.incerta) return;
                      onLimpar();
                      atualizar(atual.id, { resultado: 'pulada', erro: '' });
                    }}
                  >
                    Pular
                  </button>
                  {item.acoes.devolver && (
                    <button
                      type="button"
                      className="secundario"
                      disabled={ocupado !== null}
                      onClick={() => void devolver()}
                    >
                      {ocupado === 'devolver' ? 'Devolvendo...' : 'Devolver'}
                    </button>
                  )}
                </div>
                <MotivoBloqueio id={`${id}-motivo`} motivo={motivoAutorizar} />
                <MotivoBloqueio id={`${id}-motivo-pular`} motivo={motivoPular} />
                <div className="acoes">
                  <button type="button" className="secundario" disabled={ocupado !== null} onClick={onVoltar}>
                    Interromper e voltar a Conferidas
                  </button>
                </div>
              </div>
            </div>
          ) : (
            naFila.length > 0 && (
              <section className="resumo-fila" aria-labelledby={`${id}-resumo`}>
                <h3 id={`${id}-resumo`} ref={tituloResumo} tabIndex={-1}>
                  Resumo da fila
                </h3>
                <p role="status">{`Emitidas: ${contar('emitida')} · Puladas: ${contar('pulada')} · Devolvidas: ${contar('devolvida')} · Não emitidas: ${contar('nao_emitida')}`}</p>
                <div className="tabela">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Documento</th>
                        <th scope="col">Resultado</th>
                        <th scope="col">Situação do PDF</th>
                      </tr>
                    </thead>
                    <tbody>
                      {naFila.map((entrada) => (
                        <tr key={entrada.id}>
                          <td>
                            {rotuloTipo(entrada.item!.tipo)} — {entrada.item!.nome} ·{' '}
                            <span className="nowrap">{entrada.item!.matricula}</span>
                          </td>
                          <td>
                            {entrada.resultado === 'emitida' && entrada.situacao
                              ? `Emitida: ${entrada.situacao.numero}`
                              : entrada.resultado === 'pulada'
                                ? 'Pulada'
                                : entrada.resultado === 'devolvida'
                                  ? 'Devolvida ao autor'
                                  : `Não emitida: ${entrada.erro}`}
                          </td>
                          <td>
                            {entrada.situacao ? (
                              <SituacaoPdf inicial={entrada.situacao} onErro={onErro} onLimpar={onLimpar} />
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="acoes">
                  <button type="button" onClick={onVoltar}>
                    Voltar a Conferidas
                  </button>
                </div>
              </section>
            )
          )}
          {!naFila.length && (
            <EstadoConteudo
              tipo="vazio"
              texto="Nenhum documento selecionado continua em Conferidas."
              acao={
                <button type="button" className="secundario" onClick={onVoltar}>
                  Voltar a Conferidas
                </button>
              }
            />
          )}
        </>
      )}
    </section>
  );
}
