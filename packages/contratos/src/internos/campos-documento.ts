// Campos comuns aos contratos de documento. Ficam fora do index.ts de propósito: são peças internas dos
// esquemas públicos, e exportá-las ampliaria a superfície pública do pacote.
import { z } from 'zod';

export const revisaoSchema = z.number().int().min(1).max(2147483647);

/** Motivo da DOF (rascunho, encaminhamento, recolhimento e devolução); a mensagem difere da DTC. */
export const motivoLancamentosDofSchema = z.string().trim().min(1, 'Informe o motivo dos lançamentos.').max(2000);

/** Motivo da DTC (alteração, devolução e última devolução); a mensagem difere da DOF. */
export const motivoAlteracaoDtcSchema = z.string().trim().min(1, 'Informe o motivo da alteração.').max(2000);

/** Prova de fonte e de relatório: SHA-256 em hexadecimal minúsculo, a mesma na DOF e na DTC. */
export const hashSha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/);

/** Regra de cálculo que produziu o resultado; o motor ainda só publica regras provisórias. */
export const referenciaRegraCalculoSchema = z.strictObject({
  codigo: z.string().min(1),
  versao: z.string().min(1),
  classificacao: z.literal('provisoria'),
});

/** Aviso do motor de cálculo, opcionalmente ligado a um período ou a um ano. */
export const avisoCalculoSchema = z.strictObject({
  codigo: z.string(),
  mensagem: z.string(),
  periodo: z.number().int().optional(),
  ano: z.number().int().optional(),
});

/** Envelope da emissão (DOF e DTC): regra, modelo e aprovação formal vigentes no ato. */
export const regraEmissaoSchema = z.strictObject({
  id: z.uuid(),
  codigo: z.string().min(1),
  versao: z.string().min(1),
});
export const templateEmissaoSchema = z.strictObject({ id: z.uuid(), versao: z.string().min(1) });
export const aprovacaoEmissaoSchema = z.strictObject({
  id: z.uuid(),
  aprovadoPor: z.string().min(1),
  referenciaDecisao: z.string().min(1),
  aprovadoEm: z.iso.datetime(),
});

const assinaturaEmissaoSchema = z.strictObject({ id: z.uuid(), nome: z.string().min(1) });
export const assinaturasEmissaoSchema = z.strictObject({
  autor: assinaturaEmissaoSchema,
  conferente: assinaturaEmissaoSchema,
  emitente: assinaturaEmissaoSchema,
});
