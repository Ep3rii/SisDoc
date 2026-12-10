import type { ItemEmissao } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { EstadoConteudo } from '../../compartilhado/estado-conteudo';
import { Paginacao } from '../../compartilhado/paginacao';
import { rotuloTipo } from '../../revisao/comum';
import { rotuloPdf } from '../emissao';
import { MenuAcoesEmissao } from './menu-acoes-emitidos';
import { situacaoDe } from './resumos-emitidos';
import type { AcoesEmitidos } from './use-acoes-emitidos';
import type { BuscaEmitidos } from './use-busca-emitidos';

type PropsLinha = {
  item: ItemEmissao;
  busca: BuscaEmitidos;
  acoes: AcoesEmitidos;
};

/** Ações do menu "Mais ações", pelas flags da linha. */
function ConteudoMenuEmissao({ item, acoes }: Omit<PropsLinha, 'busca'>): JSX.Element {
  return (
    <div id={`menu-acoes-${item.emissaoId}`}>
      {item.podeCopiar && (
        <button type="button" className="secundario" onClick={() => void acoes.copiar(item)}>
          Copiar como rascunho
        </button>
      )}
      {item.podeCancelar && item.status === 'emitido' && (
        <button type="button" className="secundario" onClick={() => void acoes.cancelar(item)}>
          Cancelar emissão…
        </button>
      )}
      {item.podeExcluir && (
        <button type="button" className="perigo" onClick={() => acoes.iniciarExclusao(item)}>
          Excluir…
        </button>
      )}
    </div>
  );
}

function AcoesLinhaEmissao({ item, busca, acoes }: PropsLinha): JSX.Element {
  const { menu, setMenu } = busca;
  const temMenu = !item.exclusaoEmAndamento && (item.podeCopiar || item.podeCancelar || item.podeExcluir);
  const aberto = menu?.id === item.emissaoId;
  const idMenu = `menu-acoes-${item.emissaoId}`;
  return (
    <div className="acoes-linha">
      {item.podeBaixar && (
        <button type="button" className="secundario" disabled={acoes.ocupado} onClick={() => void acoes.baixar(item)}>
          Baixar PDF<span className="sr-only"> da emissão {item.numero}</span>
        </button>
      )}
      {temMenu && (
        <button
          type="button"
          className="secundario"
          aria-expanded={aberto}
          aria-controls={aberto ? idMenu : undefined}
          disabled={acoes.ocupado}
          onClick={(evento) => {
            const ancora = evento.currentTarget;
            setMenu((atual) => (atual?.id === item.emissaoId ? null : { id: item.emissaoId, ancora }));
          }}
        >
          Mais ações<span className="sr-only"> da emissão {item.numero}</span>
        </button>
      )}
      {aberto && menu && (
        <MenuAcoesEmissao ancora={menu.ancora} rotulo={`Ações da emissão ${item.numero}`} onFechar={acoes.fecharMenu}>
          <ConteudoMenuEmissao item={item} acoes={acoes} />
        </MenuAcoesEmissao>
      )}
    </div>
  );
}

function LinhaEmissao(props: PropsLinha): JSX.Element {
  const { item } = props;
  return (
    <tr>
      <td>{rotuloTipo(item.tipo)}</td>
      <td>{item.numero}</td>
      <td className="celula-servidor">
        <span className="servidor-linha">
          <span className="servidor-nome" title={item.nome ?? undefined}>
            {item.nome ?? '—'}
          </span>
          {item.matricula && <span className="servidor-matricula">{` · ${item.matricula}`}</span>}
        </span>
      </td>
      <td>{dataTabela(item.emitidoEm)}</td>
      <td>{situacaoDe(item)}</td>
      <td>{item.exclusaoEmAndamento ? '—' : rotuloPdf(item)}</td>
      <td>
        <AcoesLinhaEmissao {...props} />
      </td>
    </tr>
  );
}

function TabelaEmitidos({ linhas, busca, acoes }: Omit<PropsLinha, 'item'> & { linhas: ItemEmissao[] }): JSX.Element {
  return (
    <div className="tabela tabela-emitidos" role="region" aria-label="Documentos emitidos encontrados" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">Tipo</th>
            <th scope="col">Número</th>
            <th scope="col">Servidor</th>
            <th scope="col">Emitida em</th>
            <th scope="col">Situação</th>
            <th scope="col">PDF</th>
            <th scope="col">Ações</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((item) => (
            <LinhaEmissao key={item.emissaoId} item={item} busca={busca} acoes={acoes} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Resultado da busca: a falha, o carregamento ou a página (vazia ou a tabela) com a paginação por cursor. */
export function ResultadoEmitidos({
  busca,
  acoes,
  podeTodos,
  onLimpar,
}: Omit<PropsLinha, 'item'> & { podeTodos: boolean; onLimpar: () => void }): JSX.Element {
  const { falha, dados, aplicada, paginacao } = busca;
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar Documentos emitidos."
        detalhe={falha.texto}
        onTentarDeNovo={() => {
          onLimpar();
          if (falha.conflito && paginacao.pilha.length > 1) paginacao.reiniciar();
          else busca.setVersao((atual) => atual + 1);
        }}
      />
    );
  if (!dados) return <EstadoConteudo tipo="carregando" texto="Carregando documentos emitidos..." />;
  const linhas = dados.itens;
  return (
    <>
      {linhas.length === 0 ? (
        <EstadoConteudo
          tipo="vazio"
          texto={
            aplicada.escopo === 'proprio' && !aplicada.numero && !aplicada.q && !aplicada.de && !aplicada.ate
              ? 'Você ainda não tem emissões nesta lista.'
              : 'Nenhuma emissão encontrada com estes filtros.'
          }
          proximo={
            podeTodos
              ? 'Busque por número, nome, CPF, matrícula ou período para ver todas as emissões.'
              : 'Confira o número, o termo ou o período e busque de novo.'
          }
        />
      ) : (
        <TabelaEmitidos linhas={linhas} busca={busca} acoes={acoes} />
      )}
      <Paginacao
        rotulo="Páginas de documentos emitidos"
        indice={paginacao.indice}
        tamanho={25}
        quantidade={linhas.length}
        temProxima={Boolean(dados.proximoCursor)}
        onAnterior={paginacao.voltar}
        onProxima={() => {
          if (dados.proximoCursor) paginacao.avancar(dados.proximoCursor);
        }}
      />
    </>
  );
}
