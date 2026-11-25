// Consulta do cadastro no modelo de dados alvo (spec 000-baseline, US3):
// pessoa (CPF) → matrícula → vínculo (matrícula + número) → dependentes e históricos.
import { z } from 'zod';
import { cpfSchema } from './dominio';
import { normalizarNomeBusca } from './identificadores';
import { limitePaginaSchema } from './paginacao';

const tipoBuscaSchema = z.enum(['nome', 'cpf', 'matricula']);

export const buscarServidoresQuerySchema = z.strictObject({
  q: z.string().trim().min(1).max(200).regex(/^[^\x00-\x1f\x7f]+$/).optional(),
  tipo: tipoBuscaSchema.optional(),
  cursor: z.uuid().optional(),
  limite: limitePaginaSchema.prefault('50'),
}).superRefine((dados, contexto) => {
  if (!dados.q) {
    if (dados.tipo) contexto.addIssue({ code: 'custom', path: ['q'], message: 'Informe o termo de busca.' });
    return;
  }
  if (dados.tipo === 'nome' && normalizarNomeBusca(dados.q).length < 3) {
    contexto.addIssue({ code: 'custom', path: ['q'], message: 'Informe ao menos três caracteres para buscar por nome.' });
  }
  if (dados.tipo === 'cpf' && !cpfSchema.safeParse(dados.q).success) {
    contexto.addIssue({ code: 'custom', path: ['q'], message: 'Informe um CPF válido.' });
  }
  if (dados.tipo === 'matricula' && dados.q.length > 15) {
    contexto.addIssue({ code: 'custom', path: ['q'], message: 'Matrícula excede o limite permitido.' });
  }
});

const dataOpcional = z.iso.date().nullable();
const textoOpcional = z.string().nullable();
/** Aceita texto opcional de cadastro com quebras de linha e converte vazio validado em null. */
const textoOpcionalCadastro = (maximo = 200) => z.string().trim().max(maximo)
  .regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/).nullable().transform((valor) => valor || null);
/** Exige texto cadastral não vazio, dentro do limite e sem controles ASCII. */
const textoCadastro = (maximo: number) => z.string().trim().min(1).max(maximo).regex(/^[^\x00-\x1f\x7f]+$/);

/** Uma linha por vínculo; a tela agrupa por pessoa e matrícula. */
export const paginaBuscaServidoresSchema = z.strictObject({
  itens: z.array(z.strictObject({
    pessoaId: z.uuid(),
    vinculoId: z.uuid(),
    nome: z.string(),
    cpf: cpfSchema,
    matricula: z.string(),
    numeroVinculo: z.number().int().min(1),
    situacao: z.string(),
    cargo: z.string(),
    orgao: textoOpcional,
  })),
  proximoCursor: z.uuid().nullable(),
});

export const vinculoServidorSchema = z.strictObject({
  id: z.uuid(),
  numeroVinculo: z.number().int().min(1),
  situacao: z.string(),
  categoria: textoOpcional,
  regimeJuridico: z.string(),
  tipoVinculo: textoOpcional,
  cargo: z.string(),
  classe: textoOpcional,
  nivel: textoOpcional,
  referencia: textoOpcional,
  setor: textoOpcional,
  orgao: textoOpcional,
  unidadeExercicio: textoOpcional,
  turno: textoOpcional,
  jornadaSemanal: z.number().int().nullable(),
  admissao: z.iso.date(),
  desligamento: dataOpcional,
});

export const detalheServidorSchema = z.strictObject({
  pessoa: z.strictObject({ id: z.uuid(), nome: z.string(), cpf: cpfSchema }),
  matriculas: z.array(z.strictObject({
    matricula: z.string(),
    matricula2: textoOpcional,
    vinculos: z.array(vinculoServidorSchema),
  })),
});

export const dependenteServidorSchema = z.strictObject({
  seq: z.number().int().min(1),
  nome: z.string(),
  cpf: cpfSchema.nullable(),
  parentesco: z.string(),
  dataNascimento: z.iso.date(),
});

export const fichaServidorSchema = detalheServidorSchema.extend({
  dependentes: z.array(dependenteServidorSchema),
  totalVinculos: z.number().int().nonnegative(),
  totalHistoricoFuncional: z.number().int().nonnegative(),
});

