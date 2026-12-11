import { z } from 'zod';
import { resultadoCalculoDofSchema, solicitarCalculoDofSchema } from './calculo';
import { cpfSchema, tipoDocumentoSchema } from './dominio';
import { normalizarNomeBusca } from './identificadores';
import { limitePaginaSchema } from './paginacao';
import { numeroProcessoSchema } from './processo';
import { blocoRascunhoDofSchema } from './blocos-dof';
import { revisaoSchema } from './internos/campos-documento';
import { dadosFontePreviaDofSchema, provaFonteDofSchema } from './previa-dof';

const motivoSchema = z.string().trim().min(1, 'Informe o motivo.').max(2000);

export const grupoHistoricoSchema = z.enum(['DOF', 'DTC']);
export type GrupoHistorico = z.infer<typeof grupoHistoricoSchema>;

/**
 * Começo da mensagem da API quando a emissão é recusada por falta de aprovação formal do modelo (409). A web reconhece a
 * recusa por esse prefixo; o texto completo fica na API.
 */
export const PREFIXO_EMISSAO_SEM_APROVACAO = 'Emissão operacional bloqueada';

export const chaveIdempotenciaSchema = z.string().regex(/^[A-Za-z0-9._:-]{16,200}$/);

/**
 * Emissão da DOF. Documento conferido: revisão e prova da fonte, como antes. Documento em rascunho
 * (emissão direta, R2): exige também a prova do relatório da pré-conferência e "Revisei a prévia".
 */
export const emitirDofSchema = z.strictObject({
  revisao: revisaoSchema,
  provaFonte: provaFonteDofSchema,
  provaRelatorio: provaFonteDofSchema.optional(),
  revisaoConfirmada: z.literal(true).optional(),
});

export const cancelarEmitidoSchema = z.strictObject({
  motivo: motivoSchema,
  confirmar: z.literal(true),
});

export const copiarEmitidoSchema = z.strictObject({
  confirmar: z.literal(true),
});

export const consultaHistoricoSchema = z.strictObject({
  tipo: grupoHistoricoSchema,
  escopo: z.enum(['proprio', 'todos']).default('proprio'),
});

export const statusPdfSchema = z.enum(['pendente', 'processando', 'concluido', 'falhou']);

/** Quem conferiu: outra pessoa (coordenador), o próprio autor em ato anterior, ou ninguém (emissão direta). */
export const conferenciaEmissaoSchema = z.enum(['autor', 'coordenador', 'sem_conferencia']);
export type ConferenciaEmissao = z.infer<typeof conferenciaEmissaoSchema>;

const assinaturaSnapshotSchema = z.strictObject({
  id: z.uuid(),
  nome: z.string().min(1),
});

export const fonteEmissaoDofSchema = dadosFontePreviaDofSchema.omit({
  documentoId: true,
  revisao: true,
  provaFonte: true,
});

export const snapshotEmissaoDofSchema = z
  .strictObject({
    classificacao: z.literal('emissao'),
    tipo: z.literal('DOF'),
    documentoId: z.uuid(),
    emissaoId: z.uuid(),
    revisao: revisaoSchema,
    numero: z.number().int().min(1),
    ano: z.number().int().min(1).max(9999),
    numeroFormatado: z.string().min(1),
    emitidoEm: z.iso.datetime(),
    dataEmissao: z.iso.date(),
    nome: z.string().min(1),
    matricula: z.string().min(1),
    fonte: fonteEmissaoDofSchema,
    entrada: solicitarCalculoDofSchema,
    resultado: resultadoCalculoDofSchema,
    blocos: z.array(blocoRascunhoDofSchema).max(200),
    processo: numeroProcessoSchema,
    regra: z.strictObject({ id: z.uuid(), codigo: z.string().min(1), versao: z.string().min(1) }),
    template: z.strictObject({ id: z.uuid(), versao: z.string().min(1) }),
    aprovacao: z.strictObject({
      id: z.uuid(),
      aprovadoPor: z.string().min(1),
      referenciaDecisao: z.string().min(1),
      aprovadoEm: z.iso.datetime(),
    }),
    assinaturas: z.strictObject({
      autor: assinaturaSnapshotSchema,
      conferente: assinaturaSnapshotSchema,
      emitente: assinaturaSnapshotSchema,
    }),
  })
  .superRefine((dados, contexto) => {
    if (dados.nome !== dados.fonte.nome || dados.matricula !== dados.fonte.matricula) {
      contexto.addIssue({ code: 'custom', message: 'A identidade do snapshot é inconsistente.' });
    }
    if (
      dados.entrada.inicio !== dados.resultado.periodo.inicioInformado ||
      dados.entrada.fim !== dados.resultado.periodo.fim
    ) {
      contexto.addIssue({ code: 'custom', message: 'O período do snapshot é inconsistente.' });
    }
  });

