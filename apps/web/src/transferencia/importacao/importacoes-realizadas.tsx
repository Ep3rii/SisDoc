import type { CargaResumo } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { useConfirmacao } from '../../compartilhado/dialogo-confirmacao';
import { EstadoConteudo, RECORRER_ADMIN } from '../../compartilhado/estado-conteudo';
import { Paginacao } from '../../compartilhado/paginacao';
import { nomeModo, nomesCanal, nomesSituacao } from './nomes-importacao';
import { Ocorrencias } from './relatorio-importacao';
import {
  useImportacoesRealizadas,
  type ImportacoesRealizadas,
  type PropsRealizadas,
} from './use-importacoes-realizadas';

export function Realizadas(props: PropsRealizadas): JSX.Element {
  const confirmar = useConfirmacao();
  const realizadas = useImportacoesRealizadas(props, confirmar);
  const { pagina, paginacao, falha, detalhe } = realizadas;
  // A falha não pode esconder a nova tentativa: o alerta vem sempre com "Tentar de novo" (FR-030).
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar as importações."
        detalhe={falha}
        recorrer={RECORRER_ADMIN}
        onTentarDeNovo={props.onAlterada}
      />
    );
  if (!pagina) return <EstadoConteudo tipo="carregando" texto="Carregando importações..." />;
  return (
    <>
      <div className="acoes">
        <button type="button" ref={realizadas.atualizarLista} className="secundario" onClick={props.onAlterada}>
          Atualizar lista
        </button>
      </div>
      {pagina.itens.length === 0 ? (
        <EstadoConteudo
          tipo="vazio"
          texto="Nenhuma importação registrada."
          proximo="As importações gravadas por arquivo ou pela atualização automática aparecem aqui."
        />
      ) : (
        <TabelaImportacoes itens={pagina.itens} realizadas={realizadas} />
      )}
      {(pagina.itens.length > 0 || paginacao.indice > 0) && (
        <Paginacao
          rotulo="Páginas de importações"
          indice={paginacao.indice}
          tamanho={20}
          quantidade={pagina.itens.length}
          temProxima={Boolean(pagina.proximoCursor)}
          onAnterior={paginacao.voltar}
          onProxima={() => {
            if (pagina.proximoCursor) paginacao.avancar(pagina.proximoCursor);
          }}
        />
      )}
      {detalhe && (
        <div className="painel">
          <h3>Ocorrências da importação {detalhe.id.slice(0, 8)}</h3>
          {detalhe.itens.length === 0 ? (
            <p>Nenhuma ocorrência.</p>
          ) : (
            <Ocorrencias itens={detalhe.itens} canal={detalhe.canal} />
          )}
        </div>
      )}
    </>
  );
}

type PropsTabela = { itens: CargaResumo[]; realizadas: ImportacoesRealizadas };

function TabelaImportacoes({ itens, realizadas }: PropsTabela): JSX.Element {
  return (
    <div className="tabela" ref={realizadas.tabela} role="region" aria-label="Importações realizadas" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">Início</th>
            <th scope="col">Canal</th>
            <th scope="col">Modo</th>
            <th scope="col">Situação</th>
            <th scope="col">Responsável</th>
            <th scope="col">Ações</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((carga) => (
            <LinhaImportacao key={carga.id} carga={carga} realizadas={realizadas} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LinhaImportacao({
  carga,
  realizadas,
}: {
  carga: CargaResumo;
  realizadas: ImportacoesRealizadas;
}): JSX.Element {
  return (
    <tr>
      <td>{dataTabela(carga.iniciadaEm)}</td>
      <td>{nomesCanal[carga.canal]}</td>
      <td>{nomeModo(carga.modo, carga.canal)}</td>
      <td>
        {nomesSituacao[carga.situacao]}
        {carga.desfeitaEm && ` em ${dataTabela(carga.desfeitaEm)}`}
      </td>
      <td>{carga.usuario}</td>
      <td className="acoes">
        <button
          type="button"
          className="secundario"
          onClick={() => void realizadas.verOcorrencias(carga.id, carga.canal)}
        >
          Ocorrências
        </button>
        {carga.podeDesfazer && (
          <button
            type="button"
            className="secundario"
            disabled={realizadas.ocupado}
            onClick={() => void realizadas.desfazer(carga)}
          >
            Desfazer
          </button>
        )}
      </td>
    </tr>
  );
}
