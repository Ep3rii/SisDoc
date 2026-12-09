// Mapeamento lógico ↔ físico das tabelas do núcleo (spec 000-baseline, data-model.md):
// colunas, tipos para leitura textual e quais são cifradas. Usado pela importação única.
import type { TabelaCarga } from '@sisdoc/contratos';

export type TipoFisico = 'texto' | 'data' | 'hora' | 'inteiro' | 'valor' | 'uuid' | 'bytea';

/** Coluna lógica do layout e como ela é gravada. */
export type ColunaMapeada = {
  logica: string;
  fisica: string;
  tipo: TipoFisico;
  /** Cifrada em repouso (a coluna física é bytea). */
  cifrada?: boolean;
  /** Coluna física com HMAC (só CPF). */
  hash?: string;
};

const t = (logica: string, tipo: TipoFisico = 'texto'): ColunaMapeada => ({ logica, fisica: logica, tipo });
const c = (logica: string, fisica: string): ColunaMapeada => ({ logica, fisica, tipo: 'texto', cifrada: true });

/** Colunas lógicas por tabela, exceto as que identificam a linha (tratadas por cada tabela). */
export const COLUNAS_NUCLEO: Record<TabelaCarga, readonly ColunaMapeada[]> = {
  pessoa: [
    t('nome'),
    t('data_nascimento', 'data'),
    t('sexo'),
    t('estado_civil'),
    t('nacionalidade'),
    t('naturalidade'),
    c('nome_mae', 'nome_mae_cifrado'),
    c('nome_pai', 'nome_pai_cifrado'),
    c('rg_numero', 'rg_numero_cifrado'),
    t('rg_orgao_emissor'),
    t('rg_data_expedicao', 'data'),
    c('titulo_eleitor', 'titulo_eleitor_cifrado'),
    t('titulo_zona'),
    t('titulo_secao'),
    c('ctps_numero', 'ctps_numero_cifrado'),
    t('ctps_serie'),
    c('pis_pasep', 'pis_pasep_cifrado'),
    c('habilitacao', 'habilitacao_cifrada'),
    c('end_logradouro', 'end_logradouro_cifrado'),
    c('end_numero', 'end_numero_cifrado'),
    t('end_bairro'),
    t('end_cidade'),
    t('end_uf'),
    c('end_cep', 'end_cep_cifrado'),
    t('forma_pagamento'),
    t('banco'),
    c('agencia', 'agencia_cifrada'),
    c('conta_corrente', 'conta_corrente_cifrada'),
    t('sindicato'),
  ],
  matricula: [t('matricula_2')],
  vinculo: [
    t('situacao'),
    t('categoria'),
    t('regime_juridico'),
    t('tipo_vinculo'),
    t('motivo'),
    t('data_nomeacao', 'data'),
    t('data_posse', 'data'),
    t('data_exercicio', 'data'),
    t('data_admissao', 'data'),
    t('data_desligamento', 'data'),
    t('cargo_codigo'),
    t('cargo_descricao'),
    t('cargo_cbo'),
    t('classe'),
    t('nivel'),
    t('referencia'),
    t('codigo_orgao'),
    t('orgao'),
    t('orgao_vinculacao'),
    t('setor_sigla'),
    t('setor'),
    t('unidade_exercicio'),
    t('turno'),
    t('jornada_semanal', 'inteiro'),
    t('horario_inicio', 'hora'),
    t('horario_fim', 'hora'),
    t('vinculo_anterior'),
    t('vinculo_posterior'),
  ],
  dependente: [
    c('nome', 'nome_cifrado'),
    {
      logica: 'cpf_dependente',
      fisica: 'cpf_dependente_cifrado',
      tipo: 'texto',
      cifrada: true,
      hash: 'cpf_dependente_hash',
    },
    t('parentesco'),
    t('data_nascimento', 'data'),
  ],
  historico_funcional: [
    t('matricula'),
    t('numero_vinculo', 'inteiro'),
    t('tipo'),
    t('data_inicio', 'data'),
    t('data_fim', 'data'),
    t('dias', 'inteiro'),
    c('descricao', 'descricao_cifrada'),
    t('codigo_ocorrencia'),
    t('portaria'),
    t('aquisitivo_inicio', 'data'),
    t('aquisitivo_fim', 'data'),
    t('situacao'),
    t('terco_constitucional'),
    t('evento_setor'),
    t('evento_cargo'),
    t('evento_referencia'),
    t('evento_jornada_semanal', 'inteiro'),
    c('observacao', 'observacao_cifrada'),
  ],
  historico_financeiro: [
    t('matricula'),
    t('numero_vinculo', 'inteiro'),
    t('tipo'),
    t('data_inicio', 'data'),
    t('data_fim', 'data'),
    t('referencia'),
    t('vigencia_tabela', 'data'),
    t('codigo'),
    t('simbolo'),
    t('descricao'),
    t('valor', 'valor'),
    t('observacao'),
  ],
};

