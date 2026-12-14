// Rotas da importação da base de 18 tabelas (spec 003, contracts/importacoes-api.md, seções 1 a 3, 5 e 6).
import { z } from 'zod';
import { NOMES_PLANILHAS } from './planilhas';

export const SITUACOES_CARGA_BASE = [
  'conferindo',
  'conferida',
  'gravando',
  'gravada',
  'interrompida',
  'desfazendo',
  'desfeita',
  'descartada',
  'recusada',
  'validada',
  'falhou',
] as const;
export const situacaoCargaBaseSchema = z.enum(SITUACOES_CARGA_BASE);
export type SituacaoCargaBase = z.infer<typeof situacaoCargaBaseSchema>;

export const FASES_CARGA_BASE = [
  'recebendo',
  'lendo',
  'chaves',
  'integridade',
  'coerencia',
  'recalculo',
  'area',
  'comparacao',
  'gravando',
  'desfazendo',
] as const;
export const faseCargaBaseSchema = z.enum(FASES_CARGA_BASE);

const dataIso = z.iso.date();
const instante = z.iso.datetime({ offset: true });
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

/** Consulta do envio: a data de corte é obrigatória quando o pacote não traz manifesto (FR-005). */
export const envioImportacaoConsultaSchema = z.strictObject({ dataCorte: dataIso.optional() });

export const respostaEnvioImportacaoSchema = z.strictObject({
  id: z.uuid(),
  situacao: z.literal('conferindo'),
});
export type RespostaEnvioImportacao = z.infer<typeof respostaEnvioImportacaoSchema>;

/** Corpo do 409 quando outra carga está ativa (FR-046). */
export const cargaAtivaSchema = z.strictObject({
  id: z.uuid(),
  situacao: situacaoCargaBaseSchema,
  fase: faseCargaBaseSchema.nullable(),
});
export type CargaAtiva = z.infer<typeof cargaAtivaSchema>;

export const listaImportacoesConsultaSchema = z.strictObject({
  limite: z.coerce.number().int().min(1).max(50).default(20),
  cursor: instante.optional(),
  situacao: situacaoCargaBaseSchema.optional(),
});

const contador = z.number().int().min(0);

export const cargaBaseResumoSchema = z.strictObject({
  id: z.uuid(),
  canal: z.enum(['arquivo', 'api']),
  formato: z.enum(['base18', 'pacote6']),
  situacao: situacaoCargaBaseSchema,
  fase: faseCargaBaseSchema.nullable(),
  responsavel: z.string().nullable(),
  iniciadaEm: instante,
  concluidaEm: instante.nullable(),
  dataCorte: dataIso.nullable(),
  totais: z.strictObject({
    lidas: contador,
    incluir: contador,
    alterar: contador,
    inalteradas: contador,
    rejeitadas: contador,
    comAviso: contador,
    divergentes: contador,
    removidas: contador,
  }),
  problemas: z.strictObject({ rejeitadas: contador, divergentes: contador, avisos: contador }),
  podeDesfazer: z.boolean(),
  motivoNaoDesfaz: z.string().nullable(),
  retomaCargaId: z.uuid().nullable(),
  retomadaPorCargaId: z.uuid().nullable(),
});
export type CargaBaseResumo = z.infer<typeof cargaBaseResumoSchema>;

export const paginaImportacoesSchema = z.strictObject({
  itens: z.array(cargaBaseResumoSchema),
  proximoCursor: instante.nullable(),
});
export type PaginaImportacoes = z.infer<typeof paginaImportacoesSchema>;

const planilhaSchema = z.enum(NOMES_PLANILHAS);

export const arquivoCargaSchema = z.strictObject({
  nome: z.string(),
  planilha: z.string(),
  ano: z.number().int().nullable(),
  linhas: contador.nullable(),
  bytes: contador.nullable(),
});

export const progressoCargaSchema = z.strictObject({
  planilha: z.string(),
  fase: z.string(),
  linhasTotal: contador,
  linhasFeitas: contador,
  lotesTotal: contador,
  lotesFeitos: contador,
  atualizadoEm: instante,
});

export const contagemCargaSchema = z.strictObject({
  planilha: planilhaSchema,
  lidas: contador,
  normalizadas: contador,
  rejeitadasDiretas: contador,
  rejeitadasCascata: contador,
  comAviso: contador,
  incluir: contador,
  alterar: contador,
  inalteradas: contador,
  divergentes: contador,
  removidas: contador,
});

const versaoCorrespondencia = z.number().int().min(1).nullable();

export const cargaBaseDetalheSchema = cargaBaseResumoSchema.extend({
  arquivos: z.array(arquivoCargaSchema),
  progresso: z.array(progressoCargaSchema),
  contagens: z.array(contagemCargaSchema),
  porRegra: z.array(z.strictObject({ regra: z.string(), efeito: z.string(), linhas: contador })),
  versoes: z.strictObject({
    depara: z.number().int().nullable(),
    catalogo: z.number().int().nullable(),
    correspondencias: z.strictObject({
      afastamento: versaoCorrespondencia,
      ferias_status: versaoCorrespondencia,
      cod_vinculo: versaoCorrespondencia,
      tipo_mudanca: versaoCorrespondencia,
    }),
  }),
  resumoPacote: sha256.nullable(),
  manifesto: z.boolean().nullable(),
  modo: z.literal('completa'),
  canceladoPor: z.string().nullable(),
  canceladoEm: instante.nullable(),
  motivoInterrupcao: z.string().nullable(),
  motivoDescarte: z.string().nullable(),
  motivoRecusa: z.string().nullable(),
  desfeitaPor: z.string().nullable(),
  desfeitaEm: instante.nullable(),
  desfazerMotivo: z.string().nullable(),
  podeGravar: z.boolean(),
  motivoNaoGrava: z.string().nullable(),
});
export type CargaBaseDetalhe = z.infer<typeof cargaBaseDetalheSchema>;

/** Resposta do cancelar e do descartar: a situação atual; o efeito aparece no detalhe em até 1 minuto. */
export const respostaAcaoImportacaoSchema = z.strictObject({ id: z.uuid(), situacao: situacaoCargaBaseSchema });
export type RespostaAcaoImportacao = z.infer<typeof respostaAcaoImportacaoSchema>;
