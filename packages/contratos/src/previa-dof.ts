import { z } from 'zod';
import { resultadoCalculoDofSchema } from './calculo';
import { cpfSchema, dataFuncionalSchema } from './dominio';
import { numeroProcessoSchema } from './processo';
import { hashSha256HexSchema, revisaoSchema } from './internos/campos-documento';
import { blocosDofSchema } from './internos/lista-blocos-dof';

export const provaFonteDofSchema = hashSha256HexSchema;

export const dadosFontePreviaDofSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  provaFonte: provaFonteDofSchema,
  consultadoEm: z.iso.datetime(),
  nome: z.string(),
  matricula: z.string(),
  cpf: cpfSchema,
  nascimento: dataFuncionalSchema.nullable(),
  nomeMae: z.string().nullable(),
  regimeJuridico: z.string().nullable(),
  cargo: z.string().nullable(),
  nivel: z.string().nullable(),
  avisoNivel: z.string().nullable(),
  referencia: z.string().nullable(),
  orgao: z.string().nullable(),
  admissao: dataFuncionalSchema.nullable(),
  /** Número do vínculo dentro da matrícula (modelo novo; cabeçalho v3). */
  numeroVinculo: z.number().int().min(1),
  situacao: z.string().nullable(),
});

export const previaConferidaDofSchema = z
  .strictObject({
    documentoId: z.uuid(),
    revisao: revisaoSchema,
    status: z.literal('conferido'),
    nome: z.string(),
    matricula: z.string(),
    resultado: resultadoCalculoDofSchema,
    blocos: blocosDofSchema,
    processo: numeroProcessoSchema.nullable(),
    fonte: dadosFontePreviaDofSchema,
    fonteSelecionadaAlterada: z.boolean(),
  })
  .superRefine((dados, contexto) => {
    if (
      dados.documentoId !== dados.fonte.documentoId ||
      dados.revisao !== dados.fonte.revisao ||
      dados.nome !== dados.fonte.nome ||
      dados.matricula !== dados.fonte.matricula
    ) {
      contexto.addIssue({ code: 'custom', message: 'A prévia conferida e os dados da fonte são inconsistentes.' });
    }
  });

const fontePdfProvisorioDofSchema = dadosFontePreviaDofSchema.omit({
  documentoId: true,
  revisao: true,
  provaFonte: true,
});

export const dadosPdfProvisorioDofSchema = z
  .strictObject({
    classificacao: z.literal('provisorio'),
    documentoId: z.uuid(),
    revisao: revisaoSchema,
    nome: z.string().min(1),
    matricula: z.string().min(1),
    resultado: resultadoCalculoDofSchema,
    blocos: blocosDofSchema,
    processo: numeroProcessoSchema.nullable(),
    fonte: fontePdfProvisorioDofSchema,
    fonteSelecionadaAlterada: z.boolean(),
  })
  .superRefine((dados, contexto) => {
    if (dados.nome !== dados.fonte.nome || dados.matricula !== dados.fonte.matricula) {
      contexto.addIssue({ code: 'custom', message: 'A identidade do PDF provisório é inconsistente.' });
    }
    if (dados.resultado.periodo.linhas.length > 9999) {
      contexto.addIssue({ code: 'custom', message: 'A tabela anual excede o limite técnico.' });
    }
  });

type CamposDeProva = 'documentoId' | 'revisao' | 'provaFonte';

/**
 * Retira a prova transacional (documentoId, revisao, provaFonte) da fonte já validada, sem revalidar o resto. Vale
 * para a DOF e a DTC: a prova não aparece no corpo do documento. As demais chaves mantêm a ordem.
 */
export function semProvaDaFonte<T extends Record<CamposDeProva, unknown>>(fonte: T): Omit<T, CamposDeProva> {
  const copia: Partial<T> = { ...fonte };
  delete copia.documentoId;
  delete copia.revisao;
  delete copia.provaFonte;
  return copia as Omit<T, CamposDeProva>;
}

/** Captura prévia validada para PDF provisório, removendo a prova transacional e sem emitir documento oficial. */
export function capturarDadosPdfProvisorioDof(entrada: PreviaConferidaDof): DadosPdfProvisorioDof {
  const previa = previaConferidaDofSchema.parse(entrada);
  return dadosPdfProvisorioDofSchema.parse({
    classificacao: 'provisorio',
    documentoId: previa.documentoId,
    revisao: previa.revisao,
    nome: previa.nome,
    matricula: previa.matricula,
    resultado: previa.resultado,
    blocos: previa.blocos,
    processo: previa.processo,
    fonte: semProvaDaFonte(previa.fonte),
    fonteSelecionadaAlterada: previa.fonteSelecionadaAlterada,
  });
}

export type DadosFontePreviaDof = z.infer<typeof dadosFontePreviaDofSchema>;
export type PreviaConferidaDof = z.infer<typeof previaConferidaDofSchema>;
export type DadosPdfProvisorioDof = z.infer<typeof dadosPdfProvisorioDofSchema>;
export type ProvaFontePreviaDof = Pick<DadosFontePreviaDof, 'documentoId' | 'revisao' | 'provaFonte'>;
