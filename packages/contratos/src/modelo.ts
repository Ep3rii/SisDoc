// Modelo de dados alvo (spec 000-baseline; dicionário em specs/000-baseline/data-model.md).
// Linhas com as colunas LÓGICAS do dicionário — as mesmas do layout de carga e da API do pull.
// Vazio é `null`, nunca texto vazio nem zero.
import { z } from 'zod';
import { cpfSchema, dataFuncionalSchema } from './dominio';

/** Texto opcional com tamanho máximo do dicionário; sem caracteres de controle. */
function texto(maximo: number) {
  return (
    z
      .string()
      .trim()
      .min(1)
      .max(maximo)
      // eslint-disable-next-line no-control-regex -- recusa caracteres de controle ASCII no texto do modelo
      .regex(/^[^\x00-\x1f\x7f]+$/, 'Remova caracteres de controle.')
  );
}
const opcional = (maximo: number) => texto(maximo).nullable();

/** CPF da carga: exatamente 11 dígitos, sem pontuação, com dígitos verificadores válidos. */
export const cpfCargaSchema = z
  .string()
  .regex(/^\d{11}$/, 'Informe o CPF com 11 dígitos, sem pontuação.')
  .pipe(cpfSchema);
const data = dataFuncionalSchema;
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Informe a hora no formato HH:MM.');
const inteiroPositivo = z.number().int().min(1).max(2147483647);
const idHistorico = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
export const valorMonetarioModeloSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,12})\.\d{2}$/, 'Use ponto decimal e duas casas (ex.: 1234.50).');
export const matriculaSchema = texto(10);

export const tipoHistoricoFuncionalSchema = z.enum([
  'LICENCA_PREMIO',
  'LICENCA_SAUDE',
  'LICENCA_SEM_REMUNERACAO',
  'INCORPORACAO_PUBLICA',
  'INCORPORACAO_PRIVADA',
  'INCORPORACAO_LICENCA_PREMIO',
  'LICENCA_CAPACITACAO',
  'LICENCA_OUTRA',
  'FERIAS',
  'FALTA',
  'ABONO',
  'PROMOCAO',
  'PROGRESSAO',
  'EVENTO',
  'REGISTRO_GERAL',
  'OBSERVACAO',
]);
export const tipoHistoricoFinanceiroSchema = z.enum(['SALARIO', 'COMISSAO', 'VANTAGEM']);
export const situacaoFeriasSchema = z.enum(['GOZADAS', 'PARCIAL', 'PROGRAMADA']);

export const pessoaModeloSchema = z.strictObject({
  cpf: cpfCargaSchema,
  nome: texto(120),
  data_nascimento: data,
  sexo: z.enum(['F', 'M']).nullable(),
  estado_civil: opcional(20),
  nacionalidade: opcional(30),
  naturalidade: opcional(60),
  nome_mae: opcional(120),
  nome_pai: opcional(120),
  rg_numero: opcional(20),
  rg_orgao_emissor: opcional(15),
  rg_data_expedicao: data.nullable(),
  titulo_eleitor: opcional(15),
  titulo_zona: opcional(5),
  titulo_secao: opcional(5),
  ctps_numero: opcional(10),
  ctps_serie: opcional(10),
  pis_pasep: opcional(14),
  habilitacao: opcional(15),
  end_logradouro: opcional(100),
  end_numero: opcional(10),
  end_bairro: opcional(60),
  end_cidade: opcional(60),
  end_uf: z
    .string()
    .regex(/^[A-Z]{2}$/, 'Informe a UF com duas letras maiúsculas.')
    .nullable(),
  end_cep: z
    .string()
    .regex(/^\d{8}$/, 'Informe o CEP com 8 dígitos.')
    .nullable(),
  forma_pagamento: opcional(20),
  banco: opcional(40),
  agencia: opcional(10),
  conta_corrente: opcional(15),
  sindicato: opcional(60),
});

export const matriculaModeloSchema = z.strictObject({
  matricula: matriculaSchema,
  cpf: cpfCargaSchema,
  matricula_2: opcional(15),
});

export const vinculoModeloSchema = z
  .strictObject({
    matricula: matriculaSchema,
    numero_vinculo: inteiroPositivo,
    situacao: texto(20),
    categoria: opcional(40),
    regime_juridico: texto(30),
    tipo_vinculo: opcional(30),
    motivo: opcional(60),
    data_nomeacao: data.nullable(),
    data_posse: data.nullable(),
    data_exercicio: data.nullable(),
    data_admissao: data,
    data_desligamento: data.nullable(),
    cargo_codigo: texto(10),
    cargo_descricao: texto(100),
    cargo_cbo: opcional(10),
    classe: opcional(10),
    nivel: opcional(10),
    referencia: opcional(10),
    codigo_orgao: opcional(10),
    orgao: opcional(100),
    orgao_vinculacao: opcional(100),
    setor_sigla: opcional(15),
    setor: opcional(100),
    unidade_exercicio: opcional(100),
    turno: opcional(15),
    jornada_semanal: z.number().int().min(1).max(168).nullable(),
    horario_inicio: hora.nullable(),
    horario_fim: hora.nullable(),
    vinculo_anterior: opcional(30),
    vinculo_posterior: opcional(30),
  })
  .refine((v) => v.data_desligamento === null || v.data_desligamento >= v.data_admissao, {
    path: ['data_desligamento'],
    message: 'O desligamento não pode ser anterior à admissão.',
  });

