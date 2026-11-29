import type { PaginaAuditoria } from '@sisdoc/contratos';
import { useEffect, useState } from 'react';
import { dataTabela } from '../compartilhado/datas-tabela';
import { EstadoConteudo, falhaDaLista, RECORRER_ADMIN } from '../compartilhado/estado-conteudo';
import { FiltrosLista, useFiltroLista } from '../compartilhado/filtros-lista';
import { Paginacao, usePaginacaoCursor } from '../compartilhado/paginacao';
import { api } from '../infraestrutura/api';

export function Auditoria({ onErro }: { onErro: (erro: unknown) => void }) {
  const [pagina, setPagina] = useState<PaginaAuditoria | null>(null);
  const paginacao = usePaginacaoCursor();
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);
  const filtro = useFiltroLista(pagina?.itens ?? [], (item) =>
    `${dataTabela(item.em)} ${item.acao} ${item.entidade} ${item.entidadeId ?? ''} ${item.usuarioId ?? ''}`);
  const { cursor } = paginacao;
  useEffect(() => {
    let ativa = true;
    setPagina(null);
    setFalha(null);
    api.auditoria(cursor).then((resultado) => {
      if (ativa) setPagina(resultado);
    }).catch((erro: unknown) => {
      if (ativa) setFalha(falhaDaLista(erro, onErro));
    });
    return () => { ativa = false; };
  }, [cursor, versao, onErro]);
  const atualizar = () => setVersao((atual) => atual + 1);
  return (
    <section aria-labelledby="auditoria-titulo">
      <h2 id="auditoria-titulo">Auditoria</h2>
      <p>Eventos apresentados com dados minimizados.</p>
      {falha !== null ? <EstadoConteudo tipo="erro" titulo="Não foi possível carregar a auditoria." detalhe={falha}
        recorrer={RECORRER_ADMIN} onTentarDeNovo={atualizar} />
        : !pagina ? <EstadoConteudo tipo="carregando" texto="Carregando auditoria..." /> : (
          <>
            <FiltrosLista filtro={filtro} onAtualizar={atualizar} />
            {pagina.itens.length === 0 ? <EstadoConteudo tipo="vazio" texto="Nenhum evento de auditoria nesta página."
              proximo="Os eventos aparecem aqui conforme as ações forem registradas." /> : (
              <div className="tabela" role="region" aria-label="Eventos de auditoria" tabIndex={0}>
                <table>
                  <thead><tr><th scope="col">Data e hora</th><th scope="col">Ação</th><th scope="col">Entidade</th><th scope="col">Alvo administrativo</th><th scope="col">Identificador do usuário</th></tr></thead>
                  <tbody>
                    {filtro.itens.map((evento) => (
                      <tr key={evento.id}>
                        <td>{dataTabela(evento.em)}</td><td>{evento.acao}</td><td>{evento.entidade}</td><td>{evento.entidadeId ?? '—'}</td>
                        <td>{evento.usuarioId ?? 'Não identificado'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Paginacao rotulo="Páginas da auditoria" indice={paginacao.indice} tamanho={25} quantidade={pagina.itens.length}
              temProxima={Boolean(pagina.proximoCursor)} onAnterior={paginacao.voltar}
              onProxima={() => { if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor); }} />
          </>
        )}
    </section>
  );
}
