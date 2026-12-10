// Anos declarados sem nenhuma ocorrência, no formato aceito pelo cálculo e pela DTC. Dados fictícios.
export function anosSemOcorrencias(anos: readonly number[]) {
  return anos.map((ano) => ({
    ano,
    abrangencia: 'intervalo_declarado',
    faltas: 0,
    ts: 0,
    pf: 0,
    ip: 0,
    outros: 0,
    pb: 0,
    pv: 0,
    licencaPremio: 0,
  }));
}