export const dependenteModeloSchema = z
  .strictObject({
    cpf_titular: cpfCargaSchema,
    seq: inteiroPositivo,
    nome: texto(120),
    cpf_dependente: cpfCargaSchema.nullable(),
    parentesco: texto(20),
    data_nascimento: data,
  })
  .refine((d) => d.cpf_dependente === null || d.cpf_dependente !== d.cpf_titular, {
    path: ['cpf_dependente'],
    message: 'O CPF do dependente não pode ser o CPF do titular.',
  });

export const historicoFuncionalModeloSchema = z
  .strictObject({
    id: idHistorico,
    matricula: matriculaSchema,
    numero_vinculo: inteiroPositivo,
    tipo: tipoHistoricoFuncionalSchema,
    data_inicio: data,
    data_fim: data.nullable(),
    dias: z.number().int().min(0).max(2147483647).nullable(),
    descricao: opcional(255),
    codigo_ocorrencia: opcional(5),
    portaria: opcional(15),
    aquisitivo_inicio: data.nullable(),
    aquisitivo_fim: data.nullable(),
    situacao: situacaoFeriasSchema.nullable(),
    terco_constitucional: z.enum(['S', 'N']).nullable(),
    evento_setor: opcional(100),
    evento_cargo: opcional(100),
    evento_referencia: opcional(10),
    evento_jornada_semanal: z.number().int().min(1).max(168).nullable(),
    observacao: opcional(255),
  })
  .superRefine((h, contexto) => {
    if (h.data_fim !== null && h.data_fim < h.data_inicio) {
      contexto.addIssue({ code: 'custom', path: ['data_fim'], message: 'O fim não pode ser anterior ao início.' });
    }
    const ferias = [h.aquisitivo_inicio, h.aquisitivo_fim, h.situacao, h.terco_constitucional];
    if (h.tipo !== 'FERIAS' && ferias.some((valor) => valor !== null)) {
      contexto.addIssue({
        code: 'custom',
        path: ['tipo'],
        message: 'Período aquisitivo, situação e terço só valem para FERIAS.',
      });
    }
    if (h.aquisitivo_inicio !== null && h.aquisitivo_fim !== null && h.aquisitivo_fim < h.aquisitivo_inicio) {
      contexto.addIssue({
        code: 'custom',
        path: ['aquisitivo_fim'],
        message: 'O fim do período aquisitivo não pode ser anterior ao início.',
      });
    }
    const evento = [h.evento_setor, h.evento_cargo, h.evento_referencia, h.evento_jornada_semanal];
    if (h.tipo !== 'EVENTO' && evento.some((valor) => valor !== null)) {
      contexto.addIssue({
        code: 'custom',
        path: ['tipo'],
        message: 'Setor, cargo, referência e jornada do evento só valem para EVENTO.',
      });
    }
  });

export const historicoFinanceiroModeloSchema = z
  .strictObject({
    id: idHistorico,
    matricula: matriculaSchema,
    numero_vinculo: inteiroPositivo,
    tipo: tipoHistoricoFinanceiroSchema,
    data_inicio: data,
    data_fim: data.nullable(),
    referencia: opcional(15),
    vigencia_tabela: data.nullable(),
    codigo: opcional(10),
    simbolo: opcional(10),
    descricao: opcional(150),
    valor: valorMonetarioModeloSchema,
    observacao: opcional(255),
  })
  .refine((h) => h.data_fim === null || h.data_fim >= h.data_inicio, {
    path: ['data_fim'],
    message: 'O fim não pode ser anterior ao início.',
  });

export type PessoaModelo = z.infer<typeof pessoaModeloSchema>;
export type MatriculaModelo = z.infer<typeof matriculaModeloSchema>;
export type VinculoModelo = z.infer<typeof vinculoModeloSchema>;
export type DependenteModelo = z.infer<typeof dependenteModeloSchema>;
export type HistoricoFuncionalModelo = z.infer<typeof historicoFuncionalModeloSchema>;
export type HistoricoFinanceiroModelo = z.infer<typeof historicoFinanceiroModeloSchema>;
