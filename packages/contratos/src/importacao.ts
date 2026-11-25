import { z } from 'zod';

// Contratos da importação antiga removidos na spec 000-baseline (T029): a importação única usa
// `carga.ts` e `modelo.ts`. Resta só o identificador abaixo, usado pelo histórico editável que
// sai na Fase 5 (T041); este arquivo é removido junto.

export const origemImportacaoSchema = z.string().trim().toLowerCase().regex(
  /^[a-z0-9][a-z0-9_.-]{0,62}$/,
  'A origem deve ter até 63 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado.',
);
