import {
  dataFuncionalSchema,
  solicitarCalculoDofSchema,
  type AjustesCadastro,
  type AnoCalculo,
  type SolicitarCalculoDof,
} from '@sisdoc/contratos';
import { calcularPreviaDof } from '@sisdoc/calculo';
import { campos, chaveCelula, type ValoresAno } from '../contexto-editor-dof';
import type { PreviaLocal } from './tipos-editor-dof';

const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Tudo de que o pedido de cálculo depende (as mesmas dependências do `useMemo` que o guarda). */
export type EntradaPedidoDof = {
  periodoValido: boolean;
  admissaoAtual: string | null;
  vazios: string[];
  vaziosConfirmados: ReadonlySet<string>;
  pessoaId: string;
  vinculoId: string;
  inicio: string;
  fim: string;
  anos: number[];
  abrangencias: Record<number, AnoCalculo['abrangencia']>;
  valores: Record<number, ValoresAno>;
  acumuladoNecessario: boolean;
  anteriorTs: string;
  anteriorPf: string;
  origemAnterior: string;
  comAjustes: boolean;
  ajustesCadastro: AjustesCadastro;
};

/** O período começa na admissão quando o início digitado é anterior a ela. */
export function periodoDoCalculo(
  admissaoAtual: string | null,
  inicio: string,
  fim: string,
): { inicioEfetivo: string; periodoValido: boolean } {
  const inicioEfetivo = admissaoAtual && inicio && inicio < admissaoAtual ? admissaoAtual : inicio;
  const periodoValido = Boolean(
    admissaoAtual &&
    DATA.test(inicio) &&
    DATA.test(fim) &&
    dataFuncionalSchema.safeParse(inicio).success &&
    dataFuncionalSchema.safeParse(fim).success &&
    fim >= inicio &&
    fim >= inicioEfetivo,
  );
  return { inicioEfetivo, periodoValido };
}

/** A tabela anual nasce das datas (sem "Preparar tabela"): um ano por linha do início efetivo ao fim. */
export function anosDoPeriodo(periodoValido: boolean, inicioEfetivo: string, fim: string): number[] {
  if (!periodoValido) return [];
  const primeiro = Number(inicioEfetivo.slice(0, 4));
  const ultimo = Number(fim.slice(0, 4));
  return Array.from({ length: ultimo - primeiro + 1 }, (_, indice) => primeiro + indice);
}

export function celulasVazias(anos: number[], valores: Record<number, ValoresAno>): string[] {
  return anos.flatMap((ano) =>
    campos.filter(([campo]) => !(valores[ano]?.[campo] ?? '').trim()).map(([campo]) => chaveCelula(ano, campo)),
  );
}

function numeroObrigatorio(valor: string): number {
  return valor.trim() !== '' ? Number(valor) : Number.NaN;
}

/** Pedido de cálculo válido (o mesmo que a API recalcula ao salvar); `null` enquanto faltar algo. */
export function montarPedidoDof(entrada: EntradaPedidoDof): SolicitarCalculoDof | null {
  if (
    !entrada.periodoValido ||
    !entrada.admissaoAtual ||
    entrada.vazios.some((chave) => !entrada.vaziosConfirmados.has(chave))
  )
    return null;
  const validacao = solicitarCalculoDofSchema.safeParse({
    pessoaId: entrada.pessoaId,
    vinculoId: entrada.vinculoId,
    inicio: entrada.inicio,
    fim: entrada.fim,
    anos: entrada.anos.map((ano) => ({
      ano,
      abrangencia: entrada.abrangencias[ano] ?? 'intervalo_declarado',
      ...Object.fromEntries(campos.map(([campo]) => [campo, Number(entrada.valores[ano]?.[campo] || 0)])),
    })),
    ...(entrada.acumuladoNecessario
      ? {
          acumuladoAnterior: {
            ts: numeroObrigatorio(entrada.anteriorTs),
            pf: numeroObrigatorio(entrada.anteriorPf),
            origem: entrada.origemAnterior,
          },
        }
      : {}),
    confirmacaoDados: true,
    ...(entrada.comAjustes ? { ajustesCadastro: entrada.ajustesCadastro } : {}),
  });
  return validacao.success ? validacao.data : null;
}

/** Totais ao vivo no navegador, com o mesmo motor da API (@sisdoc/calculo): nada é gravado. */
export function previaLocalDof(
  admissaoAtual: string | null,
  periodoValido: boolean,
  quantidadeVazios: number,
  pedido: SolicitarCalculoDof | null,
): PreviaLocal {
  if (!admissaoAtual) return { erro: 'Admissão não informada na fonte: corrija o cadastro para calcular.' };
  if (!periodoValido)
    return { erro: 'Informe o início e o fim do período; o fim não pode ser anterior ao início nem à admissão.' };
  if (quantidadeVazios) {
    return {
      erro: `Há ${quantidadeVazios} campo(s) vazio(s). Preencha os valores ou confirme o tratamento dos vazios como zero.`,
    };
  }
  if (!pedido) return { erro: 'Confira os dias anuais e o acumulado anterior (T/S, P/F e a origem).' };
  const calculado = calcularPreviaDof(
    pedido,
    admissaoAtual,
    new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }),
  );
  return calculado.resultado ? { resultado: calculado.resultado } : { erro: calculado.erro ?? 'Cálculo indisponível.' };
}
