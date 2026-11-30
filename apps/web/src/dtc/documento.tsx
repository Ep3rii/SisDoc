import {
  perfilPermiteAcao,
  ROTULOS_DTC,
  type AcoesDocumento,
  type CamposFilaDocumento,
  type PreviaDtc,
  type SituacaoEmissao,
  type TipoDtc
} from '@sisdoc/contratos';
import { renderizarPreviaDtc } from '@sisdoc/templates';
import { useEffect, useRef, useState } from 'react';
import { AvisoAprovacaoModelo, AvisoModeloSemAprovacao, AvisoSituacao } from '../compartilhado/aviso-aprovacao-modelo';
import { useFocoAposRecarga } from '../compartilhado/foco-apos-recarga';
import { PainelEmissao } from '../documentos/emissao';
import { api, ErroApi } from '../infraestrutura/api';
import { dataBr, Papel } from './contexto';
import { Editor } from './editor';
import { PreviaDocumento } from '../compartilhado/previa-documento';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { DESCRICAO_EMITIR_AGORA, EMISSAO_INDISPONIVEL_MODELO, recusaPorModeloSemAprovacao, SELOS_SITUACAO, SITUACOES } from '../compartilhado/glossario';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { EncaminhamentoDocumento, type TextosEncaminhamento } from '../compartilhado/encaminhamento-documento';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { FaixaDevolucao, FaixaDevolucaoDtc, type DevolucaoLida } from './devolucao-dtc';

/** Textos do encaminhamento da DTC ao coordenador (fatia 3; FR-013 para a DTC, US4 cena 3). */
const TEXTOS_ENCAMINHAMENTO_DTC: TextosEncaminhamento = {
  prefixo: 'dtc',
  titulo: 'Envio para conferência',
  introducao: 'O coordenador escolhido poderá conferir, emitir ou devolver a DTC ao autor. Enquanto ela estiver encaminhada, a edição fica bloqueada. A emissão depende da aprovação formal do modelo.',
  avisoBloqueio: null,
  encaminhadoA: (destinatario) => <>Encaminhada a {destinatario}. As edições estão bloqueadas até a retirada ou a devolução.</>,
  destinatarioIndisponivel: 'O destinatário deixou de ser coordenador ativo. Retire o encaminhamento e escolha outro coordenador.',
  rotuloMotivo: 'Motivo da retirada',
  recolher: 'Retirar encaminhamento',
  recolhendo: 'Retirando...',
  escolher: 'Enviar para conferência',
  enviar: 'Enviar para conferência',
  enviando: 'Enviando...',
  erroMotivo: 'Informe o motivo da retirada.',
  erroConexao: 'Não foi possível confirmar a operação. Reabra a DTC e confira antes de tentar novamente.',
  sucessoEnvio: (revisao) => `DTC enviada para conferência na revisão ${revisao}. Ela não foi conferida nem emitida.`,
  sucessoRecolhimento: (revisao) => `Encaminhamento retirado na revisão ${revisao}. A DTC pode voltar a ser editada.`,
};

