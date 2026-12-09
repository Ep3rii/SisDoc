// Importação única no modelo de dados alvo (spec 000-baseline): pacote, relatório e cargas.
// Contratos: specs/000-baseline/contracts/layout-carga.md e api-pull.md.
import { z } from 'zod';
import {
  dependenteModeloSchema,
  historicoFinanceiroModeloSchema,
  historicoFuncionalModeloSchema,
  matriculaModeloSchema,
  pessoaModeloSchema,
  vinculoModeloSchema,
} from './modelo';
import { descreverProblemas, mapaErrosValidacao } from './mensagens-validacao';
import { rotuloColunaCarga } from './rotulos-carga';

/** Tabelas na ordem fixa de aplicação dentro de um pacote. */
export const TABELAS_CARGA = [
  'pessoa',
  'matricula',
  'vinculo',
  'dependente',
  'historico_funcional',
  'historico_financeiro',
] as const;
export const tabelaCargaSchema = z.enum(TABELAS_CARGA);
export type TabelaCarga = z.infer<typeof tabelaCargaSchema>;

/** Schema de linha por tabela (colunas lógicas do dicionário). */
export const linhaCargaSchemas = {
  pessoa: pessoaModeloSchema,
  matricula: matriculaModeloSchema,
  vinculo: vinculoModeloSchema,
  dependente: dependenteModeloSchema,
  historico_funcional: historicoFuncionalModeloSchema,
  historico_financeiro: historicoFinanceiroModeloSchema,
} as const;

/**
 * Valida uma linha lógica de uma tabela da carga. Na recusa, devolve o motivo em português, com o
 * rótulo legível de cada coluna com problema e sem o valor recebido (ex.: "Data de admissão: campo
 * obrigatório não preenchido."), cabendo nos 500 caracteres da ocorrência.
 */
export function validarLinhaCarga<T extends TabelaCarga>(
  tabela: T,
  bruto: unknown,
  limite = 500,
): { success: true; data: z.infer<(typeof linhaCargaSchemas)[T]> } | { success: false; motivo: string } {
  const resultado = linhaCargaSchemas[tabela].safeParse(bruto, { error: mapaErrosValidacao });
  if (resultado.success) return { success: true, data: resultado.data as z.infer<(typeof linhaCargaSchemas)[T]> };
  return {
    success: false,
    motivo: descreverProblemas(resultado.error.issues, (coluna) => rotuloColunaCarga(tabela, coluna), limite),
  };
}

/** Colunas aceitas no cabeçalho de cada arquivo, na ordem do dicionário. */
export const COLUNAS_CARGA: Record<TabelaCarga, readonly string[]> = {
  pessoa: Object.keys(pessoaModeloSchema.shape),
  matricula: Object.keys(matriculaModeloSchema.shape),
  vinculo: Object.keys(vinculoModeloSchema.shape),
  dependente: Object.keys(dependenteModeloSchema.shape),
  historico_funcional: Object.keys(historicoFuncionalModeloSchema.shape),
  historico_financeiro: Object.keys(historicoFinanceiroModeloSchema.shape),
};

export const canalCargaSchema = z.enum(['arquivo', 'api']);
export const modoCargaSchema = z.enum(['incremental', 'completa']);
export const situacaoCargaSchema = z.enum(['validada', 'gravada', 'falhou', 'desfeita']);
export const tipoOcorrenciaCargaSchema = z.enum(['rejeitada', 'divergente', 'removida']);

/** Ocorrência sem dado pessoal em claro: identifica pela tabela e pela posição (linha/item). */
export const ocorrenciaCargaSchema = z.strictObject({
  tabela: tabelaCargaSchema,
  posicao: z.number().int().min(1).nullable(),
  tipo: tipoOcorrenciaCargaSchema,
  motivo: z.string().min(1).max(500),
});

const contagemTabelaSchema = z.strictObject({
  linhas: z.number().int().nonnegative(),
  incluir: z.number().int().nonnegative(),
  alterar: z.number().int().nonnegative(),
  inalteradas: z.number().int().nonnegative(),
  rejeitadas: z.number().int().nonnegative(),
  divergentes: z.number().int().nonnegative(),
});

export const relatorioCargaSchema = z.strictObject({
  canal: canalCargaSchema,
  modo: modoCargaSchema,
  hashPacote: z.string().regex(/^[0-9a-f]{64}$/),
  contagens: z.partialRecord(tabelaCargaSchema, contagemTabelaSchema),
  ocorrencias: z.array(ocorrenciaCargaSchema),
  ocorrenciasOmitidas: z.number().int().nonnegative(),
  podeGravar: z.boolean(),
});

export const cargaResumoSchema = z.strictObject({
  id: z.uuid(),
  canal: canalCargaSchema,
  modo: modoCargaSchema,
  situacao: situacaoCargaSchema,
  usuario: z.string().nullable(),
  iniciadaEm: z.iso.datetime(),
  concluidaEm: z.iso.datetime().nullable(),
  desfeitaEm: z.iso.datetime().nullable(),
  contagens: z.partialRecord(tabelaCargaSchema, contagemTabelaSchema),
  podeDesfazer: z.boolean(),
});

export type OcorrenciaCarga = z.infer<typeof ocorrenciaCargaSchema>;
export type RelatorioCarga = z.infer<typeof relatorioCargaSchema>;
export type CargaResumo = z.infer<typeof cargaResumoSchema>;