export const situacaoEmissaoSchema = z.strictObject({
  emissaoId: z.uuid(),
  documentoId: z.uuid(),
  tipo: tipoDocumentoSchema,
  numero: z.string().min(1),
  emitidoEm: z.iso.datetime(),
  emitidoPorNome: z.string(),
  status: z.enum(['emitido', 'cancelado']),
  canceladoEm: z.iso.datetime().nullable(),
  pdf: z.strictObject({
    status: statusPdfSchema,
    tentativas: z.number().int().min(0),
    erro: z.string().nullable(),
    disponivel: z.boolean(),
  }),
  /** Conferência literal, derivada na leitura (contracts/permissoes-e-emissao.md §6); nada disso é gravado. */
  autorNome: z.string(),
  conferencia: conferenciaEmissaoSchema,
  conferidoPorNome: z.string().nullable(),
  conferidoEm: z.iso.datetime().nullable(),
});

export const itemHistoricoSchema = situacaoEmissaoSchema.extend({
  nome: z.string().nullable(),
  matricula: z.string().nullable(),
  revisao: revisaoSchema,
  podeCopiar: z.boolean(),
  podeCancelar: z.boolean(),
  podeBaixar: z.boolean(),
  podeExcluir: z.boolean(),
});

export const historicoEmissoesSchema = z.strictObject({
  grupo: grupoHistoricoSchema,
  escopo: z.enum(['proprio', 'todos']),
  itens: z.array(itemHistoricoSchema).max(50),
});

/**
 * Número de emissão na busca (fatia 9; contracts/emitidos-busca.md): `[N°] n[P][/aaaa]`. O formato real é
 * "N° {n}{sufixo}/{ano}", com sufixo P na DOF e vazio na DTC (research.md R7; P2).
 */
export const NUMERO_EMISSAO_BUSCA = /^(?:N[°º]\s*)?(\d{1,9})(P?)(?:\/(\d{4}))?$/i;
export const numeroEmissaoBuscaSchema = z
  .string()
  .trim()
  .regex(NUMERO_EMISSAO_BUSCA, 'Informe o número no formato N° 12P/2026, 12P/2026 ou 12.');

/** Interpreta o número: `P` só na DOF; sem ano, todos os anos. Fora do formato, `null`. */
export function interpretarNumeroEmissao(
  texto: string,
): { numero: number; somenteDof: boolean; ano: number | null } | null {
  const achado = NUMERO_EMISSAO_BUSCA.exec(texto.trim());
  if (!achado) return null;
  return { numero: Number(achado[1]), somenteDof: achado[2] !== '', ano: achado[3] ? Number(achado[3]) : null };
}

export const MENSAGEM_TODAS_SEM_FILTRO = 'Informe um número, um termo ou um período para buscar em todas as emissões.';
const tiposDoGrupo = { DOF: ['DOF'], DTC: ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] } as const;

/**
 * Consulta de `GET /emissoes` (fatia 9; contracts/emitidos-busca.md; R7). `q` segue as regras da busca de
 * servidores (nome com 3 letras, CPF válido, matrícula de até 15); o escopo `todos` exige número, termo ou período.
 */
