import { z } from 'zod';
import { paginaConferidosDofSchema } from './rascunho-dof';

export const abaDocumentosSchema = z.enum(['rascunhos', 'encaminhadas', 'devolvidas', 'conferidas']);
export const ordemDocumentosSchema = z.enum(['nome', 'matricula', 'autor', 'situacao', 'atualizadoEm']);
export const consultaListaDocumentosSchema = z.strictObject({
  grupo: z.enum(['DOF', 'DTC']),
  aba: abaDocumentosSchema.default('rascunhos'),
  tipo: z.enum(['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS']).optional(),
  ordem: ordemDocumentosSchema.default('atualizadoEm'),
  direcao: z.enum(['asc', 'desc']).default('desc'),
  limite: z.coerce.number().int().min(1).max(50).default(50),
  pagina: z.coerce.number().int().min(1).max(1000000).default(1),
}).refine((dados) => dados.grupo === 'DTC' || !dados.tipo, 'Tipo DTC só pode ser usado no grupo DTC.');

/** O que o usuário da sessão pode fazer no item: matriz (perfilPermiteAcao) e regra de linha da API. */
export const acoesDocumentoSchema = z.strictObject({
  editar: z.boolean(),
  conferir: z.boolean(),
  devolver: z.boolean(),
  emitir: z.boolean(),
  retirarEncaminhamento: z.boolean(),
});

/** Motivo por que a emissão de um item não é possível agora (contracts/listas-documentos.md §1; FR-017). */
export const motivoInelegibilidadeSchema = z.enum(['dados_mudaram', 'modelo_sem_aprovacao', 'encaminhamento_aberto', 'pendencias']);

/** Encaminhamento ativo do item: destinatário e data. */
export const encaminhamentoItemListaSchema = z.strictObject({
  destinatarioNome: z.string(),
  encaminhadoEm: z.iso.datetime(),
});

/** Última devolução do item: quem e quando, nunca o motivo (lido sob demanda, com auditoria; FR-021). */
export const devolucaoItemListaSchema = z.strictObject({
  devolvidoPorNome: z.string(),
  devolvidoEm: z.iso.datetime(),
});

/** Conferência vigente, com a indicação literal de que o próprio autor conferiu (FR-015b). */
export const conferenciaItemListaSchema = z.strictObject({
  conferidoPorNome: z.string(),
  conferidoEm: z.iso.datetime(),
  peloAutor: z.boolean(),
});

/** Elegibilidade da emissão, calculada na leitura; os inelegíveis continuam na lista (FR-017). */
export const emissaoItemListaSchema = z.strictObject({
  elegivel: z.boolean(),
  motivo: motivoInelegibilidadeSchema.nullable(),
});

/** Campos da fatia 5 comuns a GET /documentos/lista e GET /dtc (contracts/listas-documentos.md §1-§2). */
export const camposFilaDocumentoSchema = z.strictObject({
  encaminhamento: encaminhamentoItemListaSchema.nullable(),
  devolucao: devolucaoItemListaSchema.nullable(),
  conferencia: conferenciaItemListaSchema.nullable(),
  emissao: emissaoItemListaSchema.nullable(),
});

export const listaDocumentosSchema = z.strictObject({
  itens: z.array(z.strictObject({
    id: z.uuid(),
    pessoaId: z.uuid(),
    vinculoId: z.uuid(),
    tipo: z.enum(['DOF', 'DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS']),
    nome: z.string(),
    matricula: z.string(),
    numeroVinculo: z.number().int().min(1),
    autorNome: z.string(),
    situacao: abaDocumentosSchema,
    revisao: z.number().int().positive(),
    atualizadoEm: z.iso.datetime(),
    somenteLeitura: z.boolean(),
    /** Mantido por compatibilidade até a fatia 11; os campos abaixo o substituem. */
    conferenciaDof: paginaConferidosDofSchema.shape.itens.element.nullable(),
    acoes: acoesDocumentoSchema,
    ...camposFilaDocumentoSchema.shape,
  })),
  contagens: z.strictObject({
    rascunhos: z.number().int().nonnegative(),
    encaminhadas: z.number().int().nonnegative(),
    devolvidas: z.number().int().nonnegative(),
    conferidas: z.number().int().nonnegative(),
  }),
  pagina: z.number().int().positive(),
  totalPaginas: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});

export type AbaDocumentos = z.infer<typeof abaDocumentosSchema>;
export type ConsultaListaDocumentos = z.infer<typeof consultaListaDocumentosSchema>;
export type ListaDocumentos = z.infer<typeof listaDocumentosSchema>;
export type AcoesDocumento = z.infer<typeof acoesDocumentoSchema>;
export type MotivoInelegibilidade = z.infer<typeof motivoInelegibilidadeSchema>;
export type CamposFilaDocumento = z.infer<typeof camposFilaDocumentoSchema>;
