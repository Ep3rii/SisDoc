import type { PreconferenciaDof, RascunhoDof, SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect, useRef, useState } from 'react';
import { api, ErroApi } from '../infraestrutura/api';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { AvisoModeloSemAprovacao } from '../compartilhado/aviso-aprovacao-modelo';
import { DESCRICAO_EMITIR_AGORA, EMISSAO_INDISPONIVEL_MODELO, NOME_DOF, recusaPorModeloSemAprovacao } from '../compartilhado/glossario';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';

const PREVIA_ALTERADA = 'O rascunho mudou durante a verificação ou a prévia foi alterada. Reabra e verifique novamente.';

/** Resumo do documento mostrado na confirmação de "Emitir agora" (FR-031): servidor, matrícula e vínculo, situação. */
export type ResumoEmissao = { servidor: string; matricula: string; vinculo: number | null; situacao: string };

type Props = {
  rascunho: RascunhoDof;
  csrf: string;
  bloqueado: boolean;
  provaFonte?: string;
  onOcupado: (valor: boolean) => void;
  onConferido: () => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  /** Conferir: autor ou coordenador destinatário (flag acoes.conferir da lista; R14). Sem a flag, negado (FR-035). */
  podeConferir?: boolean;
  /** "Emitir agora" (emissão direta): matriz e regra de linha da API (flag acoes.emitir). */
  podeEmitir?: boolean;
  resumo?: ResumoEmissao;
  onEmitido?: (situacao: SituacaoEmissao) => void;
};

