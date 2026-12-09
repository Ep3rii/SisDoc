import { perfilPermiteAcao, type Papel, type SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect, useId, useRef, useState } from 'react';
import { useConfirmacao, type ItemResumo } from '../compartilhado/dialogo-confirmacao';
import {
  DESCRICAO_EMITIR_AGORA,
  EMISSAO_INDISPONIVEL_MODELO,
  NOME_DOF,
  recusaPorModeloSemAprovacao,
  SELOS_INELEGIBILIDADE,
} from '../compartilhado/glossario';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { PainelEmissao } from '../documentos/emissao';
import { ErroApi } from '../infraestrutura/api';
import {
  dataCivil,
  devolverDocumento,
  ehConflito,
  emitirDocumento,
  novaChave,
  rotuloTipo,
  textoConferenciaItem,
  type ItemDocumento,
  type PreviaRevisao,
} from './comum';
import { api } from '../infraestrutura/api';

type Props = {
  item: ItemDocumento;
  papel: Papel;
  csrf: string;
  /** Prévia carregada da mesma revisão do item; `null` enquanto carrega (nenhuma ação roda sem ela). */
  previa: PreviaRevisao | null;
  /** O documento saiu das listas desta sessão depois de um conflito: nenhuma ação é oferecida. */
  indisponivel: boolean;
  /** Próximo documento da mesma aba que esta sessão pode emitir ("Emitir e abrir a próxima", FR-019). */
  proxima: ItemDocumento | null;
  onConferido: () => void;
  /** Emitido; com `abrirProxima`, devolve `true` se a próxima foi aberta (senão o resultado fica nesta revisão). */
  onEmitido: (situacao: SituacaoEmissao, abrirProxima: boolean) => boolean;
  onDevolvido: (mensagem: string) => void;
  /** 409 de revisão ou de situação: a revisão recarrega o documento e esconde a ação que deixou de valer. */
  onConflito: () => void;
  onAbrirProxima: () => void;
  onAbrirNoAssistente: () => void;
  onVoltar: () => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
};

/**
 * Painel de decisão da revisão (fatia 11; FR-015, FR-018, FR-019, FR-031): dados do documento, alertas antes das ações
 * e só as ações que as flags da API dão a esta sessão (matriz + regra de linha). "Emitir" e "Devolver ao autor" passam
 * pelo diálogo único com o resumo do documento, nunca pela confirmação do navegador.
 */
