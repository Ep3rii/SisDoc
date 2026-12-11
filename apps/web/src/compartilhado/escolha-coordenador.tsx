import type { PaginaCoordenadoresDof } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type JSX } from 'react';
import { memoriaFiltros } from '../aplicacao/sessao/memoria-filtros';
import { api } from '../infraestrutura/api';

/** Coordenador escolhido para conferir a DOF ou a DTC, no formato que a escolha recebe e devolve. */
export type Coordenador = { id: string; nome: string };

type Props = {
  id: string;
  /** Coordenador já escolhido pelo operador: a sugestão nunca o substitui (achados 4 e 9 da revisão). */
  destinatario: Coordenador | null;
  desabilitado: boolean;
  onEscolher: (coordenador: Coordenador | null) => void;
  onErro: (erro: unknown) => void;
};

type CoordenadoresDof = {
  pagina: PaginaCoordenadoresDof | null;
  /** Cursor da página aberta (`undefined` na primeira). */
  cursor: string | undefined;
  carregando: boolean;
  carregar: (proximo?: string) => Promise<void>;
};

/**
 * Escolha do coordenador em "Enviar para conferência" (fatia 10; FR-013): lista só coordenadores ativos, sem o próprio
 * usuário, e deixa sugerido o último escolhido nesta aba (só o UUID, na memória; apagado ao sair). A busca filtra a
 * página carregada e a paginação leva a outros coordenadores.
 */
export function EscolhaCoordenador({ id, destinatario, desabilitado, onEscolher, onErro }: Props): JSX.Element {
  const { pagina, cursor, carregando, carregar } = useCoordenadoresDof(onEscolher, destinatario, onErro);
  const [busca, setBusca] = useState('');
  return (
    <fieldset className="separado" disabled={desabilitado}>
      <legend>Coordenador que vai conferir</legend>
      {carregando && !pagina && <p role="status">Carregando coordenadores...</p>}
      {pagina && pagina.itens.length === 0 && <p>Nenhum coordenador ativo disponível nesta página.</p>}
      {pagina && pagina.itens.length > 0 && (
        <SeletorCoordenadorDof
          id={id}
          pagina={pagina}
          destinatario={destinatario}
          busca={busca}
          onBusca={setBusca}
          onEscolher={onEscolher}
        />
      )}
      {pagina && (cursor || pagina.proximoCursor) && (
        <PaginacaoCoordenadoresDof pagina={pagina} cursor={cursor} carregando={carregando} onCarregar={carregar} />
      )}
    </fieldset>
  );
}

/** Páginas da lista de coordenadores, com a sugestão do último escolhido aplicada só quando ainda não há escolha. */
function useCoordenadoresDof(
  onEscolher: (coordenador: Coordenador | null) => void,
  destinatario: Coordenador | null,
  onErro: (erro: unknown) => void,
): CoordenadoresDof {
  const [pagina, setPagina] = useState<PaginaCoordenadoresDof | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [carregando, setCarregando] = useState(false);
  const requisicao = useRef(0);
  const escolher = useRef(onEscolher);
  escolher.current = onEscolher;
  const escolhido = useRef(destinatario);
  escolhido.current = destinatario;

  // A sugestão (último escolhido nesta aba) só preenche quando ainda não há escolha; trocar de página ou de opção
  // não troca o coordenador que o operador escolheu.
  function sugerirUltimoCoordenador(itens: PaginaCoordenadoresDof['itens']): void {
    if (escolhido.current) return;
    const sugerido = memoriaFiltros.ultimoCoordenador();
    const achado = itens.find((item) => item.id === sugerido);
    if (achado) escolher.current({ id: achado.id, nome: achado.nome });
  }

  async function carregar(proximo?: string): Promise<void> {
    const atual = ++requisicao.current;
    setCarregando(true);
    try {
      const resultado = await api.listarCoordenadoresDof(proximo);
      if (atual !== requisicao.current) return;
      setPagina(resultado);
      setCursor(proximo);
      sugerirUltimoCoordenador(resultado.itens);
    } catch (erro) {
      if (atual === requisicao.current) onErro(erro);
    } finally {
      if (atual === requisicao.current) setCarregando(false);
    }
  }
  useEffect(() => {
    void carregar();
    return () => {
      requisicao.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carrega a primeira página uma vez
  }, []);

  return { pagina, cursor, carregando, carregar };
}

function SeletorCoordenadorDof({
  id,
  pagina,
  destinatario,
  busca,
  onBusca,
  onEscolher,
}: {
  id: string;
  pagina: PaginaCoordenadoresDof;
  destinatario: Coordenador | null;
  busca: string;
  onBusca: (busca: string) => void;
  onEscolher: (coordenador: Coordenador | null) => void;
}): JSX.Element {
  const destinatarioId = destinatario?.id ?? '';
  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  // O escolhido continua na lista mesmo fora da busca, para o select não perder o valor.
  const itens = pagina.itens.filter(
    (item) =>
      !termo ||
      `${item.nome} ${item.matricula}`.toLocaleLowerCase('pt-BR').includes(termo) ||
      item.id === destinatarioId,
  );
  const sugerido = memoriaFiltros.ultimoCoordenador();
  return (
    <>
      <label>
        Coordenador destinatário
        <select
          id={`${id}-coordenador`}
          value={destinatarioId}
          required
          onChange={(evento) => {
            const item = pagina.itens.find((atual) => atual.id === evento.target.value);
            if (item) onEscolher({ id: item.id, nome: item.nome });
            else if (evento.target.value === '') onEscolher(null);
          }}
        >
          <option value="">Selecione</option>
          {destinatario && !pagina.itens.some((item) => item.id === destinatario.id) && (
            <option value={destinatario.id}>{destinatario.nome} (escolhido em outra página)</option>
          )}
          {itens.map((item) => (
            <option key={item.id} value={item.id}>
              {item.nome} — {item.matricula}
              {item.id === sugerido ? ' (último escolhido)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label>
        Buscar outro coordenador nesta página
        <input type="search" value={busca} onChange={(evento) => onBusca(evento.target.value)} />
      </label>
    </>
  );
}

function PaginacaoCoordenadoresDof({
  pagina,
  cursor,
  carregando,
  onCarregar,
}: {
  pagina: PaginaCoordenadoresDof;
  cursor: string | undefined;
  carregando: boolean;
  onCarregar: (proximo?: string) => Promise<void>;
}): JSX.Element {
  return (
    <div className="acoes">
      <button type="button" className="secundario" disabled={!cursor || carregando} onClick={() => void onCarregar()}>
        Primeira página de coordenadores
      </button>
      <button
        type="button"
        className="secundario"
        disabled={!pagina.proximoCursor || carregando}
        onClick={() => void onCarregar(pagina.proximoCursor ?? undefined)}
      >
        Próxima página de coordenadores
      </button>
    </div>
  );
}
