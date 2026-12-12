import { z } from 'zod';
import { cpfSchema, dataFuncionalSchema } from './dominio';
import { SEM_CONTROLE_ASCII } from './internos/texto-seguro';

const texto = z.string().trim().min(1).max(200).regex(SEM_CONTROLE_ASCII);
export const ajustesCadastroSchema = z.strictObject({
  nome: texto.optional(),
  matricula: texto.max(100).optional(),
  cpf: cpfSchema.optional(),
  nascimento: dataFuncionalSchema.nullable().optional(),
  nomeMae: texto.nullable().optional(),
  nomePai: texto.nullable().optional(),
  cargo: texto.nullable().optional(),
  regimeJuridico: texto.nullable().optional(),
  referencia: texto.nullable().optional(),
  orgao: texto.nullable().optional(),
  admissao: dataFuncionalSchema.optional(),
  pisPasep: texto.nullable().optional(),
  rg: texto.nullable().optional(),
  rgOrgao: texto.nullable().optional(),
  rgExpedicao: dataFuncionalSchema.nullable().optional(),
  tituloEleitor: texto.nullable().optional(),
  endereco: texto.max(500).nullable().optional(),
});
export type AjustesCadastro = z.infer<typeof ajustesCadastroSchema>;
export const CAMPOS_AJUSTE_CADASTRO: ReadonlyArray<[keyof AjustesCadastro, string, 'text' | 'date']> = [
  ['nome', 'Nome completo', 'text'],
  ['matricula', 'Matrícula', 'text'],
  ['cpf', 'CPF', 'text'],
  ['nascimento', 'Nascimento', 'date'],
  ['nomeMae', 'Nome da mãe', 'text'],
  ['nomePai', 'Nome do pai', 'text'],
  ['cargo', 'Cargo', 'text'],
  ['regimeJuridico', 'Regime jurídico', 'text'],
  ['referencia', 'Referência', 'text'],
  ['orgao', 'Órgão', 'text'],
  ['admissao', 'Admissão', 'date'],
  ['pisPasep', 'PIS/PASEP', 'text'],
  ['rg', 'RG', 'text'],
  ['rgOrgao', 'Órgão expedidor', 'text'],
  ['rgExpedicao', 'Expedição do RG', 'date'],
  ['tituloEleitor', 'Título de eleitor', 'text'],
  ['endereco', 'Endereço', 'text'],
];

export function aplicarAjustesCadastro<T extends { nome: string; matricula: string; admissao: string | null }>(
  fonte: T,
  ajustes: AjustesCadastro | undefined,
): T {
  return { ...fonte, ...Object.fromEntries(Object.entries(ajustes ?? {}).filter(([campo]) => campo in fonte)) };
}
