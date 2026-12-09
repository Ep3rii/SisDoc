import type { PainelAdmin as DadosPainel } from '@sisdoc/contratos';
import { useCallback, useEffect, useState } from 'react';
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
const plural = (quantidade: number, singular: string, varios: string) =>
  `${quantidade} ${quantidade === 1 ? singular : varios}`;

/**
 * Painel do admin no Início (fatia 8; US5 cena 3; FR-023; contracts/pendencias.md §3): última importação com os
 * problemas para conferir, atualização automática, usuários bloqueados e exclusões pendentes ou com falha. Só
 * contagens, datas e situações; o admin não vê filas de documento. Relê ao entrar, ao focar a janela e depois de
 * uma alteração (`sisdoc:alteracao`), sem polling.
 */
export function PainelAdmin({ onIr, onErro }: { onIr: (rota: Rota) => void; onErro: (erro: unknown) => void }) {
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
    const atualizar = () => {
      const pedido = ++sequencia;
      api
        .painelAdmin()
        .then((resultado) => {
          if (ativo && pedido === sequencia) {
            setDados(resultado);
            setFalha(null);
          }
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
        <ul className="cartoes-pendencias">
          <li className="cartao-pendencia">
            <h4>Última importação</h4>
            {dados.ultimaCarga ? (
              <>
                <p className="numero-cartao">{SITUACOES_CARGA[dados.ultimaCarga.situacao]}</p>
                <p>
                  {dados.ultimaCarga.canal === 'api' ? 'Atualização automática' : 'Planilhas'} ·{' '}
                  {dataTabela(dados.ultimaCarga.em)}
                </p>
                <p>
                  {dados.ultimaCarga.ocorrencias === 0
                    ? 'Nenhum problema para conferir'
                    : plural(dados.ultimaCarga.ocorrencias, 'problema para conferir', 'problemas para conferir')}
                </p>
              </>
            ) : (
              <p className="vazio-cartao">Nenhuma importação registrada.</p>
            )}
            <div className="acoes-cartao">
              <button type="button" className="secundario" onClick={() => onIr({ tela: 'importacoes' })}>
                Ver importações realizadas
              </button>
            </div>
          </li>
          <li className="cartao-pendencia">
            <h4>Atualização automática</h4>
            <p className="numero-cartao">{SITUACOES_ATUALIZACAO[dados.atualizacaoAutomatica.situacao]}</p>
            <p>
              {dados.atualizacaoAutomatica.proximaEm
                ? `Próxima: ${dataTabela(dados.atualizacaoAutomatica.proximaEm)}`
                : dados.atualizacaoAutomatica.configurada
                  ? 'Próxima ainda não agendada'
                  : 'Sem agenda: a configuração do serviço não tem o pull.'}
            </p>
            <div className="acoes-cartao">
              <button type="button" className="secundario" onClick={() => onIr({ tela: 'atualizacao' })}>
                Abrir atualização automática
              </button>
            </div>
          </li>
          <li className="cartao-pendencia">
            <h4>Usuários bloqueados</h4>
            <p className="numero-cartao">{dados.usuariosBloqueados}</p>
            <p>
              {dados.usuariosBloqueados === 0
                ? 'Nenhum bloqueio por tentativas de senha.'
                : 'Bloqueio temporário por tentativas de senha.'}
            </p>
            <div className="acoes-cartao">
              <button type="button" className="secundario" onClick={() => onIr({ tela: 'usuarios' })}>
                Abrir usuários
              </button>
            </div>
          </li>
          <li className="cartao-pendencia">
            <h4>Exclusões de documentos</h4>
            <p className="numero-cartao">{plural(dados.exclusoes.pendentes, 'pendente', 'pendentes')}</p>
            <p>
              {dados.exclusoes.comFalha === 0
                ? 'Nenhuma com falha.'
                : `${dados.exclusoes.comFalha} com falha: nova tentativa automática.`}
            </p>
          </li>
        </ul>
      )}
    </section>
  );
}
