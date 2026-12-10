import type { SituacaoSincronizacao } from '@sisdoc/contratos';
import { useCallback, useState, type JSX } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { useConfirmacao, type OpcoesConfirmacao } from '../compartilhado/dialogo-confirmacao';
import { EstadoConteudo, RECORRER_ADMIN } from '../compartilhado/estado-conteudo';
import { api, ErroApi } from '../infraestrutura/api';
import { useConsultaSincronizacao, useSituacaoSincronizacao } from './atualizacao/consulta-sincronizacao';
import { PainelAtualizacao, type TipoAtualizacao } from './atualizacao/painel-atualizacao';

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
  // eslint-disable-next-line no-control-regex -- o caractere U+0008 literal vem da versão original; trocá-lo por \b passaria a traduzir textos que hoje aparecem sem tradução (refatoração R3 sem mudança de comportamento)
  [/à API externa/g, 'ao sistema de origem'],
  // eslint-disable-next-line no-control-regex -- o caractere U+0008 literal vem da versão original; trocá-lo por \b passaria a traduzir textos que hoje aparecem sem tradução (refatoração R3 sem mudança de comportamento)
  [/da API externa/g, 'do sistema de origem'],
  // eslint-disable-next-line no-control-regex -- o caractere U+0008 literal vem da versão original; trocá-lo por \b passaria a traduzir textos que hoje aparecem sem tradução (refatoração R3 sem mudança de comportamento)
  [/A API externa/g, 'O sistema de origem'],
  // eslint-disable-next-line no-control-regex -- o caractere U+0008 literal vem da versão original; trocá-lo por \b passaria a traduzir textos que hoje aparecem sem tradução (refatoração R3 sem mudança de comportamento)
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

// Estado discreto no cabeçalho, sem ocupar espaço na área de trabalho.
export function EstadoSincronizacao(): JSX.Element {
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
export function AvisoSincronizacao(): JSX.Element | null {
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

function resultadoTraduzido(situacao: SituacaoSincronizacao): string {
  return situacao.ultimoResultado ? textoAtualizacao(situacao.ultimoResultado) : '—';
}

/** Ação com efeito no cadastro: confirmação no diálogo único, com o resumo (FR-031). */
function confirmacaoDaAtualizacao(tipo: TipoAtualizacao, situacao: SituacaoSincronizacao): OpcoesConfirmacao {
  const completa = tipo === 'completa';
  return {
    titulo: completa ? 'Atualizar e conferir ausências' : 'Atualizar agora',
    rotuloAcao: completa ? 'Atualizar e conferir ausências' : 'Atualizar agora',
    descricao: completa
      ? 'Lê todas as páginas do sistema de origem. Registros do cadastro ausentes na origem viram ocorrência para conferir; nada é apagado.'
      : 'Traz do sistema de origem as alterações desde a última atualização. Com mudanças, vira uma importação que pode ser desfeita.',
    resumo: [
      ['Última atualização concluída', dataTabela(situacao.ultimoSucessoEm)],
      ['Resultado anterior', resultadoTraduzido(situacao)],
      ['Próxima prevista', dataTabela(situacao.proximoPrevistoEm)],
    ],
  };
}

type PropsSincronizacao = {
  csrf: string;
  onErro: (erro: unknown) => void;
  onMensagem: (mensagem: string) => void;
};

/** Cartão da atualização automática para o administrador: agenda, último resultado, falhas e atualização manual. */
export function SincronizacaoAdmin({ csrf, onErro, onMensagem }: PropsSincronizacao): JSX.Element {
  const [versao, setVersao] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const { situacao, falhou } = useConsultaSincronizacao(versao);
  const atualizar = useCallback(() => setVersao((atual) => atual + 1), []);
  const confirmar = useConfirmacao();

  const iniciar = async (tipo: TipoAtualizacao): Promise<void> => {
    if (!situacao) return;
    if (!(await confirmar(confirmacaoDaAtualizacao(tipo, situacao)))) return;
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
        <PainelAtualizacao
          situacao={situacao}
          enviando={enviando}
          resultadoTraduzido={resultadoTraduzido(situacao)}
          onIniciar={(tipo) => void iniciar(tipo)}
          onAtualizar={atualizar}
        />
      )}
    </section>
  );
}
