import { randomBytes, randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { ProtetorDados } from '../../../../apps/api/dist/seguranca/protecao-dados.js';
import { cpfSintetico } from '../../dados-sinteticos.js';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco, criarCliente, inserirPessoaEVinculo, rejeitarSql } from '../banco';

type Cliente = Awaited<ReturnType<typeof conectarBanco>>;
type PessoaEVinculo = Awaited<ReturnType<typeof inserirPessoaEVinculo>>;

export async function validarModeloNovo(ambiente: AmbienteFundacao): Promise<void> {
  const cliente = await conectarBanco(ambiente, 'migrador');
  await cliente.query('BEGIN');
  try {
    const primeiro = await inserirPessoaEVinculo(cliente);
    const segundo = await inserirPessoaEVinculo(cliente);
    await conferirPessoaEVinculo(cliente, primeiro, segundo);
    await conferirHistoricos(cliente, primeiro.matricula);
    await conferirDependentes(cliente, primeiro.pessoa);
    await conferirCargaImutavel(cliente);
  } finally {
    await cliente.query('ROLLBACK');
    await cliente.end();
  }
}

/** CPF único, chave do vínculo, vínculo da pessoa da matrícula e datas coerentes. */
async function conferirPessoaEVinculo(cliente: Cliente, primeiro: PessoaEVinculo, segundo: PessoaEVinculo) {
  // CPF único (pelo HMAC).
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
        SELECT gen_random_uuid(), cpf_cifrado, cpf_hash, 'Pessoa repetida', 'pessoa repetida', data_nascimento
          FROM nucleo.pessoa WHERE id = $1
      `,
    [primeiro.pessoa],
    '23505',
  );
  // Vínculo: chave matrícula + número.
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao,
          cargo_codigo, cargo_descricao)
        VALUES ($1, 1, $2, 'ATIVO', 'ESTATUTARIO', '2000-01-01', 'C1', 'CARGO SINTETICO')
      `,
    [primeiro.matricula, primeiro.pessoa],
    '23505',
  );
  // O vínculo pertence à pessoa da matrícula.
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao,
          cargo_codigo, cargo_descricao)
        VALUES ($1, 2, $2, 'ATIVO', 'ESTATUTARIO', '2000-01-01', 'C1', 'CARGO SINTETICO')
      `,
    [primeiro.matricula, segundo.pessoa],
    '23503',
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao,
          data_desligamento, cargo_codigo, cargo_descricao)
        VALUES ($1, 2, $2, 'ATIVO', 'ESTATUTARIO', '2000-01-02', '2000-01-01', 'C1', 'CARGO SINTETICO')
      `,
    [primeiro.matricula, primeiro.pessoa],
    '23514',
  );
}

/** Histórico: vínculo existente, tipo da lista, campos de férias só em FERIAS, datas coerentes. */
async function conferirHistoricos(cliente: Cliente, matricula: string) {
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio)
        VALUES (1, $1, 9, 'FALTA', '2024-01-01')
      `,
    [matricula],
    '23503',
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio)
        VALUES (1, $1, 1, 'AFASTAMENTO', '2024-01-01')
      `,
    [matricula],
    '23514',
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio, situacao)
        VALUES (1, $1, 1, 'FALTA', '2024-01-01', 'GOZADAS')
      `,
    [matricula],
    '23514',
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio, data_fim)
        VALUES (1, $1, 1, 'FALTA', '2024-02-02', '2024-02-01')
      `,
    [matricula],
    '23514',
  );
  await inserirHistoricosERecusarSalarioNegativo(cliente, matricula);
}

