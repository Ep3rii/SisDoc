import type { SituacaoSincronizacao } from '@sisdoc/contratos';
import { useCallback, useEffect, useState } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { api } from '../infraestrutura/api';

/** Situação do pull; `falhou` indica que a última consulta não respondeu (sem dado anterior válido). */
function useConsultaSincronizacao(versao = 0): { situacao: SituacaoSincronizacao | null; falhou: boolean } {
  const [situacao, setSituacao] = useState<SituacaoSincronizacao | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let ativa = true;
    setFalhou(false);
    api.situacaoSincronizacao().then((resultado) => {
      if (ativa) setSituacao(resultado);
    }).catch(() => { if (ativa) setFalhou(true); });
    return () => { ativa = false; };
  }, [versao]);
  return { situacao, falhou };
}

function useSituacaoSincronizacao(versao = 0): SituacaoSincronizacao | null {
  return useConsultaSincronizacao(versao).situacao;
}

function agenda(situacao: SituacaoSincronizacao): string {
  if (situacao.horarios) return `nos horários ${situacao.horarios.join(', ')}`;
  const minutos = situacao.intervaloMinutos ?? 0;
  return minutos % 60 === 0 ? `a cada ${minutos / 60} h` : `a cada ${minutos} min`;
}

// Estado discreto no cabeçalho, sem ocupar espaço na área de trabalho.
export function EstadoSincronizacao() {
  const situacao = useSituacaoSincronizacao();
  let texto = 'Consulta local; situação do pull da API desconhecida.';
  let emAtencao = true;
  if (situacao && !situacao.configurada) {
    texto = 'Consulta local; pull da API não configurado (dados chegam por importação de arquivo).';
    emAtencao = false;
  } else if (situacao?.ultimoSucessoEm) {
    texto = `Consulta local; último pull da API em ${dataTabela(situacao.ultimoSucessoEm)}.`;
    emAtencao = situacao.avisoAtraso || situacao.suspensoAte !== null;
  } else if (situacao) {
    texto = 'Consulta local; nenhum pull da API concluído.';
  }
  return <span className="estado-fonte" role="status" tabIndex={0} title={texto} aria-label={texto}>
    <span className={`ponto-status${emAtencao ? ' atencao' : ''}`} aria-hidden="true" />
  </span>;
}

// Aviso informativo: só com atraso (> 2× o intervalo) ou pull suspenso; nunca bloqueia o trabalho.
export function AvisoSincronizacao() {
  const situacao = useSituacaoSincronizacao();
  if (!situacao || !situacao.configurada || (!situacao.avisoAtraso && !situacao.suspensoAte)) return null;
  return (
    <p className="aviso atraso situacao-sincronizacao" role="status">
      {situacao.ultimoSucessoEm
        ? `Último pull da API concluído em ${dataTabela(situacao.ultimoSucessoEm)}. `
        : 'Nenhum pull da API foi concluído ainda. '}
      {situacao.avisoAtraso && 'Os dados podem estar desatualizados. '}
      {situacao.suspensoAte && 'O pull está suspenso após falhas seguidas. '}
      O trabalho pode continuar; confira os dados funcionais antes de emitir.
    </p>
  );
}

/** Cartão do pull para o administrador: agenda, último resultado, falhas e pull manual. */
export function SincronizacaoAdmin({ csrf, onErro, onMensagem }: {
  csrf: string;
  onErro: (erro: unknown) => void;
  onMensagem: (mensagem: string) => void;
}) {
  const [versao, setVersao] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const { situacao, falhou } = useConsultaSincronizacao(versao);
  const atualizar = useCallback(() => setVersao((atual) => atual + 1), []);

  const iniciar = async (tipo: 'completa' | 'incremental') => {
    const texto = tipo === 'completa'
      ? 'Fazer um pull COMPLETO agora? Todas as páginas da API serão lidas; registros ausentes viram ocorrência para conferência, nada é apagado.'
      : 'Fazer um pull INCREMENTAL agora, com as alterações desde o último pull?';
    if (!window.confirm(texto)) return;
    setEnviando(true);
    try {
      await api.iniciarSincronizacao(csrf, tipo);
      onMensagem(`Pull ${tipo} iniciado. Atualize para ver o resultado; as mudanças aparecem em Importação › Cargas.`);
      atualizar();
    } catch (erro) {
      onErro(erro);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section aria-labelledby="sincronizacao-titulo">
      <h2 id="sincronizacao-titulo">Pull da API externa</h2>
      <p>O pull traz as alterações da API externa para a importação única. Cada pull com mudanças vira uma carga
        (canal API) em Importação › Cargas, com relatório e desfazer. Pull sem mudanças não grava carga.</p>
      {!situacao && falhou && <>
        <p className="aviso erro" role="alert">Não foi possível consultar a situação do pull. A importação por arquivo continua funcionando.</p>
        <button type="button" className="secundario" onClick={atualizar}>Tentar novamente</button>
      </>}
      {!situacao ? (!falhou && <p role="status">Carregando situação...</p>) : (
        <div className="painel">
          {!situacao.configurada ? (
            <p className="aviso atraso" id="aviso-pull-nao-configurado">O pull não está configurado. Preencha o bloco <code>sincronizacao</code> da configuração
              externa e reinicie o serviço. A importação por arquivo continua funcionando.</p>
          ) : (
            <dl>
              <dt>Agenda</dt><dd>Pull incremental {agenda(situacao)}</dd>
              <dt>Próximo previsto</dt><dd>{dataTabela(situacao.proximoPrevistoEm)}</dd>
              <dt>Último pull concluído</dt><dd>{dataTabela(situacao.ultimoSucessoEm)}
                {situacao.avisoAtraso && <span className="etiqueta"> · atrasado</span>}</dd>
              <dt>Última tentativa</dt><dd>{dataTabela(situacao.ultimaTentativaEm)}
                {situacao.emAndamento && <span className="etiqueta"> · em andamento</span>}</dd>
              <dt>Resultado</dt><dd>{situacao.ultimoResultado ?? '—'}</dd>
              <dt>Falhas seguidas</dt><dd>{situacao.falhasConsecutivas}
                {situacao.suspensoAte && <span className="etiqueta"> · suspenso até {dataTabela(situacao.suspensoAte)}</span>}</dd>
            </dl>
          )}
          <div className="acoes">
            <button type="button" disabled={enviando || !situacao.configurada || situacao.emAndamento}
              aria-describedby={!situacao.configurada ? 'aviso-pull-nao-configurado' : undefined}
              onClick={() => void iniciar('incremental')}>Pull incremental agora</button>
            <button type="button" className="secundario" disabled={enviando || !situacao.configurada || situacao.emAndamento}
              aria-describedby={!situacao.configurada ? 'aviso-pull-nao-configurado' : undefined}
              onClick={() => void iniciar('completa')}>Pull completo agora</button>
            <button type="button" className="secundario" onClick={atualizar}>Atualizar</button>
          </div>
        </div>
      )}
    </section>
  );
}