export const documentosServidorSchema = z.strictObject({
  itens: z.array(z.strictObject({
    id: z.uuid(),
    vinculoId: z.uuid(),
    matricula: z.string(),
    numeroVinculo: z.number().int().min(1),
    tipo: z.enum(['DOF', 'DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS']),
    situacao: z.enum(['rascunho', 'encaminhado', 'conferido', 'emitido', 'cancelado']),
    atualizadoEm: z.iso.datetime(),
    numero: z.string().nullable(),
    emissaoId: z.uuid().nullable(),
  })),
  proximoCursor: z.uuid().nullable(),
});

export type FichaServidor = z.infer<typeof fichaServidorSchema>;
export type DocumentosServidor = z.infer<typeof documentosServidorSchema>;
export type BuscarServidoresQuery = z.infer<typeof buscarServidoresQuerySchema>;
export type TipoBuscaServidor = z.infer<typeof tipoBuscaSchema>;
export type PaginaBuscaServidores = z.infer<typeof paginaBuscaServidoresSchema>;
export type DetalheServidor = z.infer<typeof detalheServidorSchema>;
export type VinculoServidor = z.infer<typeof vinculoServidorSchema>;
export type DependenteServidor = z.infer<typeof dependenteServidorSchema>;

/** Abas de consulta do vínculo: históricos do vínculo e dependentes da pessoa. */
export const tipoReferenciaSchema = z.enum(['historico_funcional', 'historico_financeiro', 'dependentes']);
export type TipoReferencia = z.infer<typeof tipoReferenciaSchema>;

export const referenciaServidorQuerySchema = z.strictObject({
  vinculoId: z.uuid(),
  tipo: tipoReferenciaSchema.default('historico_funcional'),
  /** Filtro opcional por tipo do histórico (ex.: FERIAS, SALARIO). */
  tipoRegistro: z.string().regex(/^[A-Z_]{3,40}$/).optional(),
  limite: limitePaginaSchema,
  cursor: z.string().regex(/^[0-9]{1,19}$/).optional(),
});

/**
 * Dados da fonte de um vínculo, usados pela consulta do cadastro e pelos editores de DOF e DTC
 * (cabeçalho e prova de revisão). `cadastro` mantém os nomes que os documentos já usam.
 */
export const referenciaServidorSchema = z.strictObject({
  pessoaId: z.uuid(),
  vinculoId: z.uuid(),
  revisaoPessoa: z.string().regex(/^[1-9][0-9]{0,18}$/),
  revisaoVinculo: z.string().regex(/^[1-9][0-9]{0,18}$/),
  cadastro: z.strictObject({
    nome: textoCadastro(200),
    cpf: cpfSchema,
    nascimento: dataOpcional,
    nomeMae: textoOpcionalCadastro(),
    nomePai: textoOpcionalCadastro(),
    pisPasep: textoOpcionalCadastro(),
    rgNumero: textoOpcionalCadastro(),
    rgOrgao: textoOpcionalCadastro(100),
    rgExpedicao: dataOpcional,
    tituloEleitor: textoOpcionalCadastro(),
    endereco: textoOpcionalCadastro(500),
    matricula: textoCadastro(100),
    numeroVinculo: z.number().int().min(1),
    situacao: textoCadastro(20),
    regimeJuridico: textoOpcionalCadastro(),
    cargo: textoOpcionalCadastro(),
    classe: textoOpcionalCadastro(),
    nivel: textoOpcionalCadastro(),
    referencia: textoOpcionalCadastro(),
    setor: textoOpcionalCadastro(),
    orgaoCodigo: textoOpcionalCadastro(100),
    orgao: textoOpcionalCadastro(),
    admissao: dataOpcional,
    desligamento: dataOpcional,
  }).superRefine((dados, contexto) => {
    if (normalizarNomeBusca(dados.nome).length === 0) {
      contexto.addIssue({ code: 'custom', path: ['nome'], message: 'Informe um nome com caracteres pesquisáveis.' });
    }
    if (dados.admissao && dados.desligamento && dados.desligamento < dados.admissao) {
      contexto.addIssue({ code: 'custom', path: ['desligamento'], message: 'Desligamento não pode ser anterior à admissão.' });
    }
  }),
  pessoa: z.record(z.string(), z.string().nullable()),
  registros: z.array(z.strictObject({
    id: z.string().min(1),
    campos: z.record(z.string(), z.string().nullable()),
  })),
  proximoCursor: z.string().nullable(),
});
export const cadastroServidorSchema = referenciaServidorSchema.shape.cadastro;
export type ReferenciaServidorQuery = z.infer<typeof referenciaServidorQuerySchema>;
export type ReferenciaServidor = z.infer<typeof referenciaServidorSchema>;
export type CadastroServidor = z.infer<typeof cadastroServidorSchema>;