export function VerificacaoConferenciaDof({
  rascunho, csrf, bloqueado, provaFonte, onOcupado, onConferido, onErro, onLimpar,
  podeConferir = false, podeEmitir = false, resumo, onEmitido,
}: Props) {
  const confirmar = useConfirmacao();
  const chaveEmissao = useRef<{ revisao: number; valor: string } | null>(null);
  const [resultado, setResultado] = useState<{ relatorio: PreconferenciaDof; provaFonte?: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  /** Operação de escrita em curso: só a conferência mostra "Conferindo..." no botão dela. */
  const [operacao, setOperacao] = useState<'conferir' | 'emitir' | null>(null);
  const [confirmou, setConfirmou] = useState(false);
  /** "Emitir agora" recusado porque o modelo da DOF não tem aprovação formal: mesmo estado da DTC (FR-032). */
  const [modeloSemAprovacao, setModeloSemAprovacao] = useState(false);
  const ativa = useRef(true);
  const estadoAtual = useRef({ id: rascunho.id, revisao: rascunho.revisao, bloqueado, provaFonte });
  estadoAtual.current = { id: rascunho.id, revisao: rascunho.revisao, bloqueado, provaFonte };
  const resultadoAtual = useRef(resultado);
  resultadoAtual.current = resultado;
  const avisarErro = useRef(onErro);
  avisarErro.current = onErro;
  const provaAnterior = useRef(provaFonte);

  useEffect(() => {
    ativa.current = true;
    return () => { ativa.current = false; };
  }, []);

  useEffect(() => {
    // A prévia recarregada na mesma revisão trouxe outra prova (a fonte mudou): o relatório exibido
    // deixa de valer e o usuário é avisado, em vez de o resultado sumir sem explicação.
    const trocouProva = provaAnterior.current !== undefined && provaFonte !== undefined && provaAnterior.current !== provaFonte;
    provaAnterior.current = provaFonte;
    if (trocouProva && resultadoAtual.current !== null) avisarErro.current(new ErroApi(409, PREVIA_ALTERADA));
    setResultado(null);
    setConfirmou(false);
  }, [rascunho.id, rascunho.revisao, bloqueado, provaFonte]);

  async function verificar() {
    try {
      onLimpar();
      setOcupado(true);
      setResultado(null);
      setConfirmou(false);
      const resposta = await api.verificarPreconferenciaDof(rascunho.id, provaFonte);
      if (ativa.current) {
        if (resposta.documentoId !== estadoAtual.current.id || resposta.revisao !== estadoAtual.current.revisao
            || estadoAtual.current.bloqueado || estadoAtual.current.provaFonte !== provaFonte
            || resposta.fontePreviaValidada !== (provaFonte !== undefined)) {
          throw new ErroApi(409, PREVIA_ALTERADA);
        }
        setResultado({ relatorio: resposta, provaFonte });
      }
    } catch (erro) {
      if (ativa.current) onErro(erro);
    } finally {
      if (ativa.current) setOcupado(false);
    }
  }

  const relatorio = resultado && resultado.provaFonte === provaFonte && !bloqueado
    && resultado.relatorio.documentoId === rascunho.id && resultado.relatorio.revisao === rascunho.revisao
    ? resultado.relatorio : null;

  async function conferir() {
    if (!relatorio || !provaFonte || !relatorio.provaRelatorio || !confirmou || relatorio.bloqueios.length > 0) return;
    try {
      onLimpar();
      setOcupado(true);
      setOperacao('conferir');
      onOcupado(true);
      const resposta = await api.conferirDof(csrf, rascunho.id, {
        revisao: rascunho.revisao, provaFonte, provaRelatorio: relatorio.provaRelatorio, confirmar: true,
      });
      if (ativa.current) {
        if (resposta.documentoId !== rascunho.id || resposta.revisao !== rascunho.revisao + 1) {
          throw new ErroApi(0, 'Não foi possível confirmar a conferência. Consulte as DOFs conferidas antes de tentar novamente.');
        }
        onConferido();
      }
    } catch (erro) {
      if (ativa.current) {
        setResultado(null);
        setConfirmou(false);
        onErro(erro instanceof ErroApi && erro.status === 0
          ? new ErroApi(0, 'Não foi possível confirmar a conferência. Consulte as DOFs conferidas antes de tentar novamente.')
          : erro);
      }
    } finally {
      if (ativa.current) { setOcupado(false); setOperacao(null); onOcupado(false); }
    }
  }

  /** Emissão direta: a API confere em nome do emitente e emite na mesma transação (R2). */
  async function emitirAgora() {
    if (!relatorio || !provaFonte || !relatorio.provaRelatorio || !confirmou || relatorio.bloqueios.length > 0 || !resumo
      || modeloSemAprovacao) return;
    // Diálogo único (T083): resumo do documento e foco inicial fora da ação irreversível (FR-031, FR-034).
    if (!await confirmar({
      titulo: 'Emitir agora', rotuloAcao: 'Emitir agora', descricao: DESCRICAO_EMITIR_AGORA,
      resumo: [['Documento', `DOF — ${NOME_DOF}`], ['Servidor', resumo.servidor],
        ['Matrícula e vínculo', <><span className="nowrap">{resumo.matricula}</span>{resumo.vinculo !== null ? ` · vínculo ${resumo.vinculo}` : ''}</>],
        ['Situação', resumo.situacao]],
    }) || !ativa.current) return;
    if (chaveEmissao.current?.revisao !== rascunho.revisao) {
      chaveEmissao.current = { revisao: rascunho.revisao, valor: crypto.randomUUID() };
    }
    try {
      onLimpar();
      setOcupado(true);
      setOperacao('emitir');
      onOcupado(true);
      const situacao = await api.emitirDof(csrf, rascunho.id, chaveEmissao.current.valor, {
        revisao: rascunho.revisao, provaFonte, provaRelatorio: relatorio.provaRelatorio, revisaoConfirmada: true,
      });
      if (situacao.documentoId !== rascunho.id) {
        throw new ErroApi(0, 'Não foi possível confirmar a emissão. Consulte Documentos emitidos antes de tentar novamente.');
      }
      if (ativa.current) onEmitido?.(situacao);
    } catch (erro) {
      if (ativa.current && recusaPorModeloSemAprovacao(erro)) setModeloSemAprovacao(true);
      else if (ativa.current) {
        onErro(erro instanceof ErroApi && erro.status === 0
          ? new ErroApi(0, 'Não foi possível confirmar a emissão. Tente novamente: a mesma solicitação não gera número duplicado.')
          : erro);
      }
    } finally {
      if (ativa.current) { setOcupado(false); setOperacao(null); onOcupado(false); }
    }
  }

  if (!podeConferir) return null;
  /** "Emitir agora" oferecido: os textos não dizem que a verificação "não autoriza emissão" (FR-033). */
  const emissaoDireta = podeEmitir && resumo !== undefined;
  /** Motivo de "Emitir agora" bloqueado, ao lado do botão (FR-032); nada durante a operação. */
  const motivoEmitirAgora = ocupado || bloqueado ? null : modeloSemAprovacao ? `${EMISSAO_INDISPONIVEL_MODELO}.`
    : !confirmou ? 'Marque a revisão acima para emitir.' : null;
  return (
    <section className="separado" aria-labelledby="preconferencia-titulo">
      <h4 id="preconferencia-titulo">Verificação de pendências</h4>
      <p>{emissaoDireta
        ? 'Esta consulta é preliminar: não registra conferência nem aprova o modelo.'
        : 'Esta consulta é preliminar: não registra conferência, não aprova o modelo e não autoriza emissão.'}</p>
      {bloqueado && <p className="aviso erro" id="aviso-bloqueio-preconferencia">Salve ou descarte as alterações pendentes antes de verificar.</p>}
      <button type="button" className="secundario" disabled={ocupado || bloqueado} onClick={() => void verificar()}
        aria-describedby={bloqueado && !ocupado ? 'aviso-bloqueio-preconferencia' : undefined}>
        {ocupado ? 'Verificando...' : 'Verificar pendências para conferência'}
      </button>
      {relatorio && (
        <div role="status">
          <p>Rascunho não conferido — revisão {relatorio.revisao}, verificada em{' '}
            {new Date(relatorio.verificadoEm).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.
            Refaça a consulta após alterações no rascunho ou na fonte.</p>
          <p>{relatorio.fontePreviaValidada
            ? 'A prévia aberta e esta consulta usaram as mesmas revisões da pessoa e do vínculo. Isso não registra revisão humana.'
            : 'Esta consulta não foi vinculada a uma prévia aberta. Abra a prévia para comparar a fonte exibida.'}</p>
          <h5>Bloqueios</h5>
          {relatorio.bloqueios.length
            ? <ul>{relatorio.bloqueios.map((item) => <li key={item.codigo}>{item.mensagem}</li>)}</ul>
            : <p>Nenhum bloqueio técnico identificado nesta consulta.</p>}
          {relatorio.avisos.length > 0 && (
            <><h5>Avisos</h5><ul>{relatorio.avisos.map((item) => <li key={item.codigo}>{item.mensagem}</li>)}</ul></>
          )}
          {relatorio.bloqueios.length === 0 && provaFonte && relatorio.provaRelatorio && (
            <>
              <p>{emissaoDireta
                ? 'A conferência registra sua revisão dos dados e avisos disponíveis. Ela é provisória e não aprova regras ou modelo. Para emitir direto, use Emitir agora; a conferência fica registrada no mesmo ato.'
                : 'A conferência registra sua revisão dos dados e avisos disponíveis. Ela é provisória, não aprova regras ou modelo e não autoriza emissão.'}</p>
              {emissaoDireta && modeloSemAprovacao && <AvisoModeloSemAprovacao tipo="DOF" />}
              <label className="marcador">
                <input type="checkbox" checked={confirmou} disabled={ocupado || bloqueado}
                  onChange={(evento) => setConfirmou(evento.target.checked)} />
                Revisei a prévia, os dados, os lançamentos e todos os avisos desta verificação.
              </label>
              <div className="acoes">
                <button type="button" disabled={!confirmou || ocupado || bloqueado}
                  aria-describedby={!confirmou && !ocupado && !bloqueado ? 'motivo-conferir-dof' : undefined}
                  onClick={() => void conferir()}>
                  {operacao === 'conferir' ? 'Conferindo...' : 'Conferir DOF provisória'}
                </button>
                <MotivoBloqueio id="motivo-conferir-dof"
                  motivo={!confirmou && !ocupado && !bloqueado ? 'Marque a revisão acima para conferir.' : null} />
              </div>
              {podeEmitir && resumo && <div className="acoes">
                <button type="button" className="secundario" disabled={!confirmou || ocupado || bloqueado || modeloSemAprovacao}
                  aria-describedby={motivoEmitirAgora ? 'motivo-emitir-agora-dof' : undefined}
                  onClick={() => void emitirAgora()}>{operacao === 'emitir' ? 'Emitindo...' : 'Emitir agora'}</button>
                <MotivoBloqueio id="motivo-emitir-agora-dof" motivo={motivoEmitirAgora} />
              </div>}
            </>
          )}
        </div>
      )}
    </section>
  );
}
