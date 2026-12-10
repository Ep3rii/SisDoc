import { situacaoRecenteSchema, type RecenteArmazenado, type Recentes, type SituacaoRecente } from '@sisdoc/contratos';
import { useEffect, useState, type JSX } from 'react';
import { EstadoConteudo, falhaDaLista } from '../compartilhado/estado-conteudo';
import { SITUACOES } from '../compartilhado/glossario';
import { api } from '../infraestrutura/api';
import { descartarRecentes, lerRecentes, parametroRecente } from './recentes';

const NOMES_SITUACAO: Record<SituacaoRecente, string> = {
  rascunhos: SITUACOES.rascunho,
  encaminhadas: SITUACOES.encaminhada,
  devolvidas: SITUACOES.devolvida,
  conferidas: SITUACOES.conferida,
};

type ItemRecente = Recentes['itens'][number] & { guardado: RecenteArmazenado; situacao: SituacaoRecente | null };
type AbrirRecente = (item: RecenteArmazenado, situacao: SituacaoRecente | null) => void;

export type RecentesInicio = {
  guardados: RecenteArmazenado[];
  resposta: Recentes | null;
  falha: string | null;
  itens: ItemRecente[];
  tentarDeNovo: () => void;
};

/** Os guardados são lidos do navegador uma vez; os rótulos vêm de `GET /recentes`, só se houver guardados. */
export function useRecentesInicio(usuarioId: string, onErro: (erro: unknown) => void): RecentesInicio {
  const [guardados] = useState(() => lerRecentes(usuarioId));
  const [resposta, setResposta] = useState<Recentes | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    if (!guardados.length) return;
    let ativo = true;
    api
      .recentes(guardados.map(parametroRecente))
      .then((resultado) => {
        if (!ativo) return;
        descartarRecentes(usuarioId, resultado.descartados);
        setResposta(resultado);
      })
      .catch((erro: unknown) => {
        if (ativo) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativo = false;
    };
  }, [guardados, usuarioId, versao, onErro]);

  const itens =
    resposta?.itens.flatMap((item) => {
      const guardado = guardados.find((atual) => parametroRecente(atual) === item.item);
      if (!guardado) return [];
      const situacao = situacaoRecenteSchema.safeParse(item.situacao);
      return [{ ...item, guardado, situacao: situacao.success ? situacao.data : null }];
    }) ?? [];
  const tentarDeNovo = (): void => {
    setFalha(null);
    setVersao((atual) => atual + 1);
  };
  return { guardados, resposta, falha, itens, tentarDeNovo };
}

/** Nada guardado, falha, carregando, lista vazia ou a lista, nesta ordem. */
function ConteudoRecentes({ recentes, onAbrir }: { recentes: RecentesInicio; onAbrir: AbrirRecente }): JSX.Element {
  const { guardados, resposta, falha, itens } = recentes;
  if (!guardados.length)
    return <p className="vazio-cartao">Os últimos servidores e documentos abertos neste navegador aparecem aqui.</p>;
  if (falha !== null)
    return (
      <EstadoConteudo
        tipo="erro"
        titulo="Não foi possível carregar os itens recentes."
        detalhe={falha}
        onTentarDeNovo={recentes.tentarDeNovo}
      />
    );
  if (!resposta) return <EstadoConteudo tipo="carregando" texto="Carregando os itens recentes..." />;
  if (!itens.length) return <p className="vazio-cartao">Os itens abertos antes não estão mais disponíveis.</p>;
  return (
    <ul className="lista-recentes">
      {itens.map((item) => (
        <li key={item.item}>
          <button type="button" className="secundario" onClick={() => onAbrir(item.guardado, item.situacao)}>
            {item.rotulo}
            {item.situacao ? ` — ${NOMES_SITUACAO[item.situacao]}` : ''}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * "Continuar de onde parei" (FR-024; US5 cena 4): lê do navegador só os identificadores e pede os rótulos a
 * `GET /recentes` uma vez, ao abrir o Início (a consulta é auditada por pessoa). Sem itens guardados, nada é pedido.
 * Os itens que a API descarta (sem acesso ou inexistentes) saem do armazenamento.
 */
export function ContinuarDeOndeParei({
  usuarioId,
  onAbrir,
  onErro,
}: {
  usuarioId: string;
  onAbrir: AbrirRecente;
  onErro: (erro: unknown) => void;
}): JSX.Element {
  const recentes = useRecentesInicio(usuarioId, onErro);
  return (
    <section className="recentes-inicio" aria-labelledby="recentes-titulo">
      <h3 id="recentes-titulo">Continuar de onde parei</h3>
      <ConteudoRecentes recentes={recentes} onAbrir={onAbrir} />
    </section>
  );
}
