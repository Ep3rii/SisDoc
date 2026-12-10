import type { PainelAdmin as DadosPainel } from '@sisdoc/contratos';
import { useCallback, useEffect, useState, type JSX, type ReactNode } from 'react';
import type { Rota } from '../aplicacao/rotas';
import { dataTabela } from '../compartilhado/datas-tabela';
import { EstadoConteudo, falhaDaLista, RECORRER_ADMIN } from '../compartilhado/estado-conteudo';
import { api } from '../infraestrutura/api';

const SITUACOES_CARGA: Record<NonNullable<DadosPainel['ultimaCarga']>['situacao'], string> = {
  validada: 'Em gravação',
  gravada: 'Gravada',
  falhou: 'Falhou',
  desfeita: 'Desfeita',
};
const SITUACOES_ATUALIZACAO: Record<DadosPainel['atualizacaoAutomatica']['situacao'], string> = {
  nao_configurada: 'Não configurada',
  suspensa: 'Suspensa depois de falhas seguidas',
  com_falha: 'Com falha na última tentativa',
  atrasada: 'Atrasada',
  em_dia: 'Em dia',
};
const plural = (quantidade: number, singular: string, varios: string): string =>
  `${quantidade} ${quantidade === 1 ? singular : varios}`;

type Ir = (rota: Rota) => void;

export type PainelAdminCarregado = {
  dados: DadosPainel | null;
  falha: string | null;
  tentarDeNovo: () => void;
};

/** Relê ao entrar, ao focar a janela e depois de uma alteração (`sisdoc:alteracao`), sem polling. */
function usePainelAdmin(onErro: (erro: unknown) => void): PainelAdminCarregado {
  const [dados, setDados] = useState<DadosPainel | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const tentarDeNovo = useCallback(() => {
    setFalha(null);
    setDados(null);
    setVersao((atual) => atual + 1);
  }, []);

  useEffect(() => {
    let ativo = true;
    let sequencia = 0;
    const atualizar = (): void => {
      const pedido = ++sequencia;
      api
        .painelAdmin()
        .then((resultado) => {
          if (!ativo || pedido !== sequencia) return;
          setDados(resultado);
          setFalha(null);
        })
        .catch((erro: unknown) => {
          if (ativo && pedido === sequencia) setFalha(falhaDaLista(erro, onErro));
        });
    };
    atualizar();
    window.addEventListener('focus', atualizar);
    window.addEventListener('sisdoc:alteracao', atualizar);
    return () => {
      ativo = false;
      window.removeEventListener('focus', atualizar);
      window.removeEventListener('sisdoc:alteracao', atualizar);
    };
  }, [versao, onErro]);
  return { dados, falha, tentarDeNovo };
}

/** Cartão do painel: título, conteúdo e, quando há para onde ir, o botão de ação. */
function CartaoPainel({
  titulo,
  acao,
  children,
}: {
  titulo: string;
  acao?: { texto: string; onClick: () => void };
  children: ReactNode;
}): JSX.Element {
  return (
    <li className="cartao-pendencia">
      <h4>{titulo}</h4>
      {children}
      {acao && (
        <div className="acoes-cartao">
          <button type="button" className="secundario" onClick={acao.onClick}>
            {acao.texto}
          </button>
        </div>
      )}
    </li>
  );
}

function CartaoUltimaImportacao({ carga, onIr }: { carga: DadosPainel['ultimaCarga']; onIr: Ir }): JSX.Element {
  return (
    <CartaoPainel
      titulo="Última importação"
      acao={{ texto: 'Ver importações realizadas', onClick: () => onIr({ tela: 'importacoes' }) }}
    >
      {carga ? (
        <>
          <p className="numero-cartao">{SITUACOES_CARGA[carga.situacao]}</p>
          <p>
            {carga.canal === 'api' ? 'Atualização automática' : 'Planilhas'} · {dataTabela(carga.em)}
          </p>
          <p>
            {carga.ocorrencias === 0
              ? 'Nenhum problema para conferir'
              : plural(carga.ocorrencias, 'problema para conferir', 'problemas para conferir')}
          </p>
        </>
      ) : (
        <p className="vazio-cartao">Nenhuma importação registrada.</p>
      )}
    </CartaoPainel>
  );
}

function CartoesPainel({ dados, onIr }: { dados: DadosPainel; onIr: Ir }): JSX.Element {
  const atualizacao = dados.atualizacaoAutomatica;
  return (
    <ul className="cartoes-pendencias">
      <CartaoUltimaImportacao carga={dados.ultimaCarga} onIr={onIr} />
      <CartaoPainel
        titulo="Atualização automática"
        acao={{ texto: 'Abrir atualização automática', onClick: () => onIr({ tela: 'atualizacao' }) }}
      >
        <p className="numero-cartao">{SITUACOES_ATUALIZACAO[atualizacao.situacao]}</p>
        <p>
          {atualizacao.proximaEm
            ? `Próxima: ${dataTabela(atualizacao.proximaEm)}`
            : atualizacao.configurada
              ? 'Próxima ainda não agendada'
              : 'Sem agenda: a configuração do serviço não tem o pull.'}
        </p>
      </CartaoPainel>
      <CartaoPainel
        titulo="Usuários bloqueados"
        acao={{ texto: 'Abrir usuários', onClick: () => onIr({ tela: 'usuarios' }) }}
      >
        <p className="numero-cartao">{dados.usuariosBloqueados}</p>
        <p>
          {dados.usuariosBloqueados === 0
            ? 'Nenhum bloqueio por tentativas de senha.'
            : 'Bloqueio temporário por tentativas de senha.'}
        </p>
      </CartaoPainel>
      <CartaoPainel titulo="Exclusões de documentos">
        <p className="numero-cartao">{plural(dados.exclusoes.pendentes, 'pendente', 'pendentes')}</p>
        <p>
          {dados.exclusoes.comFalha === 0
            ? 'Nenhuma com falha.'
            : `${dados.exclusoes.comFalha} com falha: nova tentativa automática.`}
        </p>
      </CartaoPainel>
    </ul>
  );
}

/**
 * Painel do admin no Início (fatia 8; US5 cena 3; FR-023; contracts/pendencias.md §3): última importação com os
 * problemas para conferir, atualização automática, usuários bloqueados e exclusões pendentes ou com falha. Só
 * contagens, datas e situações; o admin não vê filas de documento. Relê ao entrar, ao focar a janela e depois de
 * uma alteração (`sisdoc:alteracao`), sem polling.
 */
export function PainelAdmin({ onIr, onErro }: { onIr: Ir; onErro: (erro: unknown) => void }): JSX.Element {
  const { dados, falha, tentarDeNovo } = usePainelAdmin(onErro);
  return (
    <section className="painel-admin" aria-labelledby="painel-admin-titulo">
      <h3 id="painel-admin-titulo">Painel do administrador</h3>
      {falha !== null && !dados ? (
        <EstadoConteudo
          tipo="erro"
          titulo="Não foi possível carregar o painel."
          detalhe={falha}
          recorrer={RECORRER_ADMIN}
          onTentarDeNovo={tentarDeNovo}
        />
      ) : !dados ? (
        <EstadoConteudo tipo="carregando" texto="Carregando o painel..." />
      ) : (
        <CartoesPainel dados={dados} onIr={onIr} />
      )}
    </section>
  );
}
