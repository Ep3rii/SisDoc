// Campos comuns aos contratos de documento. Ficam fora do index.ts de propósito: são peças internas dos
// esquemas públicos, e exportá-las ampliaria a superfície pública do pacote.
import { z } from 'zod';

export const revisaoSchema = z.number().int().min(1).max(2147483647);

/** Motivo da DOF (rascunho, encaminhamento, recolhimento e devolução); a mensagem difere da DTC. */
export const motivoLancamentosDofSchema = z.string().trim().min(1, 'Informe o motivo dos lançamentos.').max(2000);

/** Motivo da DTC (alteração, devolução e última devolução); a mensagem difere da DOF. */
export const motivoAlteracaoDtcSchema = z.string().trim().min(1, 'Informe o motivo da alteração.').max(2000);