export function PainelDecisao({
  item,
  papel,
  csrf,
  previa,
  indisponivel,
  proxima,
  onConferido,
  onEmitido,
  onDevolvido,
  onConflito,
  onAbrirProxima,
  onAbrirNoAssistente,
  onVoltar,
  onErro,
  onLimpar,
  onPendente,
}: Props) {
  const confirmar = useConfirmacao();
  const id = useId();
  const [revisado, setRevisado] = useState(false);
  const [ocupado, setOcupado] = useState<'conferir' | 'emitir' | 'devolver' | null>(null);
  const [modeloSemAprovacao, setModeloSemAprovacao] = useState(item.emissao?.motivo === 'modelo_sem_aprovacao');
  /** A recusa da emissão mostrou o estado agora: ele é anunciado; ao abrir a revisão, é estático. */
  const [modeloRecusado, setModeloRecusado] = useState(false);
  /** Motivo de uma devolução que falhou: volta preenchido no diálogo. */
  const motivoDevolucao = useRef('');
  const [emissao, setEmissao] = useState<SituacaoEmissao | null>(null);
  /** Uma chave por documento e revisão: a nova tentativa do mesmo pedido repete a chave (idempotência). */
  const chave = useRef<string | null>(null);
  const ativo = useRef(true);
  const tituloEmitida = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ativo.current = true;
    return () => {
      ativo.current = false;
    };
  }, []);
  useEffect(() => {
    if (emissao) tituloEmitida.current?.focus();
  }, [emissao]);
  // Prévia nova (outra prova da fonte ou outro relatório de pendências, como depois de um 409 na mesma revisão): o
  // operador revisa de novo antes de conferir ou emitir; a marcação feita na prévia anterior não vale para esta.
  useEffect(() => {
    setRevisado(false);
  }, [previa]);

  const rotulo = rotuloTipo(item.tipo);
  const conferida = item.situacao === 'conferidas';
  const prontaPrevia = previa !== null && previa.documentoId === item.id && previa.revisao === item.revisao;
  const fonteAlterada = item.emissao?.motivo === 'dados_mudaram' || (prontaPrevia && previa.fonteAlterada);
  const pendencias = prontaPrevia ? previa.pendencias : [];
  const podeConferir = !indisponivel && !conferida && item.acoes.conferir;
  const podeEmitir = !indisponivel && item.acoes.emitir;
  const podeDevolver = !indisponivel && item.acoes.devolver;
  const podeAbrirRascunho = !indisponivel && (item.acoes.editar || item.acoes.retirarEncaminhamento);
  const decide = podeConferir || podeEmitir;
  const perfilSemDecisao = !(['conferir', 'emitir', 'receber_encaminhamento'] as const).some((acao) =>
    perfilPermiteAcao(papel, acao),
  );
  const conferencia = textoConferenciaItem(item);
  const semProvaVerificacao = item.tipo === 'DOF' && !conferida && prontaPrevia && previa.provaRelatorio === null;

  /** Por que conferir ou emitir não pode rodar agora (FR-032), na ordem em que o operador resolve. */
  const motivoConferir = ocupado
    ? null
    : !prontaPrevia
      ? 'Aguarde a prévia carregar.'
      : pendencias.length
        ? 'Resolva as pendências acima para conferir.'
        : semProvaVerificacao
          ? 'A verificação de pendências não foi concluída; recarregue a revisão.'
          : !revisado
            ? 'Marque "Revisei a prévia" para conferir.'
            : null;
  const motivoEmitir = ocupado
    ? null
    : modeloSemAprovacao
      ? `${EMISSAO_INDISPONIVEL_MODELO}.`
      : !prontaPrevia
        ? 'Aguarde a prévia carregar.'
        : fonteAlterada
          ? `${SELOS_INELEGIBILIDADE.dados_mudaram}.`
          : !conferida && pendencias.length
            ? 'Resolva as pendências acima para emitir.'
            : semProvaVerificacao
              ? 'A verificação de pendências não foi concluída; recarregue a revisão.'
              : !revisado
                ? 'Marque "Revisei a prévia" para emitir.'
                : null;

  // O mesmo motivo nos dois botões (falta marcar "Revisei a prévia") aparece uma vez só, ligado aos dois.
  const motivoComum =
    podeConferir &&
    podeEmitir &&
    motivoConferir?.startsWith('Marque "Revisei a prévia"') &&
    motivoEmitir?.startsWith('Marque "Revisei a prévia"')
      ? 'Marque "Revisei a prévia" para conferir ou emitir.'
      : null;
  const idMotivoConferir = motivoComum ? `${id}-motivo-comum` : `${id}-motivo-conferir`;
  const idMotivoEmitir = motivoComum ? `${id}-motivo-comum` : `${id}-motivo-emitir`;

  /** Erro de uma ação: o modelo sem aprovação vira estado visível; o 409 recarrega o documento; a queda de rede é dita. */
  function tratar(erro: unknown, falhaConexao: string) {
    if (recusaPorModeloSemAprovacao(erro)) {
      setModeloSemAprovacao(true);
      setModeloRecusado(true);
      return;
    }
    onErro(erro instanceof ErroApi && erro.status === 0 ? new ErroApi(0, falhaConexao) : erro);
    if (ehConflito(erro)) onConflito();
  }

  async function conferir() {
    if (motivoConferir || !previa) return;
    onLimpar();
    setOcupado('conferir');
    onPendente(true);
    try {
      const resposta =
        item.tipo === 'DOF'
          ? await api.conferirDof(csrf, item.id, {
              revisao: item.revisao,
              provaFonte: previa.provaFonte,
              provaRelatorio: previa.provaRelatorio ?? '',
              confirmar: true,
            })
          : await api.conferirDtc(csrf, item.id, {
              revisao: item.revisao,
              provaFonte: previa.provaFonte,
              confirmar: true,
            });
      if (resposta.documentoId !== item.id || resposta.revisao !== item.revisao + 1) {
        throw new ErroApi(0, 'Não foi possível confirmar a conferência. Consulte as listas antes de tentar novamente.');
      }
      if (ativo.current) onConferido();
    } catch (erro) {
      if (ativo.current)
        tratar(erro, 'Não foi possível confirmar a conferência. Consulte as listas antes de tentar novamente.');
    } finally {
      if (ativo.current) {
        setOcupado(null);
        onPendente(false);
      }
    }
  }

  function resumo(): ItemResumo[] {
    return [
      ['Documento', item.tipo === 'DOF' ? `DOF — ${NOME_DOF}` : rotulo],
      ['Servidor', item.nome],
      [
        'Matrícula e vínculo',
        <>
          <span className="nowrap">{item.matricula}</span>
          {` · vínculo ${item.numeroVinculo}`}
        </>,
      ],
      [
        'Conferência',
        conferencia ?? 'Sem conferência anterior: a sua conferência fica registrada no mesmo ato da emissão.',
      ],
    ];
  }

  async function emitir(abrirProxima: boolean) {
    if (motivoEmitir || !previa) return;
    // Emissão irreversível: diálogo único com o resumo do documento (FR-031); cada emissão é uma autorização explícita.
    if (
      !(await confirmar({
        titulo: `Emitir ${rotulo}`,
        rotuloAcao: abrirProxima ? 'Emitir e abrir a próxima' : `Emitir ${rotulo}`,
        descricao: conferida
          ? `A emissão reserva o número oficial, grava o registro imutável e gera o PDF. Depois de emitida, a ${rotulo} não pode ser editada; apenas cancelada.`
          : DESCRICAO_EMITIR_AGORA,
        resumo: resumo(),
      })) ||
      !ativo.current
    )
      return;
    onLimpar();
    setOcupado('emitir');
    onPendente(true);
    try {
      chave.current ??= novaChave();
      const situacao = await emitirDocumento(csrf, item, previa, chave.current);
      if (!ativo.current) return;
      // Concluída a emissão, nada fica pendente: abrir a próxima não pede confirmação de saída.
      onPendente(false);
      if (!onEmitido(situacao, abrirProxima)) setEmissao(situacao);
    } catch (erro) {
      if (ativo.current)
        tratar(
          erro,
          'Não foi possível confirmar a emissão. Tente de novo: a mesma solicitação não gera número duplicado.',
        );
    } finally {
      if (ativo.current) {
        setOcupado(null);
        onPendente(false);
      }
    }
  }

  async function devolver() {
    const motivo = await confirmar({
      titulo: 'Devolver ao autor',
      rotuloAcao: 'Devolver ao autor',
      descricao: conferida
        ? `A ${rotulo} volta ao autor como rascunho, com o motivo. A conferência anterior fica preservada no registro.`
        : `A ${rotulo} volta ao autor para ajustes, com o motivo. Ela continua não conferida.`,
      resumo: [
        ['Documento', rotulo],
        ['Servidor', item.nome],
        ['Autor', item.autorNome],
      ],
      motivo: { rotulo: 'Motivo da devolução', inicial: motivoDevolucao.current },
    });
    if (!motivo || !ativo.current) return;
    motivoDevolucao.current = motivo;
    onLimpar();
    setOcupado('devolver');
    onPendente(true);
    try {
      await devolverDocumento(csrf, item, motivo);
      motivoDevolucao.current = '';
      if (ativo.current) {
        onPendente(false);
        onDevolvido(
          conferida
            ? `${rotulo} devolvida ao autor como rascunho. A conferência anterior foi preservada no registro.`
            : `${rotulo} devolvida ao autor para ajustes. Ela continua não conferida.`,
        );
      }
    } catch (erro) {
      if (ativo.current)
        tratar(erro, 'Não foi possível confirmar a devolução. Consulte as listas antes de tentar novamente.');
    } finally {
      if (ativo.current) {
        setOcupado(null);
        onPendente(false);
      }
    }
  }

  const alertas = [
    ...(fonteAlterada
      ? [
          `${SELOS_INELEGIBILIDADE.dados_mudaram}. A pessoa ou o vínculo mudou depois da conferência; devolva ao autor antes de emitir.`,
        ]
      : []),
    ...(prontaPrevia ? previa.avisos : []),
  ];
  const conferirPrimario = podeConferir;
  return (
    <aside className="painel-decisao" aria-label="Decisão">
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
        {item.encaminhamento && (
          <div>
            <dt>Encaminhamento</dt>
            <dd>{`Encaminhada a ${item.encaminhamento.destinatarioNome} em ${dataCivil(item.encaminhamento.encaminhadoEm)}`}</dd>
          </div>
        )}
        {conferencia && (
          <div>
            <dt>Conferência</dt>
            <dd>{conferencia}</dd>
          </div>
        )}
      </dl>
      {/* Antes da revisão (FR-018): o aviso do modelo vem antes da confirmação e dos botões; estático ao abrir. */}
      {podeEmitir && modeloSemAprovacao && (
        <p className="aviso-situacao bloqueio-modelo" role={modeloRecusado ? 'status' : undefined}>
          <strong>{EMISSAO_INDISPONIVEL_MODELO}</strong>. O modelo de {rotulo} ainda não tem aprovação formal
          registrada; a emissão fica bloqueada até o responsável registrar a aprovação.
        </p>
      )}
      <section aria-labelledby={`${id}-alertas`}>
        <h3 id={`${id}-alertas`}>Alertas</h3>
        {!prontaPrevia ? (
          <p>Os alertas aparecem com a prévia.</p>
        ) : alertas.length || pendencias.length ? (
          <ul className="alertas-revisao">
            {pendencias.map((texto) => (
              <li key={`p-${texto}`} className="pendencia-revisao">
                Pendência: {texto}
              </li>
            ))}
            {alertas.map((texto) => (
              <li key={`a-${texto}`}>{texto}</li>
            ))}
          </ul>
        ) : (
          <p>Nenhum alerta nesta revisão.</p>
        )}
      </section>
      {emissao ? (
        <section className="resultado-revisao" aria-labelledby={`${id}-emitida`}>
          <h3 id={`${id}-emitida`} ref={tituloEmitida} tabIndex={-1}>
            {rotulo} emitida
          </h3>
          <PainelEmissao situacao={emissao} onErro={onErro} onLimpar={onLimpar} />
          <div className="acoes">
            {proxima && (
              <button type="button" onClick={onAbrirProxima}>
                Abrir a próxima
              </button>
            )}
            <button type="button" className="secundario" onClick={onVoltar}>
              Voltar à lista
            </button>
          </div>
        </section>
      ) : indisponivel ? (
        <p className="aviso" role="status">
          Este documento mudou de situação e não está mais disponível para esta ação. Consulte as listas ou Documentos
          emitidos.
        </p>
      ) : (
        <>
          {decide && (
            <label className="marcador">
              <input
                type="checkbox"
                checked={revisado}
                disabled={ocupado !== null || !prontaPrevia}
                onChange={(evento) => setRevisado(evento.target.checked)}
              />
              Revisei a prévia
            </label>
          )}
          {decide && (
            <div className="acoes acoes-decisao">
              {podeConferir && (
                <button
                  type="button"
                  disabled={motivoConferir !== null || ocupado !== null}
                  aria-describedby={motivoConferir ? idMotivoConferir : undefined}
                  onClick={() => void conferir()}
                >
                  {ocupado === 'conferir' ? 'Conferindo...' : 'Conferir'}
                </button>
              )}
              {podeEmitir && (
                <button
                  type="button"
                  className={conferirPrimario ? 'secundario' : undefined}
                  disabled={motivoEmitir !== null || ocupado !== null}
                  aria-describedby={motivoEmitir ? idMotivoEmitir : undefined}
                  onClick={() => void emitir(false)}
                >
                  {ocupado === 'emitir' ? 'Emitindo...' : `Emitir ${rotulo}`}
                </button>
              )}
              {podeEmitir && proxima && (
                <button
                  type="button"
                  className="secundario"
                  disabled={motivoEmitir !== null || ocupado !== null}
                  aria-describedby={motivoEmitir ? idMotivoEmitir : undefined}
                  onClick={() => void emitir(true)}
                >
                  Emitir e abrir a próxima
                </button>
              )}
            </div>
          )}
          {motivoComum ? (
            <MotivoBloqueio id={`${id}-motivo-comum`} motivo={motivoComum} />
          ) : (
            <>
              {podeConferir && <MotivoBloqueio id={`${id}-motivo-conferir`} motivo={motivoConferir} />}
              {podeEmitir && <MotivoBloqueio id={`${id}-motivo-emitir`} motivo={motivoEmitir} />}
            </>
          )}
          {podeDevolver && (
            <div className="acoes">
              <button type="button" className="secundario" disabled={ocupado !== null} onClick={() => void devolver()}>
                {ocupado === 'devolver' ? 'Devolvendo...' : 'Devolver ao autor'}
              </button>
            </div>
          )}
          {!decide &&
            !podeDevolver &&
            (perfilSemDecisao ? (
              <p className="aviso">
                Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.
              </p>
            ) : (
              <p className="aviso">
                {item.acoes.retirarEncaminhamento
                  ? 'Encaminhada para conferência: para retirar o encaminhamento ou editar, abra o rascunho.'
                  : 'Nenhuma decisão disponível para você neste documento.'}
              </p>
            ))}
        </>
      )}
      <div className="acoes">
        {podeAbrirRascunho && !emissao && (
          <button type="button" className="secundario" onClick={onAbrirNoAssistente}>
            Abrir o rascunho
          </button>
        )}
        {!emissao && (
          <button type="button" className="secundario" onClick={onVoltar}>
            Voltar à lista
          </button>
        )}
      </div>
    </aside>
  );
}
