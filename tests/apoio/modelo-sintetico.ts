// Gerador determinístico de dados fictícios no modelo de dados alvo (spec 000-baseline).
// Só dados inventados: CPFs válidos gerados por índice, nomes "PESSOA FICTICIA n".
import type {
  DependenteModelo,
  HistoricoFinanceiroModelo,
  HistoricoFuncionalModelo,
  MatriculaModelo,
  PessoaModelo,
  VinculoModelo,
} from '@sisdoc/contratos';
import { cpfSintetico } from './dados-sinteticos.js';

export type PacoteSintetico = {
  pessoa: PessoaModelo[];
  matricula: MatriculaModelo[];
  vinculo: VinculoModelo[];
  dependente: DependenteModelo[];
  historico_funcional: HistoricoFuncionalModelo[];
  historico_financeiro: HistoricoFinanceiroModelo[];
};

export type OpcoesSinteticas = {
  /** Quantidade de pessoas (padrão 10). */
  pessoas?: number;
  /** Índice inicial do CPF e da matrícula, para gerar lotes que não colidem (padrão 1). */
  inicio?: number;
  /** A cada quantas pessoas uma tem segunda matrícula (0 = nunca; padrão 7). */
  segundaMatriculaACada?: number;
  /** A cada quantas pessoas uma matrícula tem dois vínculos (0 = nunca; padrão 5). */
  segundoVinculoACada?: number;
  /** Registros de histórico funcional e financeiro por vínculo (padrão 2 de cada). */
  historicosPorVinculo?: number;
};

