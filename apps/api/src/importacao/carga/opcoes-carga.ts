import type { OcorrenciaCarga, RelatorioCarga, TabelaCarga } from '@sisdoc/contratos';

export type OpcoesCarga = {
  canal: 'arquivo' | 'api';
  modo: 'incremental' | 'completa';
  usuarioId: string | null;
  gravar: boolean;
  hashPacote: string;
  /** Tabelas presentes no pacote (o modo completa só olha estas). */
  tabelas: readonly TabelaCarga[];
  /** Ocorrências já detectadas na leitura (linhas inválidas). */
  ocorrenciasLeitura: readonly OcorrenciaCarga[];
  /** Máximo de ocorrências devolvidas no relatório (todas são gravadas na carga). */
  limiteOcorrencias?: number;
  /**
   * Canal API: registros gravados por carga de arquivo concluída depois deste instante não são
   * sobrescritos; a diferença vira ocorrência `divergente`.
   */
  protegerArquivoDesde?: Date | null;
  /**
   * Canal API: grava a carga também quando não há mudança mas há ocorrências (rejeição, divergência,
   * remoção na origem), para que fiquem registradas para conferência.
   */
  gravarComOcorrencias?: boolean;
};

export type ResultadoCarga = { relatorio: RelatorioCarga; cargaId: string | null };
