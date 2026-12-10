import type { JSX } from 'react';
import { EstadoConteudo } from '../../compartilhado/estado-conteudo';
import { Paginacao, type usePaginacaoCursor } from '../../compartilhado/paginacao';
import type { TabelaHistorico } from '../rotulos-historico';
import { TabelaDoHistorico } from './tabela-historico';
import { TAMANHO, type LeituraReferencia } from './use-referencia';

type PropsRegistros = LeituraReferencia & {
  tabela: TabelaHistorico;
  paginacao: ReturnType<typeof usePaginacaoCursor>;
  onTentarDeNovo: () => void;
  tituloErro: string;
  textoCarregando: string;
  textoVazio: string;
  /** Ausente quando o vazio não sugere próximo passo (a prop não chega como undefined ao EstadoConteudo). */
  proximoVazio?: string;
  rotuloTabela: string;
  rotuloPaginas: string;
};

/** Erro, carregando, vazio (só na primeira página) ou a tabela com a paginação, comum aos históricos. */
export function RegistrosDoHistorico(props: PropsRegistros): JSX.Element {
  const { dados, falha, paginacao, proximoVazio } = props;
  if (falha !== null)
    return (
      <EstadoConteudo tipo="erro" titulo={props.tituloErro} detalhe={falha} onTentarDeNovo={props.onTentarDeNovo} />
    );
  if (!dados) return <EstadoConteudo tipo="carregando" texto={props.textoCarregando} />;
  if (dados.registros.length === 0 && paginacao.indice === 0)
    return (
      <EstadoConteudo tipo="vazio" texto={props.textoVazio} {...(proximoVazio ? { proximo: proximoVazio } : {})} />
    );
  return (
    <>
      <TabelaDoHistorico tabela={props.tabela} registros={dados.registros} rotulo={props.rotuloTabela} />
      {(paginacao.indice > 0 || dados.proximoCursor) && (
        <Paginacao
          rotulo={props.rotuloPaginas}
          indice={paginacao.indice}
          tamanho={TAMANHO}
          quantidade={dados.registros.length}
          temProxima={Boolean(dados.proximoCursor)}
          onAnterior={paginacao.voltar}
          onProxima={() => {
            if (dados.proximoCursor) paginacao.avancar(dados.proximoCursor);
          }}
        />
      )}
    </>
  );
}
