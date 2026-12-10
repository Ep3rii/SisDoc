import { useId, useLayoutEffect, useRef, type FormEvent, type JSX } from 'react';
import { ErroApi } from '../infraestrutura/api';
import { consultaValidada } from './busca/consulta-busca';
import type { Consulta } from './contexto';

type PropsBuscaGlobal = {
  onBuscar: (consulta: Consulta) => void;
  onErro: (erro: unknown) => void;
  /** `focar`: foco no campo ao montar (no Início); nos resultados o foco vai para o título da tela. */
  inicio?: boolean;
  focar?: boolean;
  termoInicial?: string;
};

/**
 * Valida critério e termo antes de solicitar navegação para a busca local. `termoInicial` mantém no
 * campo o termo da busca atual (US1 cena 1), vindo só da memória da aba.
 */
export function BuscaGlobal({
  onBuscar,
  onErro,
  inicio = false,
  focar = inicio,
  termoInicial,
}: PropsBuscaGlobal): JSX.Element {
  const orientacaoId = useId();
  const campo = useRef<HTMLInputElement>(null);
  // Foco ao montar (no lugar de autoFocus) só com o foco livre (página ou menu), a mesma regra do foco no título da
  // tela: quem já começou a digitar na busca do topo enquanto o Início carregava não perde o foco nem o texto.
  useLayoutEffect(() => {
    if (!focar) return;
    const ativo = document.activeElement;
    if (!ativo || ativo === document.body || ativo.closest('aside, .menu-toggle')) campo.current?.focus();
  }, [focar]);
  function buscar(evento: FormEvent<HTMLFormElement>): void {
    evento.preventDefault();
    const valores = new FormData(evento.currentTarget);
    const termo = valores.get('q');
    const consulta = consultaValidada(typeof termo === 'string' ? termo.trim() : '');
    if (consulta instanceof ErroApi) {
      onErro(consulta);
      return;
    }
    onBuscar(consulta);
  }
  return (
    <form
      className={`busca-global${inicio ? ' busca-inicio' : ''}`}
      onSubmit={buscar}
      aria-label={inicio ? 'Busca de servidores no Início' : 'Busca de servidores no topo'}
    >
      <label>
        <span className="sr-only">{inicio ? 'Buscar servidor no Início' : 'Termo de busca'}</span>
        <input
          ref={campo}
          name="q"
          maxLength={200}
          required
          autoComplete="off"
          defaultValue={termoInicial}
          placeholder="Nome, CPF ou matrícula do servidor"
          aria-describedby={orientacaoId}
          aria-keyshortcuts="/"
        />
      </label>
      <button type="submit" className={inicio ? undefined : 'secundario'}>
        Buscar
      </button>
      <span className="sr-only" id={orientacaoId}>
        Nome: mínimo de três caracteres. CPF: 11 dígitos, com ou sem pontuação. Números ou matrícula com sufixo, como
        15-1: matrícula exata. Enter busca; barra foca a busca.
      </span>
    </form>
  );
}
