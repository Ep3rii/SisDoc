// Casos dourados do cálculo (packages/calculo/casos) e entradas montadas a partir deles.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { REGRAS_PLANILHA, type EntradaCalculo } from '../../packages/calculo/dist/index.js';

export const ajusteAnoSchema = z.object({
  ano: z.number().int(),
  abrangencia: z.enum(['ano_civil', 'intervalo_declarado']).optional(),
  faltas: z.number().int().optional(),
  ts: z.number().int().optional(),
  pf: z.number().int().optional(),
  ip: z.number().int().optional(),
  outros: z.number().int().optional(),
  pb: z.number().int().optional(),
  pv: z.number().int().optional(),
  licencaPremio: z.number().int().optional(),
});
export const periodoFixtureSchema = z.object({
  inicio: z.string(),
  fim: z.string(),
  anos: z.array(ajusteAnoSchema),
  acumuladoAnterior: z.object({ ts: z.number(), pf: z.number(), origem: z.string() }).optional(),
});
export const casoMotorSchema = z.object({
  codigo: z.string(),
  tipo: z.enum(['DOF', 'DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS']),
  posse: z.string(),
  dataReferencia: z.string(),
  periodos: z.array(periodoFixtureSchema),
  esperado: z.object({
    totais: z
      .object({
        diasBrutos: z.number().optional(),
        contribuicaoMunicipio: z.number().optional(),
        efetivoExercicio: z.number().optional(),
        totalContribuicao: z.number().optional(),
        pb: z.number().optional(),
        pv: z.number().optional(),
        licencaPremio: z.number().optional(),
      })
      .optional(),
    textoContribuicao: z.string().optional(),
    textoPeriodos: z.string().optional(),
    quantidadeLinhas: z.number().optional(),
    inicioEfetivo: z.string().optional(),
    avisos: z.array(z.string()).optional(),
    linhas: z
      .array(
        z.object({
          periodo: z.number(),
          ano: z.number(),
          diasBrutos: z.number().optional(),
          excessoTs: z.number().optional(),
          excessoPf: z.number().optional(),
          efetivoExercicio: z.number().optional(),
        }),
      )
      .optional(),
    periodos: z
      .array(
        z.object({
          ordem: z.number(),
          excessoTs: z.number(),
          excessoPf: z.number(),
          efetivoExercicio: z.number(),
        }),
      )
      .optional(),
    declaracao: z.array(z.string()).optional(),
    ordemDeclaracao: z.array(z.string()).optional(),
  }),
});
export const conversaoSchema = z.array(
  z.object({
    codigo: z.string(),
    dias: z.number(),
    esperado: z.object({ anos: z.number(), meses: z.number(), dias: z.number() }),
    texto: z.string(),
  }),
);
export const vinculosFixtureSchema = z.object({
  codigo: z.literal('GT-08'),
  matriculaInexistente: z.string(),
  matriculaAtual: z.string(),
  vinculos: z.array(
    z.object({
      id: z.string(),
      pessoaId: z.string(),
      matricula: z.string(),
      sistemaOrigem: z.string(),
      matriculaAnteriorId: z.string().nullable(),
    }),
  ),
});

export function carregarCaso(nome: string): unknown {
  return JSON.parse(readFileSync(path.join(process.cwd(), 'packages', 'calculo', 'casos', nome), 'utf8'));
}

export const casosConversao = conversaoSchema.parse(carregarCaso('conversao.json'));
export const casosMotor = z.array(casoMotorSchema).parse(carregarCaso('motor.json'));
export const casoVinculos = vinculosFixtureSchema.parse(carregarCaso('vinculos.json'));

export function gerarAnos(
  posse: string,
  periodo: z.infer<typeof periodoFixtureSchema>,
): EntradaCalculo['periodos'][number] {
  const inicioEfetivo = periodo.inicio < posse ? posse : periodo.inicio;
  const primeiro = Number(inicioEfetivo.slice(0, 4));
  const ultimo = Number(periodo.fim.slice(0, 4));
  const anos: EntradaCalculo['periodos'][number]['anos'] = [];
  for (let ano = primeiro; ano <= ultimo; ano += 1) {
    const ajuste = periodo.anos.find((item) => item.ano === ano);
    anos.push({
      ano,
      abrangencia: ajuste?.abrangencia ?? 'ano_civil',
      faltas: ajuste?.faltas ?? 0,
      ts: ajuste?.ts ?? 0,
      pf: ajuste?.pf ?? 0,
      ip: ajuste?.ip ?? 0,
      outros: ajuste?.outros ?? 0,
      pb: ajuste?.pb ?? 0,
      pv: ajuste?.pv ?? 0,
      licencaPremio: ajuste?.licencaPremio ?? 0,
    });
  }
  return { inicio: periodo.inicio, fim: periodo.fim, anos, acumuladoAnterior: periodo.acumuladoAnterior };
}

export function entradaCaso(caso: z.infer<typeof casoMotorSchema>): EntradaCalculo {
  return {
    tipo: caso.tipo,
    posse: caso.posse,
    dataReferencia: caso.dataReferencia,
    periodos: caso.periodos.map((periodo) => gerarAnos(caso.posse, periodo)),
    regras: REGRAS_PLANILHA,
  };
}

export function ordemDeclaracao(linhas: string[]): string[] {
  return linhas.map((linha) => {
    if (linha.startsWith('- Tempo de efetivo exercício:')) return 'efetivo';
    if (linha.startsWith('- Tempo de contribuição ao município:')) return 'municipio';
    if (linha.startsWith('- Incorporação de PV-PB:')) return 'pb_pv';
    if (linha.startsWith('- Incorporação de LICENÇA-PRÊMIO:')) return 'licenca_premio';
    if (linha.startsWith('- Tempo total de contribuição:')) return 'total';
    throw new Error('Linha de declaração não reconhecida.');
  });
}

export function entradaSimples(inicio: string, fim: string): EntradaCalculo {
  return {
    tipo: 'DOF',
    posse: inicio,
    dataReferencia: fim,
    periodos: [gerarAnos(inicio, { inicio, fim, anos: [] })],
    regras: REGRAS_PLANILHA,
  };
}