/** Férias e incorporação válidas no histórico funcional; salário negativo recusado no financeiro. */
async function inserirHistoricosERecusarSalarioNegativo(cliente: Cliente, matricula: string) {
  await cliente.query(
    `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio, data_fim, dias,
          aquisitivo_inicio, aquisitivo_fim, situacao, terco_constitucional)
        VALUES (1, $1, 1, 'FERIAS', '2024-02-01', '2024-03-01', 30, '2023-01-01', '2023-12-31', 'GOZADAS', 'S')
      `,
    [matricula],
  );
  await cliente.query(
    `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio, data_fim, dias, portaria)
        VALUES (2, $1, 1, 'INCORPORACAO_PUBLICA', '1990-01-01', '1994-12-31', 1826, '123/2001')
      `,
    [matricula],
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.historico_financeiro (id, matricula, numero_vinculo, tipo, data_inicio, valor)
        VALUES (1, $1, 1, 'SALARIO', '2024-01-01', -1)
      `,
    [matricula],
    '23514',
  );
  await cliente.query(
    `
        INSERT INTO nucleo.historico_financeiro (id, matricula, numero_vinculo, tipo, data_inicio, valor)
        VALUES (1, $1, 1, 'SALARIO', '2024-01-01', 1234.50)
      `,
    [matricula],
  );
}

/** Dependente: CPF opcional, nunca o do titular, único no titular. */
async function conferirDependentes(cliente: Cliente, pessoa: string) {
  const hashTitular = (
    await cliente.query<{ cpf_hash: Buffer }>('SELECT cpf_hash FROM nucleo.pessoa WHERE id = $1', [pessoa])
  ).rows[0].cpf_hash;
  await cliente.query(
    `
        INSERT INTO nucleo.dependente (pessoa_id, seq, nome_cifrado, parentesco, data_nascimento)
        VALUES ($1, 1, $2, 'FILHO', '2015-01-01')
      `,
    [pessoa, randomBytes(40)],
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.dependente (pessoa_id, seq, nome_cifrado, cpf_dependente_cifrado, cpf_dependente_hash, parentesco, data_nascimento)
        VALUES ($1, 2, $2, $2, $3, 'FILHO', '2015-01-01')
      `,
    [pessoa, randomBytes(40), hashTitular],
    '23514',
  );
  const hashDependente = randomBytes(32);
  await cliente.query(
    `
        INSERT INTO nucleo.dependente (pessoa_id, seq, nome_cifrado, cpf_dependente_cifrado, cpf_dependente_hash, parentesco, data_nascimento)
        VALUES ($1, 2, $2, $2, $3, 'CONJUGE', '1985-01-01')
      `,
    [pessoa, randomBytes(40), hashDependente],
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO nucleo.dependente (pessoa_id, seq, nome_cifrado, cpf_dependente_cifrado, cpf_dependente_hash, parentesco, data_nascimento)
        VALUES ($1, 3, $2, $2, $3, 'FILHO', '2016-01-01')
      `,
    [pessoa, randomBytes(40), hashDependente],
    '23505',
  );
}

/** Registros de carga são imutáveis. */
async function conferirCargaImutavel(cliente: Cliente) {
  const carga = randomUUID();
  await cliente.query(
    "INSERT INTO importacao.carga (id, canal, modo, situacao) VALUES ($1, 'api', 'incremental', 'gravada')",
    [carga],
  );
  await cliente.query(
    `
        INSERT INTO importacao.carga_ocorrencia (carga_id, tabela, posicao, tipo, motivo)
        VALUES ($1, 'vinculo', 3, 'rejeitada', 'Matrícula inexistente.')
      `,
    [carga],
  );
  await rejeitarSql(cliente, 'DELETE FROM importacao.carga_ocorrencia WHERE carga_id = $1', [carga], '55000');
}

export async function persistirCpfCifrado(ambiente: AmbienteFundacao): Promise<void> {
  const cliente = criarCliente(ambiente, 'migrador');
  const protetor = new ProtetorDados({
    cifra: randomBytes(32).toString('base64'),
    hmac: randomBytes(32).toString('base64'),
  });
  const pessoa = randomUUID();
  const cpf = cpfSintetico();
  const contexto = { schema: 'nucleo' as const, tabela: 'pessoa', registroId: pessoa, campo: 'cpf_cifrado' };
  const cifrado = protetor.cifrar(Buffer.from(cpf, 'ascii'), contexto);
  await cliente.connect();
  await cliente.query('BEGIN');
  try {
    await cliente.query(
      `
        INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
        VALUES ($1, $2, $3, 'Pessoa sintética', 'pessoa sintetica', '1980-01-01')
      `,
      [pessoa, cifrado, protetor.hashCpf(cpf)],
    );
    const resultado = await cliente.query<{ cpf_cifrado: Buffer; cpf_hash: Buffer }>(
      'SELECT cpf_cifrado, cpf_hash FROM nucleo.pessoa WHERE cpf_hash = $1',
      [protetor.hashCpf(cpf)],
    );
    expect(resultado.rows).toHaveLength(1);
    expect(resultado.rows[0].cpf_cifrado.includes(Buffer.from(cpf, 'ascii'))).toBe(false);
    expect(protetor.decifrar(resultado.rows[0].cpf_cifrado, contexto).toString('ascii')).toBe(cpf);
    await rejeitarSql(
      cliente,
      `
        INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
        VALUES ($1, $2, $3, 'Outra pessoa sintética', 'outra pessoa sintetica', '1980-01-01')
      `,
      [randomUUID(), randomBytes(48), protetor.hashCpf(cpf)],
      '23505',
    );
  } finally {
    await cliente.query('ROLLBACK');
    await cliente.end();
  }
}
