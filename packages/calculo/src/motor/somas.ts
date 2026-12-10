import type { AvisoCalculo, FalhaCalculo, TotaisCalculo } from './tipos-calculo';

/** Soma valores de domínio e recusa totais fora da precisão inteira do JavaScript. */
export function somaSegura(...valores: number[]): number {
  const total = valores.reduce((soma, valor) => soma + valor, 0);
  if (!Number.isSafeInteger(total)) throw new RangeError('O total excede a precisão inteira permitida.');
  return total;
}

/** Produz falha discriminada com avisos já obtidos e localização do problema. */
export function falhaCalculo(
  avisos: AvisoCalculo[],
  codigo: string,
  mensagem: string,
  periodo?: number,
  ano?: number,
): FalhaCalculo {
  return { sucesso: false, avisos, erros: [{ codigo, mensagem, periodo, ano }] };
}

/** Cria acumulador independente para impedir compartilhamento entre períodos. */
export function totaisVazios(): TotaisCalculo {
  return {
    diasBrutos: 0,
    contribuicaoMunicipio: 0,
    efetivoExercicio: 0,
    totalContribuicao: 0,
    pb: 0,
    pv: 0,
    licencaPremio: 0,
  };
}

/** Acumula todos os totais no destino com checagem de precisão em cada campo. */
export function somarTotais(destino: TotaisCalculo, origem: TotaisCalculo): void {
  for (const chave of Object.keys(destino) as Array<keyof TotaisCalculo>) {
    destino[chave] = somaSegura(destino[chave], origem[chave]);
  }
}
