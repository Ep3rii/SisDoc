// Domínios fechados do dicionário da base de 18 tabelas (spec 003; docs/DADOS_SISDOC.md, seção 5): listas
// usadas pela etapa (a) do cruzamento interno (N2, N11, N24, N33) e os campos da pessoa cobertos pela G5a.
import type { NomePlanilha } from './planilhas';

/** As 27 unidades da federação (N2). */
export const UFS_BRASIL: readonly string[] = [
  'AC',
  'AL',
  'AM',
  'AP',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
];

/** Letras de padrão da carreira, de A a J (Lei 4.616, art. 43; N11, N24, N25). */
export const LETRAS_PADRAO: readonly string[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

/** Valor de `resultado` que exige média, avanço e efeito financeiro (N26, N27, N28, N31). */
export const RESULTADO_CONCEDIDA = 'CONCEDIDA';

/** Campos com lista fechada no dicionário, por planilha (N33). */
export const DOMINIOS_FECHADOS: Readonly<Partial<Record<NomePlanilha, Readonly<Record<string, readonly string[]>>>>> = {
  ferias: { status: ['ABERTA', 'FECHADA', 'RETIFICADA'] },
  ato_funcional: { origem: ['SIARH', 'DOSSIÊ FÍSICO', 'CADASTRO MANUAL'] },
  documento_digitalizado: { status_ocr: ['PENDENTE', 'PROCESSADO', 'CONFERIDO'] },
  evento: { tipo_evento: ['PROVENTO', 'DESCONTO'] },
  lancamento_financeiro: {
    tipo_folha: ['Pagamento', 'Férias', 'Suplementar', 'Primeira Parcela 13', 'Segunda Parcela 13'],
  },
  estagio_probatorio: { resultado: ['APROVADO', 'EM ANDAMENTO', 'INTERROMPIDO', 'REPROVADO'] },
  avaliacao: { tipo: ['ESTÁGIO PROBATÓRIO', 'DESEMPENHO ANUAL'] },
  historico_cargo: { classe: ['I', 'II', 'III'] },
  progressao: { resultado: ['CONCEDIDA', 'NEGADA'] },
  promocao: { resultado: ['CONCEDIDA', 'NEGADA', 'AGUARDANDO VAGA/ORÇAMENTO'] },
  capacitacao_titulacao: { tipo: ['CURSO', 'ESPECIALIZAÇÃO', 'MESTRADO', 'DOUTORADO'] },
};

/** Obrigatórios da pessoa com preenchimento baixo na origem: vazio rejeita como G5, com o código G5a (P15). */
export const CAMPOS_G5A: readonly string[] = [
  'nome_mae',
  'naturalidade',
  'uf_nascimento',
  'rg_numero',
  'rg_orgao_emissor',
  'rg_uf',
  'pis_pasep',
  'endereco_logradouro',
  'endereco_bairro',
  'endereco_cidade',
  'endereco_uf',
  'endereco_cep',
];
