import type { PaginaConferidosDof, PreviaConferidaDof, SituacaoEmissao } from '@sisdoc/contratos';
import { renderizarPreviaDof } from '@sisdoc/templates';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AvisoAprovacaoModelo, AvisoModeloSemAprovacao, AvisoSituacao } from '../compartilhado/aviso-aprovacao-modelo';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { EMISSAO_INDISPONIVEL_MODELO, NOME_DOF, recusaPorModeloSemAprovacao, SELOS_SITUACAO } from '../compartilhado/glossario';
import { PreviaDocumento } from '../compartilhado/previa-documento';
import { PainelEmissao } from '../documentos/emissao';
import { api, ErroApi } from '../infraestrutura/api';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';

type Conferido = PaginaConferidosDof['itens'][number];

type Props = {
  csrf: string;
  podeDevolver: boolean;
  podeEmitir: boolean;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
  confirmarSaida: () => boolean;
  documentoInicial: Conferido;
  onVoltarLista: (mensagem?: string) => void;
  /** Fatia 5: a lista já diz que o modelo não tem aprovação formal; o estado aparece antes de qualquer tentativa. */
  modeloSemAprovacaoInicial?: boolean;
};

/** Revisão, emissão e devolução de uma DOF conferida aberta a partir da lista unificada de documentos. */
export function ConferidosDof({ csrf, podeDevolver, podeEmitir, onErro, onLimpar, onPendente, confirmarSaida, documentoInicial, onVoltarLista, modeloSemAprovacaoInicial = false }: Props) {
  const [selecionado, setSelecionado] = useState<Conferido | null>(documentoInicial);
  const [previa, setPrevia] = useState<PreviaConferidaDof | null>(null);
  /** Falha ao carregar a prévia: fica no estado da própria tela, com o detalhe (FR-030). */
  const [falhaPrevia, setFalhaPrevia] = useState<string | null>(null);
  const [versaoPrevia, setVersaoPrevia] = useState(0);
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [revisado, setRevisado] = useState(false);
  const [emissao, setEmissao] = useState<SituacaoEmissao | null>(null);
  /** Modelo sem aprovação formal (pela lista ou pela recusa da emissão): o estado fica antes da revisão. */
  const [modeloSemAprovacao, setModeloSemAprovacao] = useState(modeloSemAprovacaoInicial);
  const confirmar = useConfirmacao();
  const chaveEmissao = useRef<{ documento: string; revisao: number; chave: string } | null>(null);
  const ativa = useRef(true);
  // Emitida: o botão que abriu a emissão saiu da tela; o foco vai para o título "DOF emitida", como na DTC.
  const tituloEmitida = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (emissao) tituloEmitida.current?.focus(); }, [emissao]);

  useEffect(() => {
    ativa.current = true;
    return () => { ativa.current = false; };
  }, []);

  useEffect(() => {
    let corrente = true;
    setPrevia(null);
    setFalhaPrevia(null);
    if (selecionado) {
      api.obterPreviaConferidaDof(selecionado.id).then((resultado) => {
        if (resultado.documentoId !== selecionado.id || resultado.revisao !== selecionado.revisao) {
          throw new ErroApi(409, 'A DOF conferida mudou. Volte à lista e abra-a novamente.');
        }
        if (corrente) setPrevia(resultado);
      }).catch((erro: unknown) => {
        if (corrente) setFalhaPrevia(falhaDaLista(erro, onErro));
      });
    }
    return () => { corrente = false; };
  }, [selecionado, versaoPrevia, onErro]);

  async function devolver(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!selecionado) return;
    let concluido = false;
    try {
      onLimpar();
      setOcupado(true);
      onPendente(true);
      const resultado = await api.devolverConferidoDof(csrf, selecionado.id, {
        revisao: selecionado.revisao, motivo,
      });
      if (ativa.current) {
        if (resultado.documentoId !== selecionado.id || resultado.revisao !== selecionado.revisao + 1) {
          throw new ErroApi(0, 'Não foi possível confirmar a devolução. Consulte os rascunhos antes de tentar novamente.');
        }
        setSelecionado(null);
        setMotivo('');
        concluido = true;
        onPendente(false);
        onVoltarLista('DOF devolvida ao autor como rascunho. A conferência anterior foi preservada no registro.');
      }
    } catch (erro) {
      if (ativa.current) onErro(erro instanceof ErroApi && erro.status === 0
        ? new ErroApi(0, 'Não foi possível confirmar a devolução. Consulte os rascunhos antes de tentar novamente.')
        : erro);
    } finally {
      if (ativa.current) {
        setOcupado(false);
        onPendente(!concluido && motivo.trim().length > 0);
      }
    }
  }

  async function emitir() {
    if (!selecionado || !previa || previa.documentoId !== selecionado.id || previa.revisao !== selecionado.revisao) return;
    // Emissão irreversível: confirmação no diálogo único, com o resumo do documento (FR-031).
    if (!await confirmar({
      titulo: 'Emitir DOF', rotuloAcao: 'Emitir DOF',
      descricao: 'A emissão reserva o número oficial, grava o registro imutável e gera o PDF. Depois de emitida, a DOF não pode ser editada; apenas cancelada.',
      resumo: [['Documento', `DOF — ${NOME_DOF}`], ['Servidor', selecionado.nome], ['Matrícula', <span className="nowrap">{selecionado.matricula}</span>],
        ['Situação', `Conferida por ${selecionado.conferidoPorNome}`]],
    }) || !ativa.current) return;
    if (chaveEmissao.current?.documento !== selecionado.id || chaveEmissao.current.revisao !== selecionado.revisao) {
      chaveEmissao.current = { documento: selecionado.id, revisao: selecionado.revisao, chave: crypto.randomUUID() };
    }
    try {
      onLimpar();
      setOcupado(true);
      const resultado = await api.emitirDof(csrf, selecionado.id, chaveEmissao.current.chave, {
        revisao: selecionado.revisao, provaFonte: previa.fonte.provaFonte,
      });
      if (resultado.documentoId !== selecionado.id) {
        throw new ErroApi(0, 'Não foi possível confirmar a emissão. Consulte Documentos emitidos antes de tentar novamente.');
      }
      if (ativa.current) setEmissao(resultado);
    } catch (erro) {
      if (ativa.current && recusaPorModeloSemAprovacao(erro)) setModeloSemAprovacao(true);
      else if (ativa.current) onErro(erro instanceof ErroApi && erro.status === 0
        ? new ErroApi(0, 'Não foi possível confirmar a emissão. Tente novamente: a mesma solicitação não gera número duplicado.')
        : erro);
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  function fechar() {
    setSelecionado(null); setMotivo(''); setRevisado(false); setEmissao(null); onPendente(false);
    onVoltarLista();
  }

  if (selecionado && emissao) {
    return (
      <section className="painel" aria-labelledby="emitido-titulo">
        <h2 id="emitido-titulo" ref={tituloEmitida} tabIndex={-1}>DOF emitida</h2>
        <p>{selecionado.nome} — matrícula {selecionado.matricula}.</p>
        <PainelEmissao situacao={emissao} onErro={onErro} onLimpar={onLimpar} />
        <button type="button" className="secundario" onClick={fechar}>Voltar às DOFs conferidas</button>
      </section>
    );
  }

  if (selecionado) {
    const fonteAlterada = selecionado.fonteSelecionadaAlterada || Boolean(previa?.fonteSelecionadaAlterada);
    /**
     * Motivos em texto ao lado dos botões (FR-032); nada durante a operação ou o carregamento da prévia.
     * Com a fonte alterada, "Emitir" aponta para o aviso já exibido acima, sem repetir o texto.
     */
    const motivoEmitir = ocupado || !previa || fonteAlterada ? null
      : modeloSemAprovacao ? `${EMISSAO_INDISPONIVEL_MODELO}.`
        : !revisado ? 'Marque a confirmação da revisão para emitir.' : null;
    const descricaoEmitir = ocupado || !previa ? undefined : fonteAlterada ? 'aviso-fonte-alterada-dof'
      : motivoEmitir ? 'motivo-emitir-dof' : undefined;
    const motivoDevolver = ocupado || motivo.trim() ? null : 'Informe o motivo da devolução.';
    return (
      <section className="painel" aria-labelledby="conferido-titulo">
        <h2 id="conferido-titulo">DOF conferida provisoriamente</h2>
        <AvisoSituacao selo={SELOS_SITUACAO.conferidas} />
        <p>{selecionado.nome} — matrícula {selecionado.matricula}. Revisão {selecionado.revisao},
          conferida por {selecionado.conferidoPorNome} em{' '}
          {new Date(selecionado.conferidoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.</p>
        {(selecionado.fonteSelecionadaAlterada || previa?.fonteSelecionadaAlterada) && (
          <p id="aviso-fonte-alterada-dof" className="aviso erro">A pessoa ou o vínculo mudou após a conferência. Devolva para revisão antes de emitir.</p>
        )}
        <p>A prévia abaixo usa a fonte atual, que pode ter mudado desde a conferência. Não é o registro da emissão nem um documento oficial.</p>
        {falhaPrevia !== null ? (
          <EstadoConteudo tipo="erro" titulo="Não foi possível carregar a prévia da DOF conferida." detalhe={falhaPrevia}
            onTentarDeNovo={() => { onLimpar(); setVersaoPrevia((atual) => atual + 1); }} />
        ) : previa && previa.documentoId === selecionado.id && previa.revisao === selecionado.revisao ? (
          <PreviaDocumento titulo="Prévia atual da DOF conferida" html={renderizarPreviaDof(previa)} />
        ) : <EstadoConteudo tipo="carregando" texto="Carregando prévia..." />}
        {podeEmitir && (
          <div className="separado">
            <h3>Emitir DOF</h3>
            {/* Um aviso por assunto: com a recusa já explicada, o aviso geral sobre a aprovação sai. */}
            {!modeloSemAprovacao && <AvisoAprovacaoModelo tipos={['DOF']} />}
            <p>A emissão reserva o número oficial, grava o registro imutável e gera o PDF. Depois de emitida, a DOF não pode ser editada; apenas cancelada.</p>
            {modeloSemAprovacao && <AvisoModeloSemAprovacao tipo="DOF" />}
            <label className="marcador"><input type="checkbox" checked={revisado} disabled={ocupado}
              onChange={(evento) => setRevisado(evento.target.checked)} />
              Revisei a prévia e confirmo a emissão desta DOF</label>
            <div className="acoes">
              <button type="button" disabled={ocupado || !revisado || !previa || previa.fonteSelecionadaAlterada
                || selecionado.fonteSelecionadaAlterada || modeloSemAprovacao} aria-describedby={descricaoEmitir}
                onClick={() => void emitir()}>
                {ocupado ? 'Emitindo...' : 'Emitir DOF'}
              </button>
              <MotivoBloqueio id="motivo-emitir-dof" motivo={motivoEmitir} />
            </div>
          </div>
        )}
        {podeDevolver && (
          <form className="zona-perigo separado" onSubmit={(evento) => void devolver(evento)}>
            <h3>Devolução para ajustes</h3>
            <label>Motivo da devolução ao autor
              <textarea value={motivo} maxLength={2000} required disabled={ocupado} onChange={(evento) => {
                setMotivo(evento.target.value);
                onPendente(evento.target.value.trim().length > 0);
              }} />
            </label>
            <div className="acoes">
              <button type="submit" className="secundario" disabled={ocupado || !motivo.trim()}
                aria-describedby={motivoDevolver ? 'motivo-devolver-dof' : undefined}>
                {ocupado ? 'Devolvendo...' : 'Devolver DOF para ajustes'}
              </button>
              <MotivoBloqueio id="motivo-devolver-dof" motivo={motivoDevolver} />
            </div>
          </form>
        )}
        <button type="button" className="secundario" disabled={ocupado} onClick={() => {
          if (confirmarSaida()) fechar();
        }}>Voltar às DOFs conferidas</button>
      </section>
    );
  }

  return null;
}
