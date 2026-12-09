import type { SituacaoSincronizacao } from '@sisdoc/contratos';
import { useCallback, useEffect, useState } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { useConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { EstadoConteudo, RECORRER_ADMIN } from '../compartilhado/estado-conteudo';
import { MotivoBloqueio } from '../compartilhado/motivo-bloqueio';
import { api, ErroApi } from '../infraestrutura/api';

// Glossário (FR-033): "pull" e "sincronização" aparecem para o operador como "atualização automática".

/**
 * Textos que a API grava ou devolve com termos de sistema ("pull", "API externa", data ISO), traduzidos pelo
 * glossário antes de aparecer na tela. A API e a auditoria continuam com o texto técnico; resultados antigos já
 * gravados no banco também passam por aqui.
 */
const TRADUCOES: ReadonlyArray<readonly [RegExp, string | ((trecho: string) => string)]> = [
  [/^Pull incremental:/, 'Atualização só das alterações:'],
  [/^Pull complet[ao]:/, 'Atualização completa (conferir ausências):'],
  [/O pull da API externa não está configurado/g, 'A atualização automática não está configurada'],
  [/Já existe um pull em andamento/g, 'Já existe uma atualização em andamento'],
  [/O pull está suspenso/g, 'A atualização automática está suspensa'],
  [/o pull foi interrompido/g, 'a atualização foi interrompida'],
  [/em um pull/g, 'em uma atualização'],
  [/Falha ao gravar o pull/g, 'Falha ao gravar a atualização'],
  [/credencial da sincronização/g, 'credencial da atualização automática'],
  [/à API externa/g, 'ao sistema de origem'],
  [/da API externa/g, 'do sistema de origem'],
  [/A API externa/g, 'O sistema de origem'],
  [/a API externa/g, 'o sistema de origem'],
  [/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, (iso) => dataTabela(iso)],
];

/** Texto da API sobre a atualização automática, nos termos do glossário (FR-033). */
export function textoAtualizacao(texto: string): string {
  return TRADUCOES.reduce(
    (atual, [padrao, troca]) =>
      typeof troca === 'string' ? atual.replace(padrao, troca) : atual.replace(padrao, troca),
    texto,
  );
}

/** Situação da atualização automática; `falhou` indica que a última consulta não respondeu (sem dado anterior válido). */
function useConsultaSincronizacao(versao = 0): { situacao: SituacaoSincronizacao | null; falhou: boolean } {
  const [situacao, setSituacao] = useState<SituacaoSincronizacao | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let ativa = true;
    setFalhou(false);
    api
      .situacaoSincronizacao()
      .then((resultado) => {
        if (ativa) setSituacao(resultado);
      })
      .catch(() => {
        if (ativa) setFalhou(true);
      });
    return () => {
      ativa = false;
    };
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
  let texto = 'Consulta local; situação da atualização automática desconhecida.';
  let emAtencao = true;
  if (situacao && !situacao.configurada) {
    texto = 'Consulta local; atualização automática não configurada (os dados chegam por importação de arquivo).';
    emAtencao = false;
  } else if (situacao?.ultimoSucessoEm) {
    texto = `Consulta local; última atualização automática em ${dataTabela(situacao.ultimoSucessoEm)}.`;
    emAtencao = situacao.avisoAtraso || situacao.suspensoAte !== null;
  } else if (situacao) {
    texto = 'Consulta local; nenhuma atualização automática concluída.';
  }
  return (
    <span className="estado-fonte" role="status" tabIndex={0} title={texto} aria-label={texto}>
      <span className={`ponto-status${emAtencao ? ' atencao' : ''}`} aria-hidden="true" />
    </span>
  );
}

// Aviso informativo: só com atraso (> 2× o intervalo) ou atualização suspensa; nunca bloqueia o trabalho.
export function AvisoSincronizacao() {
  const situacao = useSituacaoSincronizacao();
  if (!situacao || !situacao.configurada || (!situacao.avisoAtraso && !situacao.suspensoAte)) return null;
  return (
    <p className="aviso atraso situacao-sincronizacao" role="status">
      {situacao.ultimoSucessoEm
        ? `Última atualização automática concluída em ${dataTabela(situacao.ultimoSucessoEm)}. `
        : 'Nenhuma atualização automática foi concluída ainda. '}
      {situacao.avisoAtraso && 'Os dados podem estar desatualizados. '}
      {situacao.suspensoAte && 'A atualização automática está suspensa após falhas seguidas. '}O trabalho pode
      continuar; confira os dados funcionais antes de emitir.
    </p>
  );
}

/** Cartão da atualização automática para o administrador: agenda, último resultado, falhas e atualização manual. */
export function SincronizacaoAdmin({
  csrf,
  onErro,
  onMensagem,
}: {
  csrf: string;
  onErro: (erro: unknown) => void;
  onMensagem: (mensagem: string) => void;
}) {
  const [versao, setVersao] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const { situacao, falhou } = useConsultaSincronizacao(versao);
  const atualizar = useCallback(() => setVersao((atual) => atual + 1), []);
  const confirmar = useConfirmacao();

  const iniciar = async (tipo: 'completa' | 'incremental') => {
    if (!situacao) return;
    const completa = tipo === 'completa';
    // Ação com efeito no cadastro: confirmação no diálogo único, com o resumo (FR-031).
    if (
      !(await confirmar({
        titulo: completa ? 'Atualizar e conferir ausências' : 'Atualizar agora',
        rotuloAcao: completa ? 'Atualizar e conferir ausências' : 'Atualizar agora',
        descricao: completa
          ? 'Lê todas as páginas do sistema de origem. Registros do cadastro ausentes na origem viram ocorrência para conferir; nada é apagado.'
          : 'Traz do sistema de origem as alterações desde a última atualização. Com mudanças, vira uma importação que pode ser desfeita.',
        resumo: [
          ['Última atualização concluída', dataTabela(situacao.ultimoSucessoEm)],
          ['Resultado anterior', situacao.ultimoResultado ? textoAtualizacao(situacao.ultimoResultado) : '—'],
          ['Próxima prevista', dataTabela(situacao.proximoPrevistoEm)],
        ],
      }))
    )
      return;
    setEnviando(true);
    try {
      await api.iniciarSincronizacao(csrf, tipo);
      onMensagem(
        'Atualização automática iniciada. Recarregue a situação para ver o resultado; as mudanças aparecem em Importação › Importações realizadas.',
      );
      atualizar();
    } catch (erro) {
      // Recusas conhecidas ("Já existe um pull em andamento"...) aparecem nos termos do glossário.
      onErro(erro instanceof ErroApi ? new ErroApi(erro.status, textoAtualizacao(erro.message)) : erro);
    } finally {
      setEnviando(false);
    }
  };

  /**
   * Motivo dos botões bloqueados, em texto ao lado deles (FR-032). Sem configuração, o aviso acima já explica;
   * com uma atualização em andamento, o motivo aparece junto dos botões; nada durante o envio.
   */
  const motivoAtualizar =
    !situacao?.configurada || enviando
      ? null
      : situacao.emAndamento
        ? 'Há uma atualização em andamento; aguarde e recarregue a situação.'
        : null;
  const descricaoAtualizar = !situacao
    ? undefined
    : !situacao.configurada
      ? 'aviso-pull-nao-configurado'
      : motivoAtualizar
        ? 'motivo-atualizar'
        : undefined;

  return (
    <section aria-labelledby="sincronizacao-titulo">
      <h2 id="sincronizacao-titulo">Atualização automática</h2>
      <p>
        A atualização automática traz as alterações do sistema de origem para o cadastro. Cada atualização com mudanças
        vira uma importação em Importação › Importações realizadas, com relatório e desfazer. Atualização sem mudanças
        não grava importação.
      </p>
      {!situacao ? (
        falhou ? (
          <EstadoConteudo
            tipo="erro"
            titulo="Não foi possível consultar a situação da atualização automática."
            perda="A importação por arquivo continua funcionando."
            recorrer={RECORRER_ADMIN}
            onTentarDeNovo={atualizar}
          />
        ) : (
          <EstadoConteudo tipo="carregando" texto="Carregando situação..." />
        )
      ) : (
        <div className="painel">
          {!situacao.configurada ? (
            <p className="aviso atraso" id="aviso-pull-nao-configurado">
              A atualização automática não está configurada. Preencha o bloco <code>sincronizacao</code> da configuração
              externa e reinicie o serviço. A importação por arquivo continua funcionando.
            </p>
          ) : (
            <dl>
              <dt>Agenda</dt>
              <dd>Atualização {agenda(situacao)}</dd>
              <dt>Próxima prevista</dt>
              <dd>{dataTabela(situacao.proximoPrevistoEm)}</dd>
              <dt>Última atualização concluída</dt>
              <dd>
                {dataTabela(situacao.ultimoSucessoEm)}
                {situacao.avisoAtraso && <span className="etiqueta"> · atrasada</span>}
              </dd>
              <dt>Última tentativa</dt>
              <dd>
                {dataTabela(situacao.ultimaTentativaEm)}
                {situacao.emAndamento && <span className="etiqueta"> · em andamento</span>}
              </dd>
              <dt>Resultado</dt>
              <dd>{situacao.ultimoResultado ? textoAtualizacao(situacao.ultimoResultado) : '—'}</dd>
              <dt>Falhas seguidas</dt>
              <dd>
                {situacao.falhasConsecutivas}
                {situacao.suspensoAte && (
                  <span className="etiqueta"> · suspensa até {dataTabela(situacao.suspensoAte)}</span>
                )}
              </dd>
            </dl>
          )}
          <div className="acoes">
            <button
              type="button"
              disabled={enviando || !situacao.configurada || situacao.emAndamento}
              aria-describedby={descricaoAtualizar}
              onClick={() => void iniciar('incremental')}
            >
              Atualizar agora
            </button>
            <button
              type="button"
              className="secundario"
              disabled={enviando || !situacao.configurada || situacao.emAndamento}
              aria-describedby={descricaoAtualizar}
              onClick={() => void iniciar('completa')}
            >
              Atualizar e conferir ausências
            </button>
            <MotivoBloqueio id="motivo-atualizar" motivo={motivoAtualizar} />
            <button type="button" className="secundario" onClick={atualizar}>
              Recarregar situação
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
