import type { AjustesCadastro, SolicitarCalculoDof } from '@sisdoc/contratos';
import { campos, type ValoresAno } from '../contexto-editor-dof';

/** O que o operador digitou nos lançamentos, na ordem de chaves que o retrato compara. */
export type EstadoCalculoDof = {
  inicio: string;
  fim: string;
  valores: Record<number, ValoresAno>;
  anteriorTs: string;
  anteriorPf: string;
  origemAnterior: string;
  ajustesCadastro: AjustesCadastro;
};

/** Estado de edição comparável: o que o operador digitou, para saber se há alteração não salva. */
export function retrato(dados: unknown): string {
  return JSON.stringify(dados);
}

/** Texto canônico (chaves em ordem) para comparar pedidos sem depender da ordem das propriedades. */
function canonico(dados: unknown): string {
  return JSON.stringify(dados, (_chave, valor: unknown) =>
    valor && typeof valor === 'object' && !Array.isArray(valor)
      ? Object.fromEntries(Object.entries(valor as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : valor,
  );
}

function essencial(entrada: SolicitarCalculoDof): string {
  return canonico({
    inicio: entrada.inicio,
    fim: entrada.fim,
    acumuladoAnterior: entrada.acumuladoAnterior ?? null,
    ajustesCadastro: entrada.ajustesCadastro ?? null,
    anos: [...entrada.anos].sort((a, b) => a.ano - b.ano),
  });
}

/**
 * O pedido normalizado é igual ao gravado nos campos que a API compara (`mudancas`): período, acumulado anterior,
 * ajustes do cadastro e anos. Diferenças só no texto da tela (um "0" apagado e confirmado como zero, um ano que saiu do
 * período) não são alteração: a API responderia "Nenhuma alteração foi identificada no rascunho." (achado 0 da revisão).
 */
export function mesmoPedido(atual: SolicitarCalculoDof, salvo: SolicitarCalculoDof): boolean {
  return essencial(atual) === essencial(salvo);
}

/** Valores da tabela a partir do pedido salvo (rascunho antigo ou recém-salvo): nada se perde (FR-014). */
export function valoresDe(entrada: SolicitarCalculoDof | undefined): Record<number, ValoresAno> {
  const registros: Record<number, ValoresAno> = {};
  for (const ano of entrada?.anos ?? []) {
    const preenchidos: ValoresAno = {};
    for (const [campo] of campos) preenchidos[campo] = String(ano[campo]);
    registros[ano.ano] = preenchidos;
  }
  return registros;
}

/**
 * Retrato dos lançamentos. A ordem das chaves é a do retrato gravado como base: trocá-la faria o "não salvo" e o
 * pedido de motivo aparecerem sem alteração nenhuma.
 */
export function estadoDoCalculo(lancamentos: EstadoCalculoDof): EstadoCalculoDof {
  return {
    inicio: lancamentos.inicio,
    fim: lancamentos.fim,
    valores: lancamentos.valores,
    anteriorTs: lancamentos.anteriorTs,
    anteriorPf: lancamentos.anteriorPf,
    origemAnterior: lancamentos.origemAnterior,
    ajustesCadastro: lancamentos.ajustesCadastro,
  };
}
