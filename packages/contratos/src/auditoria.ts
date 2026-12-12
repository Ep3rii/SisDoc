// Consulta e exportação da auditoria administrativa (fatia 9; contracts/auditoria.md). As frases dos eventos ficam em
// frases-auditoria.ts.
import { z } from 'zod';
import { numeroEmissaoBuscaSchema } from './emissao';
import { limitePaginaSchema } from './paginacao';

export const MENSAGEM_AUDITORIA_SEM_PERIODO =
  'Informe um período de até 92 dias ou filtre por usuário, matrícula ou documento.';
/** Janela máxima, em dias corridos (de e até incluídos), da consulta só por período ou por ação (R9). */
export const JANELA_AUDITORIA_DIAS = 92;

/**
 * Filtros da auditoria (fatia 9; contracts/auditoria.md §1; R9): período em dias de São Paulo, usuário (matrícula do
 * operador), ação, documento (UUID ou número "N° 12P/2026") e matrícula do servidor.
 */
const filtrosAuditoria = {
  de: z.iso.date().optional(),
  ate: z.iso.date().optional(),
  usuario: z.string().trim().min(1).max(40).optional(),
  acao: z
    .string()
    .regex(/^[a-z_]{3,80}$/)
    .optional(),
  documento: z.union([z.uuid(), numeroEmissaoBuscaSchema]).optional(),
  matricula: z.string().trim().min(1).max(15).optional(),
};
type FiltrosAuditoria = { [K in keyof typeof filtrosAuditoria]?: string };

const dias = (de: string, ate: string) =>
  Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86400000) + 1;

/**
 * Sem usuário, matrícula nem documento, a consulta exige de e até, com até 92 dias. A listagem sem nenhum filtro
 * continua como antes (cursor e limite; tests/fundacao.test.ts); a exportação sempre exige filtro.
 */
function regraAuditoria(exigirFiltro: boolean) {
  return (dados: FiltrosAuditoria, contexto: z.RefinementCtx) => {
    if (dados.de && dados.ate && dados.de > dados.ate) {
      contexto.addIssue({
        code: 'custom',
        path: ['ate'],
        message: 'A data inicial deve ser anterior ou igual à final.',
      });
      return;
    }
    if (dados.usuario || dados.matricula || dados.documento) return;
    const algum = Boolean(dados.de || dados.ate || dados.acao);
    if (!algum && !exigirFiltro) return;
    if (!dados.de || !dados.ate || dias(dados.de, dados.ate) > JANELA_AUDITORIA_DIAS) {
      contexto.addIssue({ code: 'custom', path: ['de'], message: MENSAGEM_AUDITORIA_SEM_PERIODO });
    }
  };
}

export const paginaAuditoriaQuerySchema = z
  .strictObject({
    // O refine roda mesmo depois de a regex falhar (Zod 4): só converte o que já são algarismos.
    cursor: z
      .string()
      .regex(/^[1-9]\d{0,18}$/)
      .refine((valor) => /^[1-9]\d{0,18}$/.test(valor) && BigInt(valor) <= 9223372036854775807n)
      .optional(),
    limite: limitePaginaSchema,
    ...filtrosAuditoria,
  })
  .superRefine(regraAuditoria(false));

/** `GET /admin/auditoria/exportacao` (§2): os mesmos filtros, sem cursor nem limite. */
export const exportacaoAuditoriaQuerySchema = z.strictObject(filtrosAuditoria).superRefine(regraAuditoria(true));

/** Alvo legível do evento ("DOF N° 12P/2026", "matrícula 15-1", "documento excluído"), sem nome de servidor. */
export const alvoAuditoriaSchema = z.strictObject({
  tipo: z.enum(['documento', 'emissao', 'pessoa', 'usuario', 'carga', 'outro']),
  rotulo: z.string().nullable(),
});

/** Evento da auditoria (§1): frase, nome e matrícula do usuário e alvo; nunca `detalhes` nem `ip`. */
export const itemAuditoriaSchema = z.strictObject({
  id: z.string(),
  em: z.iso.datetime(),
  acao: z.string(),
  frase: z.string(),
  entidade: z.string(),
  /** Máscara atual: só o alvo administrativo (usuário) aparece. */
  entidadeId: z.uuid().nullable(),
  usuarioId: z.uuid().nullable(),
  usuarioNome: z.string().nullable(),
  usuarioMatricula: z.string().nullable(),
  alvo: alvoAuditoriaSchema.nullable(),
});

export const paginaAuditoriaSchema = z.strictObject({
  itens: z.array(itemAuditoriaSchema),
  proximoCursor: z.string().nullable(),
});

export type PaginaAuditoria = z.infer<typeof paginaAuditoriaSchema>;
export type ItemAuditoria = z.infer<typeof itemAuditoriaSchema>;
export type ConsultaAuditoria = z.infer<typeof paginaAuditoriaQuerySchema>;
export type FiltrosConsultaAuditoria = z.infer<typeof exportacaoAuditoriaQuerySchema>;
