// Apoio das regras de domínio da etapa (a) (spec 003): leitura dos valores canônicos da linha e datas civis.
import { diasDoMes } from '../normalizacoes/data';
import type { ContextoLinha, OcorrenciaLinha, ValorCanonico } from '../ocorrencia-linha';

export type ValoresLinha = Readonly<Record<string, ValorCanonico>>;

/** Regra de domínio: recebe a linha já no formato do dicionário e devolve as ocorrências dela. */
export type RegraLinha = (valores: ValoresLinha, contexto: ContextoLinha) => OcorrenciaLinha[];

export function texto(valores: ValoresLinha, campo: string): string | null {
  const valor = valores[campo];
  return typeof valor === 'string' ? valor : null;
}

export function numero(valores: ValoresLinha, campo: string): number | null {
  const valor = texto(valores, campo);
  return valor === null ? null : Number(valor);
}

/** Valor do campo como aparece na ocorrência: sim/não volta a `SIM`/`NÃO`. */
export function textoDaOcorrencia(valores: ValoresLinha, campo: string): string | null {
  const valor = valores[campo];
  if (typeof valor === 'boolean') return valor ? 'SIM' : 'NÃO';
  return valor ?? null;
}

/** `a` antes de `b`, as duas datas preenchidas (`aaaa-mm-dd` compara como texto). */
export function antes(a: string | null, b: string | null): boolean {
  return a !== null && b !== null && a < b;
}

/** Soma anos civis: 29/02 mais anos que caem em ano não bissexto vira 28/02 (N30, R5). */
export function somarAnos(data: string, anos: number): string {
  const [ano, mes, dia] = data.split('-').map(Number);
  const novoAno = ano + anos;
  const novoDia = Math.min(dia, diasDoMes(novoAno, mes));
  return `${String(novoAno).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(novoDia).padStart(2, '0')}`;
}

/** Ocorrência de uma regra sobre um campo, com o valor canônico do campo. */
export function ocorrencia(
  regra: string,
  campo: string,
  tipo: 'rejeitada' | 'aviso',
  valores: ValoresLinha,
): OcorrenciaLinha {
  return { regra, campo, tipo, valorOriginal: textoDaOcorrencia(valores, campo), valorNovo: null };
}

/** Aplica `teste` a cada campo da lista e marca os que falham. */
export function porCampo(
  regra: string,
  tipo: 'rejeitada' | 'aviso',
  campos: readonly string[],
  teste: (valor: string) => boolean,
): RegraLinha {
  return (valores) =>
    campos.flatMap((campo) => {
      const valor = texto(valores, campo);
      return valor !== null && !teste(valor) ? [ocorrencia(regra, campo, tipo, valores)] : [];
    });
}
