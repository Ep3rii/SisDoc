'use strict';
// Gera os modelos de carga do layout do SisDoc (spec 000-baseline, contracts/layout-carga.md):
// um CSV e um XLSX por tabela, com cabeçalho exato e linhas inteiramente fictícias.
// Requer `npm run build` antes.
const { mkdirSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { COLUNAS_CARGA } = require('@sisdoc/contratos');
const { escreverCsv, escreverXlsx } = require('../apps/api/dist/importacao/planilhas.js');

/** Calcula verificadores para os CPFs fictícios dos modelos; não consulta dados operacionais. */
function cpf(indice) {
  const digitos = String(indice).padStart(9, '0').split('').map(Number);
  for (let posicao = 9; posicao <= 10; posicao += 1) {
    const soma = digitos.reduce((total, digito, i) => total + digito * (posicao + 1 - i), 0);
    const verificador = (soma * 10) % 11;
    digitos.push(verificador === 10 ? 0 : verificador);
  }
  return digitos.join('');
}

const titular = cpf(900000001);
const outro = cpf(900000002);

/** Registros fictícios por tabela; colunas ausentes ficam vazias. */
const registros = {
  pessoa: [
    {
      cpf: titular,
      nome: 'SERVIDORA FICTICIA UM',
      data_nascimento: '1980-03-15',
      sexo: 'F',
      estado_civil: 'CASADA',
      nacionalidade: 'BRASILEIRA',
      naturalidade: 'CIDADE FICTICIA/MA',
      nome_mae: 'MAE FICTICIA UM',
      rg_numero: '1000001',
      rg_orgao_emissor: 'SSP/MA',
      rg_data_expedicao: '1998-05-10',
      pis_pasep: '10000000001',
      end_logradouro: 'RUA FICTICIA',
      end_numero: '1',
      end_bairro: 'BAIRRO FICTICIO',
      end_cidade: 'CIDADE FICTICIA',
      end_uf: 'MA',
      end_cep: '65000000',
      forma_pagamento: 'MENSALISTA',
      banco: 'BANCO FICTICIO',
      agencia: '0001',
      conta_corrente: '12345-6',
    },
    {
      cpf: outro,
      nome: 'SERVIDOR FICTICIO DOIS',
      data_nascimento: '1975-07-22',
      sexo: 'M',
      nome_mae: 'MAE FICTICIA DOIS',
    },
  ],
  matricula: [
    { matricula: '90001', cpf: titular, matricula_2: 'A-90001' },
    { matricula: '90002', cpf: outro },
  ],
  vinculo: [
    {
      matricula: '90001',
      numero_vinculo: '1',
      situacao: 'ATIVO',
      categoria: 'CARGO EFETIVO',
      regime_juridico: 'ESTATUTARIO',
      tipo_vinculo: 'EFETIVO',
      data_admissao: '2005-02-01',
      cargo_codigo: 'PROF',
      cargo_descricao: 'PROFESSOR',
      classe: 'A',
      nivel: '1',
      referencia: 'I-A',
      codigo_orgao: '10',
      orgao: 'SECRETARIA FICTICIA DE EDUCACAO',
      setor_sigla: 'EM',
      setor: 'ESCOLA MODELO',
      turno: 'MATUTINO',
      jornada_semanal: '20',
      horario_inicio: '07:00',
      horario_fim: '11:00',
    },
    {
      matricula: '90001',
      numero_vinculo: '2',
      situacao: 'ATIVO',
      regime_juridico: 'ESTATUTARIO',
      data_admissao: '2012-03-01',
      cargo_codigo: 'PROF',
      cargo_descricao: 'PROFESSOR',
      turno: 'VESPERTINO',
      jornada_semanal: '20',
      horario_inicio: '13:00',
      horario_fim: '17:00',
    },
    {
      matricula: '90002',
      numero_vinculo: '1',
      situacao: 'INATIVO',
      regime_juridico: 'SERVICO PRESTADO',
      data_admissao: '2010-03-03',
      data_desligamento: '2015-12-31',
      cargo_codigo: 'AUX',
      cargo_descricao: 'AUXILIAR ADMINISTRATIVO',
    },
  ],
  dependente: [
    {
      cpf_titular: titular,
      seq: '1',
      nome: 'DEPENDENTE FICTICIO',
      cpf_dependente: cpf(900000003),
      parentesco: 'FILHO',
      data_nascimento: '2012-08-01',
    },
  ],
  historico_funcional: [
    {
      id: '1',
      matricula: '90001',
      numero_vinculo: '1',
      tipo: 'FERIAS',
      data_inicio: '2020-01-02',
      data_fim: '2020-01-31',
      dias: '30',
      aquisitivo_inicio: '2019-02-01',
      aquisitivo_fim: '2020-01-31',
      situacao: 'GOZADAS',
      terco_constitucional: 'S',
    },
    {
      id: '2',
      matricula: '90001',
      numero_vinculo: '1',
      tipo: 'INCORPORACAO_PUBLICA',
      data_inicio: '1998-01-01',
      data_fim: '2004-12-31',
      dias: '2557',
      portaria: '12/2006',
      descricao: 'ORGAO PUBLICO FICTICIO',
    },
    {
      id: '3',
      matricula: '90001',
      numero_vinculo: '1',
      tipo: 'EVENTO',
      data_inicio: '2005-02-01',
      descricao: 'NOMEACAO',
      portaria: '1/2005',
      evento_setor: 'ESCOLA MODELO',
      evento_cargo: 'PROFESSOR',
      evento_referencia: 'I-A',
      evento_jornada_semanal: '20',
    },
  ],
  historico_financeiro: [
    {
      id: '1',
      matricula: '90001',
      numero_vinculo: '1',
      tipo: 'SALARIO',
      data_inicio: '2005-02-01',
      data_fim: '2019-12-31',
      referencia: 'I-A',
      vigencia_tabela: '2005-01-01',
      valor: '1500.00',
    },
    {
      id: '2',
      matricula: '90001',
      numero_vinculo: '1',
      tipo: 'SALARIO',
      data_inicio: '2020-01-01',
      referencia: 'I-B',
      vigencia_tabela: '2020-01-01',
      valor: '2350.75',
    },
    {
      id: '3',
      matricula: '90001',
      numero_vinculo: '1',
      tipo: 'COMISSAO',
      data_inicio: '2021-03-01',
      data_fim: '2022-02-28',
      codigo: 'DAS-3',
      simbolo: 'DAS',
      valor: '800.00',
    },
  ],
};

const destino = path.resolve(__dirname, '..', 'referencias', 'modelos-importacao');
mkdirSync(destino, { recursive: true });
for (const arquivo of readdirSync(destino)) if (/\.(csv|xlsx)$/.test(arquivo)) rmSync(path.join(destino, arquivo));
for (const [tabela, colunas] of Object.entries(COLUNAS_CARGA)) {
  const linhas = [
    [...colunas],
    ...registros[tabela].map((registro) => colunas.map((coluna) => registro[coluna] ?? '')),
  ];
  writeFileSync(path.join(destino, `${tabela}.csv`), escreverCsv(linhas));
  writeFileSync(path.join(destino, `${tabela}.xlsx`), escreverXlsx(linhas, tabela));
}
process.stdout.write(`Modelos gravados em ${destino}\n`);
