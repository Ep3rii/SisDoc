// Estrutura esperada do núcleo ampliado (spec 003, data-model.md, seções 2 e 3) e consultas ao catálogo do
// PostgreSQL para conferi-la. Só nomes e tipos: nenhum dado.
import type { Client } from 'pg';

/** [coluna, tipo do information_schema, tamanho do CHECK char_length (ou null)]; todas anuláveis. */
type ColunaNova = [string, string, number | null];

export const COLUNAS_NOVAS: Record<string, ColunaNova[]> = {
  'nucleo.pessoa': [
    ['cod_pessoa', 'integer', null],
    ['nome_social', 'text', 120],
    ['uf_nascimento', 'text', 2],
    ['rg_uf', 'text', 2],
    ['ctps_uf', 'text', 2],
    ['escolaridade', 'text', 40],
    ['end_complemento_cifrado', 'bytea', null],
    ['email_cifrado', 'bytea', null],
    ['telefone_cifrado', 'bytea', null],
    ['hash_sensivel', 'bytea', null],
    ['carga_inclusao_id', 'uuid', null],
  ],
  'nucleo.matricula': [['carga_inclusao_id', 'uuid', null]],
  'nucleo.dependente': [['carga_inclusao_id', 'uuid', null]],
  'nucleo.vinculo': [
    ['matricula_siarh', 'text', 15],
    ['id_funcionario', 'bigint', null],
    ['cod_vinculo', 'integer', null],
    ['tipo_vinculo_descricao', 'text', 40],
    ['processo_admissao', 'text', 30],
    ['status_admissao', 'text', 20],
    ['fim_contrato', 'date', null],
    ['motivo_codigo', 'integer', null],
    ['cargo_origem', 'text', 100],
    ['carreira', 'text', 60],
    ['tabela_salarial', 'text', 15],
    ['letra_padrao', 'text', 1],
    ['valor_salario', 'numeric', null],
    ['horas_mensais', 'integer', null],
    ['secretaria_codigo', 'text', 10],
    ['secretaria', 'text', 100],
    ['secretaria_sigla', 'text', 15],
    ['local_codigo', 'text', 10],
    ['local', 'text', 100],
    ['data_base_tempo', 'date', null],
    ['readaptado', 'boolean', null],
    ['data_aposentadoria', 'date', null],
    ['beneficio_aposentadoria', 'text', 60],
    ['data_licenca_premio', 'date', null],
    ['tipo_orcamento', 'text', 10],
    ['carga_inclusao_id', 'uuid', null],
  ],
  'nucleo.historico_funcional': [
    ['chave_carga', 'text', 200],
    ['tipo_recebido', 'text', 60],
    ['situacao_recebida', 'text', 20],
    ['conta_efetivo_exercicio', 'boolean', null],
    ['suspende_estagio', 'boolean', null],
    ['ato_data', 'date', null],
    ['memorando', 'text', 30],
    ['evento_cargo_codigo', 'text', 10],
    ['evento_horas_mensais', 'integer', null],
    ['evento_valor', 'numeric', null],
    ['hash_sensivel', 'bytea', null],
    ['carga_inclusao_id', 'uuid', null],
  ],
  'nucleo.historico_financeiro': [
    ['chave_carga', 'text', 200],
    ['cargo_codigo', 'text', 10],
    ['cargo_descricao', 'text', 100],
    ['horas_mensais', 'integer', null],
    ['letra_padrao', 'text', 1],
    ['tabela_salarial', 'text', 15],
    ['nivel', 'text', 20],
    ['classe', 'text', 5],
    ['lotacao_codigo', 'text', 10],
    ['lotacao', 'text', 100],
    ['secretaria_codigo', 'text', 10],
    ['secretaria', 'text', 100],
    ['especialidade', 'text', 100],
    ['carreira', 'text', 60],
    ['carga_inclusao_id', 'uuid', null],
  ],
};

const VINCULO = 'FOREIGN KEY (matricula, numero_vinculo) REFERENCES nucleo.vinculo(matricula, numero_vinculo)';

