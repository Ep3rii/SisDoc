import type { PaginaAuditoria } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { EstadoConteudo, RECORRER_ADMIN } from '../../compartilhado/estado-conteudo';
import { Paginacao } from '../../compartilhado/paginacao';
import type { ConsultaAuditoria } from './use-consulta-auditoria';

/** Erro, carregando ou os eventos da página com a paginação. */
export function ResultadoAuditoria({ consulta }: { consulta: ConsultaAuditoria }): JSX.Element {
  const { falha, pagina, paginacao } = consulta;
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar a auditoria."
        detalhe={falha}
        recorrer={RECORRER_ADMIN}
        onTentarDeNovo={consulta.recarregar}
      />
    );
  if (!pagina) return <EstadoConteudo tipo="carregando" texto="Carregando auditoria..." />;
  return (
    <>
      {pagina.itens.length === 0 ? (
        <EstadoConteudo
          tipo="vazio"
          texto="Nenhum evento com estes filtros."
          proximo="Amplie o período ou tire um filtro e filtre de novo."
        />
      ) : (
        <TabelaEventosAuditoria itens={pagina.itens} />
      )}
      <Paginacao
        rotulo="Páginas da auditoria"
        indice={paginacao.indice}
        tamanho={25}
        quantidade={pagina.itens.length}
        temProxima={Boolean(pagina.proximoCursor)}
        onAnterior={paginacao.voltar}
        onProxima={() => {
          if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor);
        }}
      />
    </>
  );
}

function TabelaEventosAuditoria({ itens }: { itens: PaginaAuditoria['itens'] }): JSX.Element {
  return (
    <div className="tabela tabela-auditoria" role="region" aria-label="Eventos de auditoria" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">Data e hora</th>
            <th scope="col">Usuário</th>
            <th scope="col">Ação</th>
            <th scope="col">Alvo</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((evento) => (
            <tr key={evento.id}>
              <td className="nowrap">{dataTabela(evento.em)}</td>
              <td>
                {evento.usuarioNome ?? 'Não identificado'}
                {evento.usuarioMatricula && (
                  <>
                    {' '}
                    · <span className="nowrap">{evento.usuarioMatricula}</span>
                  </>
                )}
              </td>
              <td>{evento.frase}</td>
              <td>{evento.alvo?.rotulo ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
