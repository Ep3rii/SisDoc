// Anos declarados no formato aceito pelo cálculo e pela DTC. Dados fictícios.
// A ordem das chaves importa: há suítes que comparam o JSON gravado e as impressões digitais.
export type AnoDeclarado = {
  ano: number;
  abrangencia: string;
  faltas: number;
  ts: number;
  pf: number;
  ip: number;
  outros: number;
  pb: number;
  pv: number;
  licencaPremio: number;
};

function anoDeclarado(ano: number, faltas: number): AnoDeclarado {
  return {
    ano,
    abrangencia: 'intervalo_declarado',
    faltas,
    ts: 0,
    pf: 0,
    ip: 0,
    outros: 0,
    pb: 0,
    pv: 0,
    licencaPremio: 0,
  };
}

/** Os anos listados, sem nenhuma ocorrência. */
export function anosSemOcorrencias(anos: readonly number[]): AnoDeclarado[] {
  return anos.map((ano) => anoDeclarado(ano, 0));
}

/** `quantidade` anos seguidos a partir de `inicio`; as faltas vêm pela posição do ano (0 = `inicio`). */
export function anosDeclaradosEntre(
  inicio: number,
  quantidade: number,
  faltasPorIndice: Readonly<Record<number, number>> = {},
): AnoDeclarado[] {
  return Array.from({ length: quantidade }, (_, indice) => anoDeclarado(inicio + indice, faltasPorIndice[indice] ?? 0));
}