/** Chaves das 13 tabelas novas: primária, únicas e estrangeiras (pg_get_constraintdef). */
export const CHAVES_TABELAS_NOVAS: Record<string, string[]> = {
  'nucleo.evento': ['PRIMARY KEY (cod_evento)'],
  'nucleo.evento_marcacao': [
    'PRIMARY KEY (id)',
    'FOREIGN KEY (cod_evento) REFERENCES nucleo.evento(cod_evento)',
    'FOREIGN KEY (registrado_por) REFERENCES seguranca.usuario(id)',
  ],
  'nucleo.lancamento_financeiro': [
    'PRIMARY KEY (id)',
    'UNIQUE (matricula, numero_vinculo, ano, mes, tipo_folha, cod_evento)',
    VINCULO,
    'FOREIGN KEY (cod_evento) REFERENCES nucleo.evento(cod_evento)',
  ],
  'nucleo.ato_funcional': ['PRIMARY KEY (id_ato)', VINCULO],
  'nucleo.documento_referencia': ['PRIMARY KEY (id_documento)', 'UNIQUE (matricula, numero_vinculo, pagina)', VINCULO],
  'nucleo.fator_avaliacao': ['PRIMARY KEY (cod_fator)'],
  'nucleo.estagio_probatorio': ['PRIMARY KEY (matricula, numero_vinculo)', VINCULO],
  'nucleo.avaliacao': ['PRIMARY KEY (id_avaliacao)', VINCULO],
  'nucleo.avaliacao_fator': [
    'PRIMARY KEY (id_avaliacao, fator)',
    'FOREIGN KEY (id_avaliacao) REFERENCES nucleo.avaliacao(id_avaliacao)',
    'FOREIGN KEY (fator) REFERENCES nucleo.fator_avaliacao(cod_fator)',
  ],
  'nucleo.progressao': ['PRIMARY KEY (matricula, numero_vinculo, data_processamento)', VINCULO],
  'nucleo.promocao': ['PRIMARY KEY (matricula, numero_vinculo, data_processamento)', VINCULO],
  'nucleo.capacitacao_titulacao': ['PRIMARY KEY (id)', 'UNIQUE (chave_carga)', VINCULO],
  'nucleo.comissao_desenvolvimento': ['PRIMARY KEY (matricula, numero_vinculo, mandato_inicio)', VINCULO],
};

/** Colunas com valor calculado recebido da origem (data-model.md, seção 3.3) e a regra que as confere. */
export const VALORES_RECEBIDOS: [string, string, string][] = [
  ['nucleo.estagio_probatorio', 'data_fim_prevista', 'R5'],
  ['nucleo.estagio_probatorio', 'dias_suspensos', 'R4'],
  ['nucleo.avaliacao', 'nota_chefia', 'R1'],
  ['nucleo.avaliacao', 'divergencia_maior_20', 'N23'],
  ['nucleo.avaliacao', 'nota_final', 'R2'],
  ['nucleo.avaliacao', 'conceito', 'R3'],
  ['nucleo.progressao', 'media_avaliacoes', 'R6'],
  ['nucleo.promocao', 'media_3_ultimas', 'R7'],
];

export type ColunaReal = { tipo: string; nula: boolean; tamanho: number | null };

/** Tipo, anulabilidade e o limite do CHECK char_length de cada coluna da tabela. */
export async function colunasDaTabela(cliente: Client, tabela: string): Promise<Map<string, ColunaReal>> {
  const [esquema, nome] = tabela.split('.');
  const colunas = await cliente.query<{ coluna: string; tipo: string; nula: string }>(
    `SELECT column_name AS coluna, data_type AS tipo, is_nullable AS nula FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = $2`,
    [esquema, nome],
  );
  const restricoes = await definicoesDaTabela(cliente, tabela, 'c');
  return new Map(
    colunas.rows.map((linha) => {
      const limites = restricoes
        .map((definicao) => new RegExp(`char_length\\(${linha.coluna}\\) <= (\\d+)`).exec(definicao))
        .filter((achado) => achado !== null)
        .map((achado) => Number(achado[1]));
      const tamanho = limites.length ? Math.min(...limites) : null;
      return [linha.coluna, { tipo: linha.tipo, nula: linha.nula === 'YES', tamanho }];
    }),
  );
}

/** Definições das restrições de um tipo (p, u, f, c) da tabela. */
export async function definicoesDaTabela(cliente: Client, tabela: string, tipos: string): Promise<string[]> {
  const resultado = await cliente.query<{ definicao: string }>(
    `SELECT pg_get_constraintdef(oid) AS definicao FROM pg_constraint
      WHERE conrelid = $1::regclass AND contype::text = ANY(string_to_array($2, NULL)) ORDER BY conname`,
    [tabela, tipos],
  );
  return resultado.rows.map((linha) => linha.definicao);
}
