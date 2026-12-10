import type { JSX, ReactNode } from 'react';
import { EstadoConteudo } from '../../compartilhado/estado-conteudo';
import { FiltrosLista } from '../../compartilhado/filtros-lista';
import { SELOS_SITUACAO } from '../../compartilhado/glossario';
import { Paginacao } from '../../compartilhado/paginacao';
import { ExclusaoDocumento } from '../exclusao-documento';
import { ABAS_DOCUMENTOS } from './abas-lista';
import { cancelarExclusao, concluirExclusao, mudarPagina, navegarLista, type ContextoLista } from './acoes-lista';
import type { SelecaoParaFila } from './selecao-fila';
import { BarraSelecaoFila, TabelaDocumentos } from './tabela-documentos';

type Props = { contexto: ContextoLista; selecao: SelecaoParaFila; podeExcluir: boolean };

function FiltroTipoDtc({ contexto }: { contexto: ContextoLista }): JSX.Element {
  const { aba, tipo } = contexto.props;
  return (
    <label className="filtro-tipo-documento">
      Tipo de DTC
      <select
        value={tipo ?? ''}
        onChange={(e) => {
          const valor = e.target.value;
          navegarLista(
            contexto,
            aba,
            valor === 'DTC_IPAM' || valor === 'DTC_COMISSIONADO' || valor === 'DTC_INSS' ? valor : undefined,
          );
        }}
      >
        <option value="">Todos os tipos</option>
        <option value="DTC_IPAM">IPAM</option>
        <option value="DTC_COMISSIONADO">Comissionado</option>
        <option value="DTC_INSS">INSS</option>
      </select>
    </label>
  );
}

function AbasLista({ contexto }: { contexto: ContextoLista }): JSX.Element {
  const { grupo, aba, tipo } = contexto.props;
  const { dados } = contexto.estado;
  return (
    <nav className="abas-documentos" aria-label={`Situações de ${grupo === 'DOF' ? 'DOFs' : 'DTCs'}`}>
      {ABAS_DOCUMENTOS.map(([codigo, rotulo]) => (
        <button
          key={codigo}
          type="button"
          className="secundario"
          aria-current={codigo === aba ? 'page' : undefined}
          onClick={() => navegarLista(contexto, codigo, tipo)}
        >
          {rotulo}{' '}
          <span
            className="contador-aba"
            aria-label={dados ? `${dados.contagens[codigo]} documentos` : 'Contagem indisponível'}
          >
            {dados ? dados.contagens[codigo] : '—'}
          </span>
        </button>
      ))}
    </nav>
  );
}

function AvisosLista({ contexto }: { contexto: ContextoLista }): JSX.Element {
  const { mensagem, avisoAbrir, abrindo } = contexto.estado;
  return (
    <>
      {mensagem && (
        <p role="status" className="aviso sucesso">
          {mensagem}
        </p>
      )}
      {avisoAbrir && (
        <p role="status" className="aviso">
          {avisoAbrir}
        </p>
      )}
      {abrindo && <p role="status">Abrindo documento...</p>}
    </>
  );
}

function ConfirmacaoExclusaoLista({ contexto }: { contexto: ContextoLista }): JSX.Element | null {
  const { estado, props } = contexto;
  const { exclusao } = estado;
  if (!exclusao) return null;
  return (
    <section
      ref={estado.painelExclusao}
      className="confirmacao-exclusao"
      aria-label={`Excluir documento de ${exclusao.nome}`}
    >
      <ExclusaoDocumento
        key={exclusao.id}
        inicialmenteAberto
        csrf={props.csrf}
        documentoId={exclusao.id}
        revisao={exclusao.revisao}
        descricao={`${exclusao.tipo} de ${exclusao.nome}`}
        onErro={props.onErro}
        onPendente={estado.pendencias.parte('exclusao')}
        onConcluido={(resultado) => concluirExclusao(contexto, resultado)}
      />
      <button type="button" className="secundario" onClick={() => cancelarExclusao(contexto)}>
        Cancelar exclusão
      </button>
    </section>
  );
}

function VazioLista({ contexto }: { contexto: ContextoLista }): JSX.Element {
  return (
    <EstadoConteudo
      tipo="vazio"
      texto="Nenhum documento nesta aba."
      acao={
        <>
          <button type="button" className="secundario" onClick={contexto.props.onBuscarServidor}>
            Buscar servidor
          </button>
          {contexto.estado.pagina > 1 && (
            <button type="button" className="secundario" onClick={() => mudarPagina(contexto, 1)}>
              Primeira página
            </button>
          )}
        </>
      }
    />
  );
}

/** Conteúdo da aba: a falha, o carregamento ou o filtro, a seleção da fila, a tabela (ou o vazio) e a paginação. */
function ConteudoLista({ contexto, selecao, podeExcluir }: Props): JSX.Element {
  const { estado, props } = contexto;
  const { falha, dados, pagina } = estado;
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar os documentos."
        detalhe={falha}
        onTentarDeNovo={() => {
          props.onLimpar();
          estado.setVersao((v) => v + 1);
        }}
      />
    );
  if (!dados) return <EstadoConteudo tipo="carregando" texto="Carregando documentos..." />;
  return (
    <>
      {dados.itens.length > 0 && <FiltrosLista filtro={estado.filtro} antesAlterar={props.confirmarSaida} />}
      {selecao.comSelecao && <BarraSelecaoFila contexto={contexto} selecao={selecao} />}
      {!dados.itens.length ? (
        <VazioLista contexto={contexto} />
      ) : (
        <TabelaDocumentos contexto={contexto} selecao={selecao} podeExcluir={podeExcluir} />
      )}
      <div className="paginacao-documentos">
        {(dados.total > 0 || pagina > 1) && (
          <Paginacao
            rotulo={`Páginas de ${props.grupo === 'DOF' ? 'DOFs' : 'DTCs'}`}
            indice={pagina - 1}
            tamanho={50}
            quantidade={dados.itens.length}
            total={dados.total}
            temProxima={pagina < dados.totalPaginas}
            onAnterior={() => mudarPagina(contexto, pagina - 1)}
            onProxima={() => mudarPagina(contexto, pagina + 1)}
          />
        )}
      </div>
    </>
  );
}

/** A lista do grupo: cabeçalho, filtro de tipo (DTC), abas, selo da situação, avisos, exclusão e conteúdo da aba. */
export function PainelListaDocumentos({ cabecalho, ...props }: Props & { cabecalho: ReactNode }): JSX.Element {
  const { contexto } = props;
  return (
    <section className="painel" aria-labelledby="lista-documentos-titulo">
      {cabecalho}
      {contexto.props.grupo === 'DTC' && <FiltroTipoDtc contexto={contexto} />}
      <AbasLista contexto={contexto} />
      <p className="selo-situacao">{SELOS_SITUACAO[contexto.props.aba]}</p>
      <AvisosLista contexto={contexto} />
      <ConfirmacaoExclusaoLista contexto={contexto} />
      <ConteudoLista {...props} />
    </section>
  );
}