export const consultaEmissoesSchema = z
  .strictObject({
    escopo: z.enum(['proprio', 'todos']).default('proprio'),
    grupo: grupoHistoricoSchema.optional(),
    tipo: tipoDocumentoSchema.optional(),
    situacao: z.enum(['emitido', 'cancelado']).optional(),
    numero: numeroEmissaoBuscaSchema.optional(),
    q: z
      .string()
      .trim()
      .min(1)
      .max(200)
      // eslint-disable-next-line no-control-regex -- recusa caracteres de controle ASCII no texto de busca
      .regex(/^[^\x00-\x1f\x7f]+$/)
      .optional(),
    tipoBusca: z.enum(['nome', 'cpf', 'matricula']).optional(),
    de: z.iso.date().optional(),
    ate: z.iso.date().optional(),
    cursor: z.uuid().optional(),
    limite: limitePaginaSchema,
  })
  .superRefine((dados, contexto) => {
    if (dados.de && dados.ate && dados.de > dados.ate) {
      contexto.addIssue({
        code: 'custom',
        path: ['ate'],
        message: 'A data inicial deve ser anterior ou igual à final.',
      });
    }
    if (dados.grupo && dados.tipo && !(tiposDoGrupo[dados.grupo] as readonly string[]).includes(dados.tipo)) {
      contexto.addIssue({ code: 'custom', path: ['tipo'], message: 'O tipo não pertence ao grupo escolhido.' });
    }
    const numero = dados.numero ? interpretarNumeroEmissao(dados.numero) : null;
    if (numero?.somenteDof && (dados.grupo === 'DTC' || (dados.tipo && dados.tipo !== 'DOF'))) {
      contexto.addIssue({
        code: 'custom',
        path: ['numero'],
        message: 'O sufixo P identifica a DOF; confira o grupo ou o tipo.',
      });
    }
    if (dados.tipoBusca && dados.q === undefined) {
      contexto.addIssue({ code: 'custom', path: ['q'], message: 'Informe o termo de busca.' });
    }
    if (dados.q !== undefined) {
      if (dados.tipoBusca === 'nome' && normalizarNomeBusca(dados.q).length < 3) {
        contexto.addIssue({
          code: 'custom',
          path: ['q'],
          message: 'Informe ao menos três caracteres para buscar por nome.',
        });
      }
      if (dados.tipoBusca === 'cpf' && !cpfSchema.safeParse(dados.q).success) {
        contexto.addIssue({ code: 'custom', path: ['q'], message: 'Informe um CPF válido.' });
      }
      if (dados.tipoBusca === 'matricula' && dados.q.length > 15) {
        contexto.addIssue({ code: 'custom', path: ['q'], message: 'Matrícula excede o limite permitido.' });
      }
    }
    if (dados.escopo === 'todos' && !dados.numero && dados.q === undefined && !dados.de && !dados.ate) {
      contexto.addIssue({ code: 'custom', path: ['escopo'], message: MENSAGEM_TODAS_SEM_FILTRO });
    }
  });

/**
 * Item da busca: o do histórico (situação, conferência literal de permissoes-e-emissao §6 e as flags da regra atual)
 * mais `exclusaoEmAndamento`, que só chega ao admin (para os demais, a linha com exclusão pendente fica oculta).
 */
export const itemEmissaoSchema = itemHistoricoSchema.extend({
  exclusaoEmAndamento: z.boolean(),
});

export const paginaEmissoesSchema = z.strictObject({
  itens: z.array(itemEmissaoSchema).max(50),
  proximoCursor: z.uuid().nullable(),
});

export const resultadoCopiaEmitidoSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  origemEmissaoId: z.uuid(),
});

export const excluirDocumentoSchema = z.strictObject({
  revisao: revisaoSchema,
  motivo: z.string().trim().min(15).max(2000),
  confirmacao: z.string().min(1).max(100),
});

export const resultadoExclusaoDocumentoSchema = z.strictObject({
  solicitacaoId: z.uuid(),
  estado: z.enum(['pendente', 'concluido']),
  numero: z.string().nullable(),
});

export type ExcluirDocumento = z.infer<typeof excluirDocumentoSchema>;
export type ResultadoExclusaoDocumento = z.infer<typeof resultadoExclusaoDocumentoSchema>;
export type EmitirDof = z.infer<typeof emitirDofSchema>;
export type CancelarEmitido = z.infer<typeof cancelarEmitidoSchema>;
export type ConsultaHistorico = z.infer<typeof consultaHistoricoSchema>;
export type ConsultaEmissoes = z.infer<typeof consultaEmissoesSchema>;
export type ItemEmissao = z.infer<typeof itemEmissaoSchema>;
export type PaginaEmissoes = z.infer<typeof paginaEmissoesSchema>;
export type SnapshotEmissaoDof = z.infer<typeof snapshotEmissaoDofSchema>;
export type SituacaoEmissao = z.infer<typeof situacaoEmissaoSchema>;
export type ItemHistorico = z.infer<typeof itemHistoricoSchema>;
export type HistoricoEmissoes = z.infer<typeof historicoEmissoesSchema>;
export type ResultadoCopiaEmitido = z.infer<typeof resultadoCopiaEmitidoSchema>;
