import type { CargaResumo, OcorrenciaCarga, RelatorioCarga, TabelaCarga } from '@sisdoc/contratos';

export const nomesTabela: Record<TabelaCarga, string> = {
  pessoa: 'Pessoas',
  matricula: 'Matrículas',
  vinculo: 'Vínculos',
  dependente: 'Dependentes',
  historico_funcional: 'Histórico funcional',
  historico_financeiro: 'Histórico financeiro',
};

/** Nome da ocorrência; a ausência depende do canal: a atualização automática não tem arquivo. */
export function nomeOcorrencia(tipo: OcorrenciaCarga['tipo'], canal: CargaResumo['canal']): string {
  if (tipo === 'rejeitada') return 'Não gravada';
  if (tipo === 'divergente') return 'Para conferir';
  return canal === 'api' ? 'Ausente na origem (conferir ausências)' : 'Ausente do arquivo (conferir ausências)';
}

export const nomesSituacao: Record<CargaResumo['situacao'], string> = {
  validada: 'Conferida',
  gravada: 'Gravada',
  falhou: 'Falhou',
  desfeita: 'Desfeita',
};

export const nomesCanal: Record<CargaResumo['canal'], string> = { arquivo: 'Arquivo', api: 'Atualização automática' };
/** Modo pelo canal: a importação de arquivo aplica "só o arquivo"; a atualização automática traz "só as alterações". */
export function nomeModo(modo: CargaResumo['modo'], canal: CargaResumo['canal']): string {
  if (modo === 'completa') return 'Conferir ausências';
  return canal === 'api' ? 'Só as alterações' : 'Só o arquivo';
}

export type TotaisCarga = { incluir: number; alterar: number; rejeitadas: number; divergentes: number };

/** Totais por planilha somados, para o resumo das confirmações (FR-031). */
export function totais(contagens: RelatorioCarga['contagens']): TotaisCarga {
  return Object.values(contagens).reduce(
    (soma, c) => ({
      incluir: soma.incluir + (c?.incluir ?? 0),
      alterar: soma.alterar + (c?.alterar ?? 0),
      rejeitadas: soma.rejeitadas + (c?.rejeitadas ?? 0),
      divergentes: soma.divergentes + (c?.divergentes ?? 0),
    }),
    { incluir: 0, alterar: 0, rejeitadas: 0, divergentes: 0 },
  );
}
