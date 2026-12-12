import { z } from 'zod';
import { canalCargaSchema, situacaoCargaSchema } from './carga';
import { tipoDtcSchema } from './dtc';
import { abaDocumentosSchema } from './lista-documentos';

/**
 * Pendências do Início, "Continuar de onde parei" e painel do admin (fatia 8; specs/002-telas-operador/contracts/
 * pendencias.md; research.md R8 e R11). Só números, identificadores, datas e situações: nenhum nome nas pendências
 * e no painel; nos recentes, o nome existe só na resposta, nunca no armazenamento do navegador.
 */
const quantidade = z.number().int().nonnegative();

/**
 * Contagem de um cartão por grupo; `unicoDocumentoId` preenchido só (e sempre) quando DOF + DTC = 1. `tiposDtc`: os
 * tipos das DTCs contadas, sem repetir e em ordem (vazio só quando DTC = 0), para o aviso do modelo sem aprovação
 * (FR-018) citar só os tipos que o cartão tem de fato.
 */
export const contagemPendenciaSchema = z
  .strictObject({
    DOF: quantidade,
    DTC: quantidade,
    unicoDocumentoId: z.uuid().nullable(),
    tiposDtc: z.array(tipoDtcSchema).max(3),
  })
  .refine((contagem) => (contagem.DOF + contagem.DTC === 1) === (contagem.unicoDocumentoId !== null), {
    message: 'O documento único só existe quando o cartão tem exatamente um documento.',
  })
  .refine(
    (contagem) =>
      contagem.DTC > 0 === contagem.tiposDtc.length > 0 &&
      new Set(contagem.tiposDtc).size === contagem.tiposDtc.length &&
      contagem.tiposDtc.length <= contagem.DTC,
    {
      message: 'Os tipos de DTC do cartão precisam corresponder às DTCs contadas.',
    },
  );

/** `GET /pendencias` (§1): filas nulas para quem a matriz não dá a ação (o admin recebe todas nulas). */
export const pendenciasSchema = z.strictObject({
  meusRascunhos: contagemPendenciaSchema.nullable(),
  devolvidasAMim: contagemPendenciaSchema.nullable(),
  encaminhadasPorMim: contagemPendenciaSchema.nullable(),
  /** Só quem tem `receber_encaminhamento`. */
  aguardandoMinhaConferencia: contagemPendenciaSchema.nullable(),
  /** Só quem tem `emitir`: conferidos no escopo de emissão da sessão, com a fonte inalterada. */
  prontasParaEmitir: contagemPendenciaSchema.nullable(),
  /** Idem, com a fonte alterada depois da conferência (inelegíveis: "Dados mudaram: devolver"). */
  prontasComDadosAlterados: contagemPendenciaSchema.nullable(),
  /** Aprovação formal do modelo vigente de cada tipo (FR-018), a mesma condição da emissão. */
  modeloAprovado: z.strictObject({
    DOF: z.boolean(),
    DTC_IPAM: z.boolean(),
    DTC_COMISSIONADO: z.boolean(),
    DTC_INSS: z.boolean(),
  }),
});

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** Item de `GET /recentes` (§2): `s:{pessoaId}[:{vinculoId}]`, `d:{documentoId}` (DOF) ou `t:{documentoId}` (DTC). */
export const itemRecenteSchema = z.string().regex(new RegExp(`^(?:s:${UUID}(?::${UUID})?|[dt]:${UUID})$`));
/** Consulta de `GET /recentes`: até 5 itens (parâmetros `item` repetidos). */
export const consultaRecentesSchema = z.array(itemRecenteSchema).max(5);

/** Situação de um documento recente: a aba da lista em que ele está (abre na revisão quando `conferidas`). */
export const situacaoRecenteSchema = abaDocumentosSchema;

/** Resposta de `GET /recentes` (§2): rótulos só aqui; itens sem acesso ou inexistentes em `descartados`. */
export const recentesSchema = z.strictObject({
  itens: z
    .array(
      z.strictObject({
        item: itemRecenteSchema,
        /** "Nome · matrícula 15 · vínculo 1" (servidor) ou "DOF · Nome · matrícula 15 · vínculo 1" (documento). */
        rotulo: z.string().min(1),
        /** Aba do documento (`situacaoRecenteSchema`); `null` para o servidor. */
        situacao: z.string().nullable(),
      }),
    )
    .max(5),
  descartados: z.array(itemRecenteSchema).max(5),
});

/**
 * Item guardado no navegador em `sisdoc:recentes:{usuarioId}` (R11; FR-024): só identificadores e a data em que foi
 * aberto. `v` (vínculo) só no servidor. Qualquer outro campo invalida a leitura (nada de nome, CPF ou termo).
 */
export const recenteArmazenadoSchema = z.union([
  z.strictObject({ t: z.literal('servidor'), id: z.uuid(), v: z.uuid().optional(), em: z.iso.datetime() }),
  z.strictObject({ t: z.enum(['dof', 'dtc']), id: z.uuid(), em: z.iso.datetime() }),
]);
export const recentesArmazenadosSchema = z.array(recenteArmazenadoSchema).max(5);

/** Situação da atualização automática no painel: derivada da configuração do serviço e de `pull_estado`. */
export const situacaoAtualizacaoPainelSchema = z.enum([
  'nao_configurada',
  'suspensa',
  'com_falha',
  'atrasada',
  'em_dia',
]);

/** `GET /admin/painel` (§3): só contagens e datas, sem dado pessoal. */
export const painelAdminSchema = z.strictObject({
  ultimaCarga: z
    .strictObject({
      id: z.uuid(),
      canal: canalCargaSchema,
      em: z.iso.datetime(),
      situacao: situacaoCargaSchema,
      ocorrencias: quantidade,
    })
    .nullable(),
  atualizacaoAutomatica: z.strictObject({
    configurada: z.boolean(),
    proximaEm: z.iso.datetime().nullable(),
    situacao: situacaoAtualizacaoPainelSchema,
  }),
  /** `seguranca.usuario.bloqueado_ate > now()`. */
  usuariosBloqueados: quantidade,
  /** "Com falha" = pendente com falha registrada (`erro_sanitizado`); não existe status de falha gravado. */
  exclusoes: z.strictObject({ pendentes: quantidade, comFalha: quantidade }),
});

export type ContagemPendencia = z.infer<typeof contagemPendenciaSchema>;
export type Pendencias = z.infer<typeof pendenciasSchema>;
export type ItemRecente = z.infer<typeof itemRecenteSchema>;
export type SituacaoRecente = z.infer<typeof situacaoRecenteSchema>;
export type Recentes = z.infer<typeof recentesSchema>;
export type RecenteArmazenado = z.infer<typeof recenteArmazenadoSchema>;
export type SituacaoAtualizacaoPainel = z.infer<typeof situacaoAtualizacaoPainelSchema>;
export type PainelAdmin = z.infer<typeof painelAdminSchema>;
