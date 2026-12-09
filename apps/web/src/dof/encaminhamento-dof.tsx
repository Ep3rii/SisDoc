import type { PaginaCoordenadoresDof } from '@sisdoc/contratos';
import { useEffect, useRef, useState } from 'react';
import { memoriaFiltros } from '../documentos/memoria-filtros';
import { api } from '../infraestrutura/api';

type Props = {
  id: string;
  /** Coordenador já escolhido pelo operador: a sugestão nunca o substitui (achados 4 e 9 da revisão). */
  destinatario: { id: string; nome: string } | null;
  desabilitado: boolean;
  onEscolher: (coordenador: { id: string; nome: string } | null) => void;
  onErro: (erro: unknown) => void;
};

/**
 * Escolha do coordenador em "Enviar para conferência" (fatia 10; FR-013): lista só coordenadores ativos, sem o próprio
 * usuário, e deixa sugerido o último escolhido nesta aba (só o UUID, na memória; apagado ao sair). A busca filtra a
 * página carregada e a paginação leva a outros coordenadores.
 */
export function EscolhaCoordenadorDof({ id, destinatario, desabilitado, onEscolher, onErro }: Props) {
  const destinatarioId = destinatario?.id ?? '';
  const [pagina, setPagina] = useState<PaginaCoordenadoresDof | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [busca, setBusca] = useState('');
  const [carregando, setCarregando] = useState(false);
  const requisicao = useRef(0);
  const escolher = useRef(onEscolher);
  escolher.current = onEscolher;
  const escolhido = useRef(destinatario);
  escolhido.current = destinatario;

  async function carregar(proximo?: string) {
    const atual = ++requisicao.current;
    setCarregando(true);
    try {
      const resultado = await api.listarCoordenadoresDof(proximo);
      if (atual !== requisicao.current) return;
      setPagina(resultado);
      setCursor(proximo);
      // A sugestão (último escolhido nesta aba) só preenche quando ainda não há escolha; trocar de página ou de opção
      // não troca o coordenador que o operador escolheu.
      if (!escolhido.current) {
        const sugerido = memoriaFiltros.ultimoCoordenador();
        const achado = resultado.itens.find((item) => item.id === sugerido);
        if (achado) escolher.current({ id: achado.id, nome: achado.nome });
      }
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

  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  const itens = (pagina?.itens ?? []).filter(
    (item) =>
      !termo ||
      `${item.nome} ${item.matricula}`.toLocaleLowerCase('pt-BR').includes(termo) ||
      item.id === destinatarioId,
  );
  const sugerido = memoriaFiltros.ultimoCoordenador();
  return (
    <fieldset className="separado" disabled={desabilitado}>
      <legend>Coordenador que vai conferir</legend>
      {carregando && !pagina && <p role="status">Carregando coordenadores...</p>}
      {pagina && pagina.itens.length === 0 && <p>Nenhum coordenador ativo disponível nesta página.</p>}
      {pagina && pagina.itens.length > 0 && (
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
            <input type="search" value={busca} onChange={(evento) => setBusca(evento.target.value)} />
          </label>
        </>
      )}
      {pagina && (cursor || pagina.proximoCursor) && (
        <div className="acoes">
          <button type="button" className="secundario" disabled={!cursor || carregando} onClick={() => void carregar()}>
            Primeira página de coordenadores
          </button>
          <button
            type="button"
            className="secundario"
            disabled={!pagina.proximoCursor || carregando}
            onClick={() => void carregar(pagina.proximoCursor ?? undefined)}
          >
            Próxima página de coordenadores
          </button>
        </div>
      )}
    </fieldset>
  );
}