/** Exibe revisão salva e coordena edição, conferência, devolução e emissão autorizadas. */
export function Documento({ id, tipo, csrf, papel, acoes, devolvida = false, emissaoItem = null, focarTitulo = false, etapaInicial, onEtapa, onVoltar, onErro, onLimpar, onPendente }: {
  id: string; tipo: TipoDtc; csrf: string; papel: Papel; onVoltar: () => void;
  /** Flags do item da lista (matriz + regra de linha da API). Sem elas, o rascunho é do próprio usuário (cópia). */
  acoes?: AcoesDocumento;
  /** Aberta pela aba Devolvidas (fatia 5): mostra a faixa da devolução, lendo o motivo pela rota auditada. */
  devolvida?: boolean;
  /** Elegibilidade da emissão vinda da lista (fatia 5): o modelo sem aprovação aparece antes de qualquer tentativa. */
  emissaoItem?: CamposFilaDocumento['emissao'];
  /** Leva o foco ao título ao abrir (rascunho criado por "Copiar como rascunho"). */
  focarTitulo?: boolean;
  /** Aba do editor vinda da etapa do endereço (fatia 6): abre a edição nela, se a sessão edita o rascunho. */
  etapaInicial?: string;
  /** Edição aberta, trocada de aba ou fechada: o endereço guarda a etapa (ou a tira) por replaceState. */
  onEtapa?: (aba: string | null) => void;
  onErro: (erro: unknown) => void; onLimpar: () => void; onPendente: (valor: boolean) => void;
}) {
  const [previa, setPrevia] = useState<PreviaDtc | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [editando, setEditando] = useState(false);
  /** Aba em que o editor abre: a da etapa do endereço ou Identificação. */
  const [abaEditor, setAbaEditor] = useState<string | undefined>();
  const etapaAoAbrir = useRef(etapaInicial);
  /** Ainda devolvida: deixa de ser ao salvar a correção (a lista já a tira de Devolvidas). */
  const [aindaDevolvida, setAindaDevolvida] = useState(devolvida);
  /** Devolução lida uma vez pela rota auditada; reaproveitada na edição e ao voltar dela, sem nova leitura. */
  const [devolucaoLida, setDevolucaoLida] = useState<DevolucaoLida | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmado, setConfirmado] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [motivoDevolucaoEncaminhamento, setMotivoDevolucaoEncaminhamento] = useState('');
  const [emissao, setEmissao] = useState<SituacaoEmissao | null>(null);
  /** Emissão recusada porque o modelo não tem aprovação formal: estado visível e emissão bloqueada. */
  const [modeloSemAprovacao, setModeloSemAprovacao] = useState(emissaoItem?.motivo === 'modelo_sem_aprovacao');
  const confirmar = useConfirmacao();
  const chave = useRef<{ revisao: number; valor: string } | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const tituloFocado = useRef(false);
  // O título só existe depois da prévia: o foco vai para ele uma vez, quando aparece.
  useEffect(() => {
    if (!focarTitulo || !previa || tituloFocado.current) return;
    tituloFocado.current = true;
    titulo.current?.focus();
  }, [focarTitulo, previa]);
  // Emitida: o botão que abriu a emissão saiu da tela; o foco vai para o título da tela de emissão.
  const tituloEmitida = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (emissao) tituloEmitida.current?.focus(); }, [emissao]);
  // Editor fechado (descarte ou gravação): o botão acionado saiu da tela; o foco volta ao título do documento.
  const focarTituloAoVoltar = useFocoAposRecarga(!editando && previa !== null, () => titulo.current);

  // Etapa no endereço (F5, Voltar ou Avançar): reabre a edição na mesma aba, só para quem edita o rascunho.
  useEffect(() => {
    if (!previa || etapaAoAbrir.current === undefined) return;
    const aba = etapaAoAbrir.current;
    etapaAoAbrir.current = undefined;
    const doc = previa.documento;
    const edita = doc.status === 'rascunho' && !doc.encaminhamento && (acoes ? acoes.editar : perfilPermiteAcao(papel, 'editar_rascunho'));
    if (edita) { setAbaEditor(aba); setEditando(true); }
  }, [previa, acoes, papel]);
  /** Abre a edição e leva a etapa ao endereço. */
  const editar = () => { setAbaEditor(undefined); setEditando(true); onEtapa?.('identificacao'); };

  useEffect(() => {
    let corrente = true;
    setFalha(null);
    api.previaDtc(id).then((resultado) => {
      if (corrente) setPrevia(resultado);
    }).catch((erro: unknown) => {
      if (corrente) setFalha(falhaDaLista(erro, onErro));
    });
    return () => { corrente = false; };
  }, [id, versao, onErro]);

  /** Expõe estado ocupado e erros das transições sem representar falhas como sucesso. */
  async function executar(acao: () => Promise<void>) {
    try {
      onLimpar();
      setOcupado(true);
      await acao();
    } catch (erro) {
      if (recusaPorModeloSemAprovacao(erro)) setModeloSemAprovacao(true);
      else onErro(erro);
    } finally {
      setOcupado(false);
    }
  }

  if (emissao) return <section className="painel" aria-labelledby={`dtc-emitida-${id}`}>
    <h2 id={`dtc-emitida-${id}`} ref={tituloEmitida} tabIndex={-1}>{ROTULOS_DTC[tipo]} emitida</h2>
    <PainelEmissao situacao={emissao} onErro={onErro} onLimpar={onLimpar} />
    <button type="button" className="secundario" onClick={onVoltar}>Voltar à lista</button></section>;
  if (falha !== null) return <EstadoConteudo tipo="erro" titulo="Não foi possível abrir a DTC." detalhe={falha} onTentarDeNovo={() => setVersao((atual) => atual + 1)} />;
  if (!previa) return <EstadoConteudo tipo="carregando" texto="Carregando prévia..." />;
  const { documento, fonte } = previa;
  if (documento.tipo !== tipo) return <p className="aviso erro">Este documento não é uma {ROTULOS_DTC[tipo]}.</p>;
  const servidor = { pessoaId: documento.pessoaId, vinculoId: documento.vinculoId, nome: documento.nome, matricula: documento.matricula };
  // Botões pela matriz e pelas flags do item (matriz + regra de linha da API); sem lista, o rascunho é do próprio.
  const pode = (acao: Parameters<typeof perfilPermiteAcao>[1]) => perfilPermiteAcao(papel, acao);
  const conferida = documento.status === 'conferido';
  const encaminhamento = documento.encaminhamento;
  // Autor do rascunho, pelas flags do item: retira o encaminhamento ou emite o próprio rascunho sem ser o
  // destinatário (a API só dá "emitir" no rascunho ao autor ou ao destinatário, que também pode devolver).
  const autorDoRascunho = !acoes || acoes.retirarEncaminhamento || (acoes.emitir && !acoes.devolver);
  // Encaminhada (fatia 3): o autor não edita, não confere nem emite até retirar o encaminhamento.
  const bloqueadaPeloEncaminhamento = Boolean(encaminhamento) && autorDoRascunho;
  const podeEditar = !conferida && !encaminhamento && (acoes ? acoes.editar : pode('editar_rascunho'));
  const podeConferir = !conferida && !bloqueadaPeloEncaminhamento && (acoes ? acoes.conferir : pode('conferir'));
  const podeEmitirAgora = !conferida && !bloqueadaPeloEncaminhamento && (acoes ? acoes.emitir : pode('emitir'));
  const podeEncaminhar = !conferida && autorDoRascunho && pode('editar_rascunho');
  const podeDevolverEncaminhamento = !conferida && Boolean(encaminhamento) && !autorDoRascunho && Boolean(acoes?.devolver);
  const podeEmitir = conferida && (acoes ? acoes.emitir : pode('emitir'));
  const podeDevolver = conferida && (acoes ? acoes.devolver : pode('receber_encaminhamento'));
  /** Atualiza o documento na hora (encaminhamento) e relê a prévia, cuja prova da fonte depende da revisão. */
  const atualizarDocumento = (atualizado: typeof documento) => {
    setPrevia((atual) => atual ? { ...atual, documento: atualizado } : atual);
    setVersao((valor) => valor + 1);
  };
  const motivoEmitirAgora = ocupado ? null : modeloSemAprovacao ? `${EMISSAO_INDISPONIVEL_MODELO}.`
    : documento.pendencias.length > 0 ? 'Resolva as pendências acima para emitir.'
    : !confirmado ? 'Marque a confirmação acima para emitir.' : null;
  /** Emissão direta: a API confere em nome do emitente e emite na mesma transação (R2). */
  const emitirAgora = async () => {
    // Diálogo único (T083): resumo do documento e foco inicial fora da ação irreversível (FR-031, FR-034).
    if (!await confirmar({
      titulo: 'Emitir agora', rotuloAcao: 'Emitir agora', descricao: DESCRICAO_EMITIR_AGORA,
      resumo: [['Documento', ROTULOS_DTC[tipo]], ['Servidor', documento.nome],
        ['Matrícula e vínculo', <><span className="nowrap">{documento.matricula}</span>{documento.numeroVinculo !== null ? ` · vínculo ${documento.numeroVinculo}` : ''}</>],
        ['Situação', encaminhamento ? `Rascunho encaminhado a ${encaminhamento.destinatarioNome}` : 'Rascunho, ainda não conferido']],
    })) return;
    await executar(async () => {
      if (chave.current?.revisao !== documento.revisao) chave.current = { revisao: documento.revisao, valor: crypto.randomUUID() };
      const resultado = await api.emitirDtc(csrf, id, chave.current.valor, {
        revisao: documento.revisao, provaFonte: fonte.provaFonte, revisaoConfirmada: true,
      });
      if (resultado.documentoId !== id) throw new ErroApi(0, 'Não foi possível confirmar a emissão. Consulte Documentos emitidos antes de tentar novamente.');
      setEmissao(resultado);
    });
  };
  /** Emissão da DTC conferida, confirmada no diálogo único com o resumo (FR-031). */
  const emitirConferida = async () => {
    if (!await confirmar({
      titulo: `Emitir ${ROTULOS_DTC[tipo]}`, rotuloAcao: `Emitir ${ROTULOS_DTC[tipo]}`,
      descricao: 'A emissão reserva o número oficial, grava o registro imutável e gera o PDF. Depois de emitida, a DTC não pode ser editada; apenas cancelada.',
      resumo: [['Documento', ROTULOS_DTC[tipo]], ['Servidor', documento.nome], ['Matrícula', <span className="nowrap">{documento.matricula}</span>],
        ['Situação', documento.conferidoPorNome ? `${SITUACOES.conferida} por ${documento.conferidoPorNome}` : SITUACOES.conferida]],
    })) return;
    await executar(async () => {
      if (chave.current?.revisao !== documento.revisao) chave.current = { revisao: documento.revisao, valor: crypto.randomUUID() };
      const resultado = await api.emitirDtc(csrf, id, chave.current.valor, { revisao: documento.revisao, provaFonte: fonte.provaFonte });
      if (resultado.documentoId !== id) throw new ErroApi(0, 'Não foi possível confirmar a emissão. Consulte Documentos emitidos antes de tentar novamente.');
      setEmissao(resultado);
    });
  };
  /** Motivo do bloqueio de "Conferir" em texto, ao lado do botão (FR-032). */
  const motivoConferir = ocupado ? null : documento.pendencias.length > 0 ? 'Resolva as pendências acima para conferir.'
    : !confirmado ? 'Marque a confirmação acima para conferir.' : null;

  if (editando) {
    return <>{aindaDevolvida && devolucaoLida && <FaixaDevolucao devolucao={devolucaoLida} onIrParaEtapa={null} />}
      <Editor tipo={tipo} inicial={documento.conteudo} documento={documento} servidor={servidor} csrf={csrf}
      {...(abaEditor ? { abaInicial: abaEditor } : {})} {...(onEtapa ? { onAba: onEtapa } : {})}
      onSalvo={() => {
        focarTituloAoVoltar(); setEditando(false); setPrevia(null); setVersao((atual) => atual + 1);
        setAindaDevolvida(false); setDevolucaoLida(null); onEtapa?.(null);
      }}
      onCancelar={() => { focarTituloAoVoltar(); onPendente(false); setEditando(false); onEtapa?.(null); }} onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} /></>;
  }

  return (
    <section className="area-dof">
      <div className="editor-dof">
        <p className="identificador-documento">{documento.status === 'rascunho' ? 'Rascunho' : 'Conferida'} · revisão {documento.revisao}</p>
        <h2 ref={titulo} tabIndex={-1}>{ROTULOS_DTC[tipo]} — {documento.nome}</h2>
        {/* Fatia 5 (US4 cena 1): só o autor, na DTC aberta pela aba Devolvidas, pede o motivo (rota só de participantes). */}
        {/* A devolução já lida é reaproveitada (sem nova leitura auditada); depois de salvar, a faixa sai. */}
        {aindaDevolvida && !conferida && !encaminhamento && autorDoRascunho && (devolucaoLida
          ? <FaixaDevolucao devolucao={devolucaoLida} onIrParaEtapa={podeEditar ? editar : null} />
          : <FaixaDevolucaoDtc id={id} revisao={documento.revisao} onLida={setDevolucaoLida}
            onIrParaEtapa={podeEditar ? editar : null} />)}
        {/* Mesmo selo da DOF conferida (glossário, "Avisos"). */}
        {conferida && <AvisoSituacao selo={SELOS_SITUACAO.conferidas} />}
        <dl className="dados-servidor">
          <div><dt>Matrícula</dt><dd className="nowrap">{documento.matricula}</dd></div>
          <div><dt>Admissão</dt><dd className="nowrap">{dataBr(documento.admissao)}</dd></div>
          <div><dt>Autor</dt><dd>{documento.autorNome}</dd></div>
          <div><dt>Processo</dt><dd>{documento.conteudo.processo ?? '—'}</dd></div>
          {documento.resultado.linhasTotais.slice(0, 2).map((linha) => (
            <div key={linha.codigo}><dt>{linha.rotulo}{linha.provisoria ? ' (provisório)' : ''}</dt><dd>{linha.texto || '0 dias'}</dd></div>
          ))}
        </dl>
        {documento.resultado.avisos.length > 0 && <ul className="orientacoes-dof">
          {documento.resultado.avisos.map((aviso, indice) => <li key={indice}>{aviso.mensagem}</li>)}</ul>}
        {documento.pendencias.length > 0 && <ul className="aviso erro">{documento.pendencias.map((texto) => <li key={texto}>{texto}</li>)}</ul>}
        {previa.fonteSelecionadaAlterada && <p className="aviso erro">A fonte mudou após a conferência; devolva a DTC para nova conferência.</p>}
        {modeloSemAprovacao && <AvisoModeloSemAprovacao tipo={ROTULOS_DTC[tipo]} />}
        {documento.status === 'rascunho' && <>
          {podeEditar && <div className="acoes">
            <button type="button" className="secundario" disabled={ocupado} onClick={editar}>Editar rascunho</button>
          </div>}
          {(podeConferir || podeEmitirAgora) && <label className="marcador"><input type="checkbox" checked={confirmado}
            onChange={(evento) => setConfirmado(evento.target.checked)} />
            Conferi a prévia com os documentos e confirmo os dados</label>}
          {podeConferir && <div className="acoes"><button type="button" disabled={ocupado || !confirmado || documento.pendencias.length > 0}
            aria-describedby={motivoConferir ? `motivo-conferir-${id}` : undefined}
            onClick={() => void executar(async () => {
              await api.conferirDtc(csrf, id, { revisao: documento.revisao, provaFonte: fonte.provaFonte, confirmar: true });
              setConfirmado(false);
              setPrevia(null);
              setVersao((atual) => atual + 1);
            })}>Conferir</button>
            {motivoConferir && <span id={`motivo-conferir-${id}`} className="motivo-bloqueio">{motivoConferir}</span>}</div>}
          {/* Mesma ordem da DOF: "Conferir" antes de "Emitir agora" (FR-015). */}
          {podeEmitirAgora && <div className="acoes">
            <button type="button" className="secundario" disabled={ocupado || modeloSemAprovacao || !confirmado || documento.pendencias.length > 0}
              aria-describedby={motivoEmitirAgora ? `motivo-emitir-agora-${id}` : undefined}
              onClick={() => void emitirAgora()}>Emitir agora</button>
            <MotivoBloqueio id={`motivo-emitir-agora-${id}`} motivo={motivoEmitirAgora} />
          </div>}
          {podeEncaminhar && <EncaminhamentoDocumento documento={documento} textos={TEXTOS_ENCAMINHAMENTO_DTC} bloqueado={ocupado}
            encaminhar={(dados) => api.encaminharDtc(csrf, id, dados)} recolher={(dados) => api.recolherDtc(csrf, id, dados)}
            onAtualizar={atualizarDocumento} onPendente={onPendente} onOcupado={setOcupado} onErro={onErro} onLimpar={onLimpar} />}
          {podeDevolverEncaminhamento && <section className="zona-perigo"><h3>Devolução ao autor</h3>
            <p>Encaminhada a você por {documento.autorNome}. A devolução encerra o encaminhamento; a DTC volta ao autor para ajustes.</p>
            <label>Motivo da devolução<textarea maxLength={2000} value={motivoDevolucaoEncaminhamento} onChange={(evento) => {
              setMotivoDevolucaoEncaminhamento(evento.target.value);
              onPendente(evento.target.value.trim().length > 0);
            }} /></label>
            <div className="acoes"><button type="button" className="secundario" disabled={ocupado || !motivoDevolucaoEncaminhamento.trim()}
              aria-describedby={!ocupado && !motivoDevolucaoEncaminhamento.trim() ? `motivo-devolver-encaminhamento-${id}` : undefined}
              onClick={() => void executar(async () => {
                await api.devolverEncaminhamentoDtc(csrf, id, { revisao: documento.revisao, motivo: motivoDevolucaoEncaminhamento });
                setMotivoDevolucaoEncaminhamento('');
                onPendente(false);
                // Devolvida, a DTC sai da fila do destinatário: volta à lista.
                onVoltar();
              })}>Devolver ao autor</button>
              <MotivoBloqueio id={`motivo-devolver-encaminhamento-${id}`}
                motivo={!ocupado && !motivoDevolucaoEncaminhamento.trim() ? 'Informe o motivo da devolução.' : null} /></div></section>}
        </>}
        {documento.status === 'conferido' && podeEmitir && <>
          <div className="acoes">
            {/* Um aviso por assunto: com a recusa já explicada, o aviso geral sobre a aprovação sai. */}
            {!modeloSemAprovacao && <AvisoAprovacaoModelo tipos={[tipo]} />}
            <button type="button" disabled={ocupado || modeloSemAprovacao}
              aria-describedby={!ocupado && modeloSemAprovacao ? `motivo-emitir-conferida-${id}` : undefined}
              onClick={() => void emitirConferida()}>Emitir {ROTULOS_DTC[tipo]}</button>
            <MotivoBloqueio id={`motivo-emitir-conferida-${id}`} motivo={!ocupado && modeloSemAprovacao ? `${EMISSAO_INDISPONIVEL_MODELO}.` : null} /></div>
        </>}
        {documento.status === 'conferido' && podeDevolver && <>
          <section className="zona-perigo"><h3>Devolução para ajustes</h3>
          <label>Motivo da devolução<textarea maxLength={2000} value={motivo} onChange={(evento) => {
            setMotivo(evento.target.value);
            onPendente(evento.target.value.trim().length > 0);
          }} /></label>
          <div className="acoes"><button type="button" className="secundario" disabled={ocupado || !motivo.trim()}
            aria-describedby={!ocupado && !motivo.trim() ? `motivo-devolver-${id}` : undefined}
            onClick={() => void executar(async () => {
              await api.devolverDtc(csrf, id, { revisao: documento.revisao, motivo });
              setMotivo('');
              onPendente(false);
              setPrevia(null);
              setVersao((atual) => atual + 1);
            })}>Devolver para rascunho</button>
            {!ocupado && !motivo.trim() && <span id={`motivo-devolver-${id}`} className="motivo-bloqueio">Informe o motivo da devolução.</span>}</div></section>
        </>}
        <div className="acoes"><button type="button" className="secundario" onClick={onVoltar}>Voltar à lista</button></div>
      </div>
      <div className="painel-previa previa-documento">
        <p>Prévia sem validade oficial. {tipo === 'DTC_INSS' ? 'Modelo do INSS provisório.' : ''}</p>
        <PreviaDocumento titulo={`Prévia da ${ROTULOS_DTC[tipo]}`} html={renderizarPreviaDtc({ documento, fonte })} />
      </div>
    </section>
  );
}
