import type { JSX } from 'react';
import type { Rota } from '../../aplicacao/rotas';
import { DadosDe } from '../../compartilhado/dados-de';
import { EstadoConteudo } from '../../compartilhado/estado-conteudo';
import { Paginacao } from '../../compartilhado/paginacao';
import { TabelaResultados } from './tabela-resultados';
import type { BuscaServidores } from './use-busca-servidores';

type PropsResultados = {
  busca: BuscaServidores;
  trocarContexto: (acao: () => void) => void;
  onLimpar: () => void;
  onRota: (rota: Rota, modo: 'push' | 'replace') => void;
};

/** Erro, carregando ou a página de resultados com a paginação (a troca de página protege a edição). */
export function ResultadosBusca({ busca, trocarContexto, onLimpar, onRota }: PropsResultados): JSX.Element {
  const { falha, pagina, lidoEm, paginacao, tituloResultados, recarregar } = busca;
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível buscar os servidores."
        detalhe={falha}
        onTentarDeNovo={() => {
          onLimpar();
          recarregar();
        }}
      />
    );
  if (!pagina) return <EstadoConteudo tipo="carregando" texto="Buscando servidores..." />;
  return (
    <>
      <div className="ficha-cabecalho">
        <h3 ref={tituloResultados} tabIndex={-1}>
          Resultados
        </h3>
        {lidoEm && <DadosDe momento={lidoEm} />}
      </div>
      <div className="acoes">
        <button type="button" className="secundario" onClick={recarregar}>
          Atualizar resultados
        </button>
      </div>
      {pagina.itens.length === 0 ? (
        <EstadoConteudo
          tipo="vazio"
          texto="Nenhum vínculo encontrado para este termo."
          proximo="Confira o termo ou busque por CPF ou matrícula."
        />
      ) : (
        <TabelaResultados itens={pagina.itens} trocarContexto={trocarContexto} onLimpar={onLimpar} onRota={onRota} />
      )}
      {(pagina.itens.length > 0 || paginacao.indice > 0) && (
        <Paginacao
          rotulo="Páginas de resultados"
          indice={paginacao.indice}
          tamanho={50}
          quantidade={pagina.itens.length}
          temProxima={Boolean(pagina.proximoCursor)}
          onAnterior={() => trocarContexto(() => paginacao.voltar())}
          onProxima={() =>
            trocarContexto(() => {
              if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor);
            })
          }
        />
      )}
    </>
  );
}
