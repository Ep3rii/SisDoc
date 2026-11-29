import {
  perfilPermiteAcao,
  ROTULOS_DTC,
  type AcoesDocumento,
  type PreviaDtc,
  type SituacaoEmissao,
  type TipoDtc
} from '@sisdoc/contratos';
import { renderizarPreviaDtc } from '@sisdoc/templates';
import { useEffect, useRef, useState } from 'react';
import { AvisoAprovacaoModelo } from '../compartilhado/aviso-aprovacao-modelo';
import { PainelEmissao } from '../documentos/emissao';
import { api, ErroApi } from '../infraestrutura/api';
import { dataBr, Papel } from './contexto';
import { Editor } from './editor';
import { PreviaDocumento } from '../compartilhado/previa-documento';
import { DialogoEmitirAgora } from '../compartilhado/dialogo-emitir-agora';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';

/** Exibe revisão salva e coordena edição, conferência, devolução e emissão autorizadas. */
export function Documento({ id, tipo, csrf, papel, acoes, focarTitulo = false, onVoltar, onErro, onLimpar, onPendente }: {
  id: string; tipo: TipoDtc; csrf: string; papel: Papel; onVoltar: () => void;
  /** Flags do item da lista (matriz + regra de linha da API). Sem elas, o rascunho é do próprio usuário (cópia). */
  acoes?: AcoesDocumento;
  /** Leva o foco ao título ao abrir (rascunho criado por "Copiar como rascunho"). */
  focarTitulo?: boolean;
  onErro: (erro: unknown) => void; onLimpar: () => void; onPendente: (valor: boolean) => void;
}) {
  const [previa, setPrevia] = useState<PreviaDtc | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [versao, setVersao] = useState(0);
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [confirmado, setConfirmado] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [emissao, setEmissao] = useState<SituacaoEmissao | null>(null);
  const [dialogoAberto, setDialogoAberto] = useState(false);
  const botaoEmitirAgora = useRef<HTMLButtonElement>(null);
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

  useEffect(() => {
    let corrente = true;
    setFalhou(false);
    api.previaDtc(id).then((resultado) => {
      if (corrente) setPrevia(resultado);
    }).catch((erro: unknown) => {
      if (corrente) { setFalhou(true); onErro(erro); }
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
      onErro(erro);
    } finally {
      setOcupado(false);
    }
  }

  if (emissao) return <section className="painel" aria-labelledby={`dtc-emitida-${id}`}>
    <h2 id={`dtc-emitida-${id}`} ref={tituloEmitida} tabIndex={-1}>{ROTULOS_DTC[tipo]} emitida</h2>
    <PainelEmissao situacao={emissao} onErro={onErro} onLimpar={onLimpar} />
    <button type="button" className="secundario" onClick={onVoltar}>Voltar à lista</button></section>;
  if (falhou) return <button type="button" className="secundario" onClick={() => setVersao((atual) => atual + 1)}>Tentar novamente</button>;
  if (!previa) return <p role="status">Carregando prévia...</p>;
  const { documento, fonte } = previa;
  if (documento.tipo !== tipo) return <p className="aviso erro">Este documento não é uma {ROTULOS_DTC[tipo]}.</p>;
  const servidor = { pessoaId: documento.pessoaId, vinculoId: documento.vinculoId, nome: documento.nome, matricula: documento.matricula };
  // DTC conferida: qualquer coordenador emite e devolve (matriz); rascunho: flags do item ou, sem lista, o próprio.
  const pode = (acao: Parameters<typeof perfilPermiteAcao>[1]) => perfilPermiteAcao(papel, acao);
  const conferida = documento.status === 'conferido';
  const podeEditar = !conferida && (acoes ? acoes.editar : pode('editar_rascunho'));
  const podeConferir = !conferida && (acoes ? acoes.conferir : pode('conferir'));
  const podeEmitirAgora = !conferida && (acoes ? acoes.emitir : pode('emitir'));
  const podeEmitir = conferida && pode('emitir');
  const podeDevolver = conferida && pode('receber_encaminhamento');
  const motivoEmitirAgora = ocupado ? null : documento.pendencias.length > 0 ? 'Resolva as pendências acima para emitir.'
    : !confirmado ? 'Marque a confirmação acima para emitir.' : null;
  /** Emissão direta: a API confere em nome do emitente e emite na mesma transação (R2). */
  const emitirAgora = () => void executar(async () => {
    if (chave.current?.revisao !== documento.revisao) chave.current = { revisao: documento.revisao, valor: crypto.randomUUID() };
    try {
      const resultado = await api.emitirDtc(csrf, id, chave.current.valor, {
        revisao: documento.revisao, provaFonte: fonte.provaFonte, revisaoConfirmada: true,
      });
      if (resultado.documentoId !== id) throw new ErroApi(0, 'Não foi possível confirmar a emissão. Consulte o Histórico.');
      setEmissao(resultado);
    } finally {
      setDialogoAberto(false);
    }
  });
  /** Motivo do bloqueio de "Conferir" em texto, ao lado do botão (FR-032). */
  const motivoConferir = ocupado ? null : documento.pendencias.length > 0 ? 'Resolva as pendências acima para conferir.'
    : !confirmado ? 'Marque a confirmação acima para conferir.' : null;

  if (editando) {
    return <Editor tipo={tipo} inicial={documento.conteudo} documento={documento} servidor={servidor} csrf={csrf}
      onSalvo={() => { setEditando(false); setPrevia(null); setVersao((atual) => atual + 1); }}
      onCancelar={() => { onPendente(false); setEditando(false); }} onErro={onErro} onLimpar={onLimpar} onPendente={onPendente} />;
  }

  return (
    <section className="area-dof">
      <div className="editor-dof">
        <p className="identificador-documento">{documento.status === 'rascunho' ? 'Rascunho' : 'Conferida'} · revisão {documento.revisao}</p>
        <h2 ref={titulo} tabIndex={-1}>{ROTULOS_DTC[tipo]} — {documento.nome}</h2>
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
        {documento.status === 'rascunho' && <>
          {podeEditar && <div className="acoes">
            <button type="button" className="secundario" disabled={ocupado} onClick={() => setEditando(true)}>Editar rascunho</button>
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
            <button type="button" ref={botaoEmitirAgora} className="secundario" disabled={ocupado || !confirmado || documento.pendencias.length > 0}
              aria-describedby={motivoEmitirAgora ? `motivo-emitir-agora-${id}` : undefined}
              onClick={() => setDialogoAberto(true)}>Emitir agora</button>
            <MotivoBloqueio id={`motivo-emitir-agora-${id}`} motivo={motivoEmitirAgora} />
            <DialogoEmitirAgora aberto={dialogoAberto} ocupado={ocupado} acionador={botaoEmitirAgora}
              resumo={{ tipo: ROTULOS_DTC[tipo], servidor: documento.nome, matricula: documento.matricula,
                vinculo: documento.numeroVinculo, situacao: 'Rascunho, ainda não conferido' }}
              onConfirmar={emitirAgora} onFechar={() => setDialogoAberto(false)} />
          </div>}
        </>}
        {documento.status === 'conferido' && podeEmitir && <>
          <div className="acoes">
            <AvisoAprovacaoModelo />
            <button type="button" disabled={ocupado} onClick={() => void executar(async () => {
            if (!window.confirm(`Emitir a ${ROTULOS_DTC[tipo]} de ${documento.nome}? Um número oficial será reservado.`)) return;
            if (chave.current?.revisao !== documento.revisao) chave.current = { revisao: documento.revisao, valor: crypto.randomUUID() };
            const resultado = await api.emitirDtc(csrf, id, chave.current.valor, { revisao: documento.revisao, provaFonte: fonte.provaFonte });
            if (resultado.documentoId !== id) throw new ErroApi(0, 'Não foi possível confirmar a emissão. Consulte o Histórico.');
            setEmissao(resultado);
          })}>Emitir PDF</button></div>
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