const data = (ano: number, mes: number, dia: number) =>
  `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

function pessoaVazia(indice: number): PessoaModelo {
  return {
    cpf: cpfSintetico(indice),
    nome: `PESSOA FICTICIA ${indice}`,
    data_nascimento: data(1960 + (indice % 40), 1 + (indice % 12), 1 + (indice % 28)),
    sexo: indice % 2 === 0 ? 'F' : 'M',
    estado_civil: null,
    nacionalidade: 'BRASILEIRA',
    naturalidade: 'CIDADE FICTICIA/MA',
    nome_mae: `MAE FICTICIA ${indice}`,
    nome_pai: null,
    rg_numero: `RG${indice}`,
    rg_orgao_emissor: 'SSP/MA',
    rg_data_expedicao: null,
    titulo_eleitor: null,
    titulo_zona: null,
    titulo_secao: null,
    ctps_numero: null,
    ctps_serie: null,
    pis_pasep: null,
    habilitacao: null,
    end_logradouro: `RUA FICTICIA ${indice}`,
    end_numero: String((indice % 999) + 1),
    end_bairro: 'BAIRRO FICTICIO',
    end_cidade: 'CIDADE FICTICIA',
    end_uf: 'MA',
    end_cep: '65000000',
    forma_pagamento: 'MENSALISTA',
    banco: 'BANCO FICTICIO',
    agencia: '0001',
    conta_corrente: `${indice}-0`,
    sindicato: null,
  };
}

function vinculo(matricula: string, numero: number, indice: number): VinculoModelo {
  return {
    matricula,
    numero_vinculo: numero,
    situacao: 'ATIVO',
    categoria: 'CARGO EFETIVO',
    regime_juridico: 'ESTATUTARIO',
    tipo_vinculo: 'EFETIVO',
    motivo: null,
    data_nomeacao: null,
    data_posse: null,
    data_exercicio: null,
    data_admissao: data(1990 + (indice % 30), 1 + (numero % 12), 1),
    data_desligamento: null,
    cargo_codigo: `C${numero}`,
    cargo_descricao: 'CARGO FICTICIO',
    cargo_cbo: null,
    classe: 'A',
    nivel: '1',
    referencia: 'I-A',
    codigo_orgao: '01',
    orgao: 'ORGAO FICTICIO',
    orgao_vinculacao: null,
    setor_sigla: 'SF',
    setor: 'SETOR FICTICIO',
    unidade_exercicio: null,
    turno: numero === 1 ? 'MATUTINO' : 'VESPERTINO',
    jornada_semanal: 20,
    horario_inicio: numero === 1 ? '08:00' : '14:00',
    horario_fim: numero === 1 ? '12:00' : '18:00',
    vinculo_anterior: null,
    vinculo_posterior: null,
  };
}

/** Vínculos de uma matrícula com seus históricos; devolve o último id de histórico usado, para a sequência seguir. */
function adicionarVinculos(
  pacote: PacoteSintetico,
  {
    matricula,
    indice,
    vinculos,
    historicos,
  }: { matricula: string; indice: number; vinculos: number; historicos: number },
  ultimoHistorico: number,
): number {
  let proximoHistorico = ultimoHistorico;
  for (let numero = 1; numero <= vinculos; numero += 1) {
    pacote.vinculo.push(vinculo(matricula, numero, indice));
    for (let h = 0; h < historicos; h += 1) {
      proximoHistorico += 1;
      pacote.historico_funcional.push({
        id: proximoHistorico,
        matricula,
        numero_vinculo: numero,
        tipo: h % 2 === 0 ? 'FALTA' : 'FERIAS',
        data_inicio: data(2015 + h, 3, 1),
        data_fim: data(2015 + h, 3, h % 2 === 0 ? 2 : 30),
        dias: h % 2 === 0 ? 2 : 30,
        descricao: null,
        codigo_ocorrencia: null,
        portaria: null,
        aquisitivo_inicio: h % 2 === 0 ? null : data(2014 + h, 3, 1),
        aquisitivo_fim: h % 2 === 0 ? null : data(2015 + h, 2, 28),
        situacao: h % 2 === 0 ? null : 'GOZADAS',
        terco_constitucional: h % 2 === 0 ? null : 'S',
        evento_setor: null,
        evento_cargo: null,
        evento_referencia: null,
        evento_jornada_semanal: null,
        observacao: null,
      });
      pacote.historico_financeiro.push({
        id: proximoHistorico,
        matricula,
        numero_vinculo: numero,
        tipo: 'SALARIO',
        data_inicio: data(2015 + h, 1, 1),
        data_fim: h + 1 < historicos ? data(2015 + h, 12, 31) : null,
        referencia: 'I-A',
        vigencia_tabela: data(2015 + h, 1, 1),
        codigo: null,
        simbolo: null,
        descricao: null,
        valor: `${1500 + h * 100}.00`,
        observacao: null,
      });
    }
  }
  return proximoHistorico;
}

/** Gera um pacote completo e coerente (toda referência aponta para algo do próprio pacote). */
export function gerarPacoteSintetico(opcoes: OpcoesSinteticas = {}): PacoteSintetico {
  const total = opcoes.pessoas ?? 10;
  const inicio = opcoes.inicio ?? 1;
  const segundaMatricula = opcoes.segundaMatriculaACada ?? 7;
  const segundoVinculo = opcoes.segundoVinculoACada ?? 5;
  const historicos = opcoes.historicosPorVinculo ?? 2;
  const pacote: PacoteSintetico = {
    pessoa: [],
    matricula: [],
    vinculo: [],
    dependente: [],
    historico_funcional: [],
    historico_financeiro: [],
  };
  let proximoHistorico = inicio * 1000;
  for (let indice = inicio; indice < inicio + total; indice += 1) {
    const pessoa = pessoaVazia(indice);
    pacote.pessoa.push(pessoa);
    const matriculas = [`${100000 + indice}`];
    if (segundaMatricula && indice % segundaMatricula === 0) matriculas.push(`${500000 + indice}`);
    for (const matricula of matriculas) {
      pacote.matricula.push({ matricula, cpf: pessoa.cpf, matricula_2: null });
      const vinculos = segundoVinculo && indice % segundoVinculo === 0 ? 2 : 1;
      proximoHistorico = adicionarVinculos(pacote, { matricula, indice, vinculos, historicos }, proximoHistorico);
    }
    if (indice % 3 === 0) {
      pacote.dependente.push({
        cpf_titular: pessoa.cpf,
        seq: 1,
        nome: `DEPENDENTE FICTICIO ${indice}`,
        cpf_dependente: cpfSintetico(indice + 90000000),
        parentesco: 'FILHO',
        data_nascimento: data(2010, 1, 1),
      });
    }
  }
  return pacote;
}
