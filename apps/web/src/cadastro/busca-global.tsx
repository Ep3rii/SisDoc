import { buscarServidoresQuerySchema, cpfSchema } from '@sisdoc/contratos';
import { useId, useLayoutEffect, useRef, type FormEvent } from 'react';
import { ErroApi } from '../infraestrutura/api';
import type { Consulta } from './contexto';

const CPF_PONTUADO = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/;
const SO_DIGITOS_OU_MATRICULA = /^\d+(?:-\d+)*$/;

/**
 * Infere o critério pelo termo digitado. CPF pontuado é sempre tratado como CPF (válido ou não, para a
 * recusa dizer que o CPF está errado em vez de buscar por nome); 11 dígitos sem pontuação vão sem tipo,
 * porque podem ser CPF ou matrícula 2 (a matrícula tem no máximo 10 caracteres) e a API procura pelos dois;
 * demais números ou matrículas com sufixo são matrícula exata; o resto é nome.
 */
function inferirConsulta(q: string): Consulta {
  if (CPF_PONTUADO.test(q)) {
    const cpf = cpfSchema.safeParse(q);
    return { q: cpf.success ? cpf.data : q, tipo: 'cpf' };
  }
  if (/^\d{11}$/.test(q)) return { q };
  return { q, tipo: SO_DIGITOS_OU_MATRICULA.test(q) ? 'matricula' : 'nome' };
}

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
}: {
  onBuscar: (consulta: Consulta) => void;
  onErro: (erro: unknown) => void;
  /** `focar`: foco no campo ao montar (no Início); nos resultados o foco vai para o título da tela. */
  inicio?: boolean;
  focar?: boolean;
  termoInicial?: string;
}) {
  const orientacaoId = useId();
  const campo = useRef<HTMLInputElement>(null);
  // Foco ao montar (no lugar de autoFocus) só com o foco livre (página ou menu), a mesma regra do foco no título da
  // tela: quem já começou a digitar na busca do topo enquanto o Início carregava não perde o foco nem o texto.
  useLayoutEffect(() => {
    if (!focar) return;
    const ativo = document.activeElement;
    if (!ativo || ativo === document.body || ativo.closest('aside, .menu-toggle')) campo.current?.focus();
  }, [focar]);
  function buscar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const valores = new FormData(evento.currentTarget);
    const termo = valores.get('q');
    const digitado = typeof termo === 'string' ? termo.trim() : '';
    const consulta = inferirConsulta(digitado);
    const resultado = buscarServidoresQuerySchema.safeParse(consulta);
    if (!resultado.success || (consulta.tipo && !resultado.data.tipo) || !resultado.data.q) {
      onErro(
        new ErroApi(
          400,
          consulta.tipo === 'cpf'
            ? 'Informe um CPF válido: confira os dígitos verificadores.'
            : 'Informe nome com ao menos três caracteres, CPF ou matrícula exata, como 15-1.',
        ),
      );
      return;
    }
    onBuscar(
      resultado.data.tipo
        ? { q: resultado.data.q, tipo: resultado.data.tipo, termo: digitado }
        : { q: resultado.data.q, termo: digitado },
    );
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
