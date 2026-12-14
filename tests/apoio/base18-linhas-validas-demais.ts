// Linhas válidas completas das 16 planilhas além de pessoa e vínculo (spec 003, T056): valores canônicos e
// coerentes que não disparam nenhuma regra da etapa (a). Cada teste altera só o campo do caso. Tudo fictício.
import type { NomePlanilha } from '@sisdoc/contratos';

export type LinhaTexto = Record<string, string>;

/** Matrícula do SIARH fictícia (7 dígitos) usada por todas as planilhas filhas. */
export const MATRICULA_VALIDA = '1000001';

function historicoVinculo(): LinhaTexto {
  return {
    matricula: MATRICULA_VALIDA,
    data_movimento: '2010-03-15',
    tipo_mudanca: 'ADMISSÃO',
    ato_numero: '123',
    ato_ano: '2010',
    ato_descricao: 'NOMEACAO FICTICIA',
    cod_vinculo: '1',
    cod_cargo: '101',
    cargo: 'CARGO 101',
    horas_mensais: '200',
    cod_salario: '',
    valor_salario: '',
  };
}

function historicoCargo(): LinhaTexto {
  return {
    matricula: MATRICULA_VALIDA,
    cod_cargo: '101',
    cargo: 'CARGO 101',
    data_inicio: '2010-01-01',
    data_fim: '2014-12-31',
    horas_mensais: '200',
    cod_referencia: 'R1',
    letra_padrao: 'B',
    tabela: 'TAB1',
    nivel: 'NIVEL I',
    classe: 'I',
    valor_salario: '3000.50',
    cod_unidade: '11',
    unidade: 'UNIDADE 11',
    cod_unidade_pai: '',
    unidade_pai: '',
    especialidade: '',
    carreira: 'CARREIRA FICTICIA',
    observacao: '',
  };
}

function ferias(): LinhaTexto {
  return {
    movi_id: '11',
    matricula: MATRICULA_VALIDA,
    movimento: 'FERIAS REGULAMENTARES',
    data_inicio: '2016-07-01',
    data_fim: '2016-07-30',
    qtd_dias: '30',
    aquisitivo_inicio: '2015-01-01',
    aquisitivo_fim: '2015-12-31',
    status: 'FECHADA',
    memorando: '',
    observacao: '',
  };
}

function afastamentoLicenca(): LinhaTexto {
  return {
    matricula: MATRICULA_VALIDA,
    tipo_afastamento: 'LICENÇA MÉDICA',
    data_inicio: '2019-03-01',
    data_fim: '2019-03-15',
    conta_efetivo_exercicio: 'SIM',
    suspende_estagio: 'NÃO',
    ato_numero: '',
    ato_data: '',
  };
}

function atoFuncional(): LinhaTexto {
  return {
    id_ato: '11',
    matricula: MATRICULA_VALIDA,
    tipo_ato: 'PORTARIA',
    numero_ato: '45/2010',
    data_ato: '2010-03-10',
    data_publicacao_dom: '',
    assunto: 'NOMEAÇÃO',
    data_efeito: '2010-03-15',
    origem: 'SIARH',
    id_documento: '',
  };
}

function documentoDigitalizado(): LinhaTexto {
  return {
    id_documento: '700001',
    matricula: MATRICULA_VALIDA,
    caminho_arquivo: 'dossie/1000001/pagina-1.pdf',
    pagina: '1',
    tipo_documento: 'PORTARIA',
    texto_ocr: '',
    status_ocr: 'PROCESSADO',
    conferido_por: '',
    data_conferencia: '',
  };
}

function evento(): LinhaTexto {
  return {
    cod_evento: '1001',
    nome_evento: 'VENCIMENTO BASE',
    tipo_evento: 'PROVENTO',
    base_ipam: 'SIM',
    base_inss: 'NÃO',
    usar_em_dof: 'SIM',
    usar_em_dtc: 'NÃO',
  };
}

function lancamentoFinanceiro(): LinhaTexto {
  return {
    matricula: MATRICULA_VALIDA,
    ano: '2024',
    mes: '3',
    tipo_folha: 'Pagamento',
    cod_evento: '1001',
    quantidade: '',
    valor: '3500.25',
  };
}

function estagioProbatorio(): LinhaTexto {
  return {
    matricula: MATRICULA_VALIDA,
    data_inicio: '2010-01-01',
    data_fim_prevista: '2013-01-01',
    dias_suspensos: '0',
    resultado: 'EM ANDAMENTO',
    data_estabilidade: '',
  };
}

function avaliacao(): LinhaTexto {
  return {
    id_avaliacao: '11',
    matricula: MATRICULA_VALIDA,
    tipo: 'DESEMPENHO ANUAL',
    periodo_referencia: '2023',
    avaliador_matricula: '1000002',
    nota_autoavaliacao: '80.00',
    nota_chefia: '75.50',
    divergencia_maior_20: 'NÃO',
    nota_final: '77.75',
    conceito: '',
    decisao_comissao: '',
    data_ciencia: '2024-02-10',
    recurso: '',
  };
}

function progressao(): LinhaTexto {
  return {
    matricula: MATRICULA_VALIDA,
    padrao_anterior: 'C',
    padrao_novo: 'D',
    inicio_intersticio: '2015-01-01',
    media_avaliacoes: '85.00',
    data_processamento: '2018-06-01',
    data_efeito_financeiro: '2018-07-01',
    resultado: 'CONCEDIDA',
  };
}

function promocao(): LinhaTexto {
  return {
    matricula: MATRICULA_VALIDA,
    classe_anterior: 'I',
    classe_nova: 'II',
    inicio_intersticio: '2014-01-01',
    media_3_ultimas: '80.00',
    data_processamento: '2017-06-01',
    data_efeito_financeiro: '2017-07-01',
    resultado: 'CONCEDIDA',
  };
}

function capacitacaoTitulacao(): LinhaTexto {
  return {
    matricula: MATRICULA_VALIDA,
    tipo: 'CURSO',
    titulo_curso: 'CURSO FICTICIO',
    instituicao: 'ESCOLA FICTICIA',
    carga_horaria: '40',
    data_conclusao: '2019-11-20',
    id_documento: '',
  };
}

export const LINHAS_VALIDAS_DEMAIS: Readonly<Record<Exclude<NomePlanilha, 'pessoa' | 'vinculo'>, () => LinhaTexto>> = {
  historico_vinculo: historicoVinculo,
  historico_cargo: historicoCargo,
  ferias,
  afastamento_licenca: afastamentoLicenca,
  ato_funcional: atoFuncional,
  documento_digitalizado: documentoDigitalizado,
  evento,
  lancamento_financeiro: lancamentoFinanceiro,
  estagio_probatorio: estagioProbatorio,
  avaliacao,
  avaliacao_fator: () => ({ id_avaliacao: '11', fator: '1', nota: '80.00' }),
  fator_avaliacao: () => ({ cod_fator: '1', descricao: 'ASSIDUIDADE', peso: '1.50', vigencia_inicio: '2015-01-01' }),
  progressao,
  promocao,
  capacitacao_titulacao: capacitacaoTitulacao,
  comissao_desenvolvimento: () => ({
    matricula_membro: MATRICULA_VALIDA,
    forma_ingresso: 'ELEITO',
    mandato_inicio: '2020-01-01',
    mandato_fim: '2022-12-31',
  }),
};
