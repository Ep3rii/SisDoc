import { ROTULOS_DTC } from '@sisdoc/contratos';
import { Fragment, type JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { MotivoBloqueio } from '../../compartilhado/motivo-bloqueio';
import { rotuloTipo, type ItemDocumento } from '../../revisao/comum';
import { COLUNAS_ORDENAVEIS, seloInelegivel } from './abas-lista';
import { abrir, ordenar, pedirExclusao, revisarSelecionadas, type ContextoLista } from './acoes-lista';
import { elegivelFila, marcarNaSelecao, type SelecaoParaFila } from './selecao-fila';

type Props = { contexto: ContextoLista; selecao: SelecaoParaFila; podeExcluir: boolean };

function marcar({ estado }: ContextoLista, ids: readonly string[], valor: boolean): void {
  estado.setSelecaoFila((atual) => marcarNaSelecao(atual, ids, valor));
}

export function BarraSelecaoFila({ contexto, selecao }: Omit<Props, 'podeExcluir'>): JSX.Element {
  const { elegiveisVisiveis, selecionadosFila, todasMarcadas } = selecao;
  return (
    <div className="barra-selecao" role="group" aria-label="Seleção para emissão em fila">
      <label className="marcador">
        <input
          type="checkbox"
          checked={todasMarcadas}
          disabled={!elegiveisVisiveis.length}
          onChange={(evento) =>
            marcar(
              contexto,
              elegiveisVisiveis.map((item) => item.id),
              evento.target.checked,
            )
          }
        />
        Selecionar todas as elegíveis ({elegiveisVisiveis.length})
      </label>
      <button
        type="button"
        className="secundario"
        disabled={!selecionadosFila.length}
        aria-describedby={selecionadosFila.length ? undefined : 'motivo-revisar-selecionadas'}
        onClick={() => revisarSelecionadas(contexto, selecionadosFila)}
      >
        Revisar e emitir selecionadas ({selecionadosFila.length})
      </button>
      <MotivoBloqueio
        id="motivo-revisar-selecionadas"
        motivo={selecionadosFila.length ? null : 'Selecione ao menos um documento elegível.'}
      />
    </div>
  );
}

/** Menu ⋯ da linha (só para quem administra documentos), com "Excluir". */
function MenuAcoesDocumento({ contexto, item }: { contexto: ContextoLista; item: ItemDocumento }): JSX.Element {
  const { menu, setMenu } = contexto.estado;
  return (
    <td className="menu-acoes-documento" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="secundario"
        aria-label={`Ações de ${item.nome}`}
        aria-expanded={menu === item.id}
        aria-controls={`acoes-${item.id}`}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          setMenu(null);
        }}
        onClick={() => setMenu(menu === item.id ? null : item.id)}
      >
        ⋯
      </button>
      {menu === item.id && (
        <div id={`acoes-${item.id}`} className="menu-documento">
          <button type="button" className="perigo" onClick={() => pedirExclusao(contexto, item)}>
            Excluir
          </button>
        </div>
      )}
    </td>
  );
}

function CelulaSelecao({ contexto, item }: { contexto: ContextoLista; item: ItemDocumento }): JSX.Element {
  return (
    <td className="celula-selecao" onClick={(e) => e.stopPropagation()}>
      {item.acoes.emitir && (
        <input
          type="checkbox"
          aria-label={`Selecionar ${rotuloTipo(item.tipo)} de ${item.nome}`}
          checked={elegivelFila(item) && contexto.estado.selecaoFila.has(item.id)}
          disabled={!elegivelFila(item)}
          aria-describedby={seloInelegivel(item) ? `selo-${item.id}` : undefined}
          onChange={(evento) => marcar(contexto, [item.id], evento.target.checked)}
        />
      )}
    </td>
  );
}

function LinhaDocumento({ contexto, selecao, podeExcluir, item }: Props & { item: ItemDocumento }): JSX.Element {
  const { abrindo, filaAba } = contexto.estado;
  return (
    <tr className="linha-documento" onClick={() => void abrir(contexto, item)}>
      {selecao.comSelecao && <CelulaSelecao contexto={contexto} item={item} />}
      <td>
        <button
          type="button"
          className="secundario abrir-documento"
          disabled={abrindo}
          onClick={(e) => {
            e.stopPropagation();
            void abrir(contexto, item);
          }}
          aria-label={`Abrir ${item.tipo} de ${item.nome}`}
        >
          {item.nome}
        </button>
        {item.tipo !== 'DOF' && <small>{ROTULOS_DTC[item.tipo]}</small>}
        {seloInelegivel(item) && (
          <span id={`selo-${item.id}`} className="selo-inelegivel">
            {seloInelegivel(item)}
          </span>
        )}
      </td>
      <td>
        <span className="nowrap">{item.matricula}</span> · vínculo {item.numeroVinculo}
      </td>
      <td>{item.autorNome}</td>
      {filaAba && <td>{filaAba.valor(item)}</td>}
      <td className="nowrap">{dataTabela(item.atualizadoEm)}</td>
      {podeExcluir && <MenuAcoesDocumento contexto={contexto} item={item} />}
    </tr>
  );
}

function CabecalhoTabela({ contexto, selecao, podeExcluir }: Props): JSX.Element {
  const { ordem, direcao, filaAba } = contexto.estado;
  return (
    <thead>
      <tr>
        {selecao.comSelecao && (
          <th scope="col">
            <span className="sr-only">Seleção para a fila</span>
          </th>
        )}
        {COLUNAS_ORDENAVEIS.map(([campo, rotulo]) => (
          <Fragment key={campo}>
            {/* A coluna da fila fica antes de "Atualizado", junto das pessoas (fatia 5). */}
            {campo === 'atualizadoEm' && filaAba && <th scope="col">{filaAba.rotulo}</th>}
            <th scope="col" aria-sort={ordem === campo ? (direcao === 'asc' ? 'ascending' : 'descending') : 'none'}>
              <button type="button" className="secundario ordenar-coluna" onClick={() => ordenar(contexto, campo)}>
                {rotulo}
                {ordem === campo && <span aria-hidden="true">{direcao === 'asc' ? ' ↑' : ' ↓'}</span>}
              </button>
            </th>
          </Fragment>
        ))}
        {podeExcluir && (
          <th scope="col">
            <span className="sr-only">Ações</span>
          </th>
        )}
      </tr>
    </thead>
  );
}

export function TabelaDocumentos(props: Props): JSX.Element {
  return (
    <div className="tabela tabela-documentos">
      <table>
        <CabecalhoTabela {...props} />
        <tbody>
          {props.contexto.estado.filtro.itens.map((item) => (
            <LinhaDocumento key={item.id} {...props} item={item} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
