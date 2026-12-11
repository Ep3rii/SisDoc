import { escapar } from './html';

/** Nomes dos meses em maiúsculas, na ordem do calendário, usados nos períodos IPAM das DTC. */
export const MESES_POR_EXTENSO: readonly string[] = [
  'JANEIRO',
  'FEVEREIRO',
  'MARÇO',
  'ABRIL',
  'MAIO',
  'JUNHO',
  'JULHO',
  'AGOSTO',
  'SETEMBRO',
  'OUTUBRO',
  'NOVEMBRO',
  'DEZEMBRO',
];

/** Aplica máscara somente a CPF com onze dígitos, sem alterar valores já formatados ou incompletos. */
export function formatarCpf(cpf: string): string {
  return cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
}

/** Soma uma coluna das linhas anuais já calculadas, na ordem das linhas, sem alterar o cálculo. */
export function somarColuna<C extends string>(linhas: ReadonlyArray<Readonly<Record<C, number>>>, chave: C): number {
  return linhas.reduce((total, linha) => total + linha[chave], 0);
}

/** Monta as células escapadas de uma linha de tabela, na ordem recebida. */
export function celulasDaLinha(valores: ReadonlyArray<string | number>): string {
  return valores.map((valor) => `<td>${escapar(valor)}</td>`).join('');
}

/** Rodapé de prova da emissão atual (DOF e DTC v3); a data chega já no formato de cada documento. */
export function rodapeEmissao(
  dataTexto: string,
  regra: { codigo: string; versao: string },
  template: { versao: string },
): string {
  return `SEMAD — Emitida em ${dataTexto}; regra ${regra.codigo} ${regra.versao}; modelo ${template.versao}.`;
}