/** Colunas físicas completas (para leitura da imagem anterior e restauração ao desfazer). */
export const COLUNAS_FISICAS: Record<TabelaCarga, Record<string, TipoFisico>> = {
  pessoa: {
    id: 'uuid',
    cpf_cifrado: 'bytea',
    cpf_hash: 'bytea',
    nome_busca: 'texto',
    carga_id: 'uuid',
    ...Object.fromEntries(COLUNAS_NUCLEO.pessoa.map((col) => [col.fisica, col.cifrada ? 'bytea' : col.tipo])),
  },
  matricula: { matricula: 'texto', pessoa_id: 'uuid', matricula_2: 'texto', carga_id: 'uuid' },
  vinculo: {
    matricula: 'texto',
    numero_vinculo: 'inteiro',
    id: 'uuid',
    pessoa_id: 'uuid',
    carga_id: 'uuid',
    ...Object.fromEntries(COLUNAS_NUCLEO.vinculo.map((col) => [col.fisica, col.tipo])),
  },
  dependente: {
    pessoa_id: 'uuid',
    seq: 'inteiro',
    cpf_dependente_hash: 'bytea',
    carga_id: 'uuid',
    ...Object.fromEntries(COLUNAS_NUCLEO.dependente.map((col) => [col.fisica, col.cifrada ? 'bytea' : col.tipo])),
  },
  historico_funcional: {
    id: 'inteiro',
    carga_id: 'uuid',
    ...Object.fromEntries(
      COLUNAS_NUCLEO.historico_funcional.map((col) => [col.fisica, col.cifrada ? 'bytea' : col.tipo]),
    ),
  },
  historico_financeiro: {
    id: 'inteiro',
    carga_id: 'uuid',
    ...Object.fromEntries(COLUNAS_NUCLEO.historico_financeiro.map((col) => [col.fisica, col.tipo])),
  },
};

/** Colunas que formam a chave física de cada tabela. */
export const CHAVES_FISICAS: Record<TabelaCarga, readonly string[]> = {
  pessoa: ['id'],
  matricula: ['matricula'],
  vinculo: ['matricula', 'numero_vinculo'],
  dependente: ['pessoa_id', 'seq'],
  historico_funcional: ['id'],
  historico_financeiro: ['id'],
};

/** Expressão SELECT que devolve a coluna como texto estável (datas, horas e valores sem conversão do driver). */
export function selecionar(coluna: string, tipo: TipoFisico): string {
  switch (tipo) {
    case 'data':
      return `to_char(${coluna}, 'YYYY-MM-DD') AS ${coluna}`;
    case 'hora':
      return `to_char(${coluna}, 'HH24:MI') AS ${coluna}`;
    case 'valor':
      return `${coluna}::text AS ${coluna}`;
    case 'inteiro':
      return `${coluna}::int8::text AS ${coluna}`;
    case 'uuid':
      return `${coluna}::text AS ${coluna}`;
    default:
      return coluna;
  }
}

/** SELECT de todas as colunas físicas de uma tabela, em formato textual estável. */
export function listaSelecao(tabela: TabelaCarga): string {
  return Object.entries(COLUNAS_FISICAS[tabela])
    .map(([coluna, tipo]) => selecionar(coluna, tipo))
    .join(', ');
}
