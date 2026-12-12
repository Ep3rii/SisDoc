// SC-002: o banco criado pelo esquema consolidado corresponde ao dicionário de dados
// (specs/000-baseline/data-model.md) e não tem nenhuma coluna de origem.
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aplicarEsquema } from '../apps/api/dist/esquema/esquema.js';
import { criarClusterPostgres, portaLivre } from './apoio/banco-descartavel';
import { COLUNAS_DE_APOIO, colunasEsperadas } from './apoio/dicionario-dados';

const COLUNAS_DE_ORIGEM = [
  'sistema_origem',
  'id_origem',
  'fonte',
  'origem',
  'hash_conteudo',
  'sincronizado_em',
  'removido_na_fonte_em',
  'lote_importacao_id',
  'importado_em',
];

describe('esquema do modelo de dados alvo (000-baseline)', () => {
  let temporario = '';
  let parar: (() => Promise<void>) | undefined;
  let cliente: Client | undefined;

  beforeAll(async () => {
    const base = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
    temporario = await mkdtemp(path.join(base, 'sisdoc-esquema-'));
    const porta = await portaLivre();
    const senha = randomBytes(18).toString('base64url');
    const cluster = await criarClusterPostgres({
      diretorio: path.join(temporario, 'postgres'),
      porta,
      senhaSuperusuario: senha,
    });
    parar = cluster.parar;
    const administrador = cluster.administrador;
    await administrador.query('CREATE ROLE sisdoc_aplicativo LOGIN');
    await administrador.query('CREATE DATABASE sisdoc_esquema');
    await administrador.end();
    cliente = new Client({
      host: '127.0.0.1',
      port: porta,
      database: 'sisdoc_esquema',
      user: 'postgres',
      password: senha,
    });
    await cliente.connect();
    await cliente.query('BEGIN');
    await aplicarEsquema(cliente, 'sisdoc_aplicativo');
    await cliente.query('COMMIT');
  }, 120_000);

  afterAll(async () => {
    await cliente?.end();
    await parar?.();
    if (temporario) await rm(temporario, { recursive: true, force: true });
  });

  async function colunasReais(): Promise<Map<string, { tipo: string; obrigatoria: boolean }>> {
    const resultado = await cliente!.query<{ tabela: string; coluna: string; tipo: string; nulavel: string }>(`
      SELECT table_schema || '.' || table_name AS tabela, column_name AS coluna, data_type AS tipo, is_nullable AS nulavel
      FROM information_schema.columns WHERE table_schema IN ('nucleo', 'importacao', 'preparo')`);
    return new Map(
      resultado.rows.map((r) => [`${r.tabela}.${r.coluna}`, { tipo: r.tipo, obrigatoria: r.nulavel === 'NO' }]),
    );
  }

  it('cria exatamente os esquemas esperados, sem o esquema legado', async () => {
    const resultado = await cliente!.query<{ nome: string }>(
      "SELECT nspname AS nome FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname NOT IN ('information_schema', 'public') ORDER BY 1",
    );
    expect(resultado.rows.map((r) => r.nome)).toEqual([
      'documentos',
      'extensoes',
      'importacao',
      'nucleo',
      'preparo',
      'seguranca',
    ]);
  });

  it('tem todas as tabelas e colunas do dicionário, com tipo e obrigatoriedade', async () => {
    const reais = await colunasReais();
    const esperadas = colunasEsperadas();
    expect(esperadas.length).toBeGreaterThan(100);
    const problemas: string[] = [];
    for (const esperada of esperadas) {
      const real = reais.get(`${esperada.tabela}.${esperada.coluna}`);
      if (!real) {
        problemas.push(`ausente: ${esperada.tabela}.${esperada.coluna}`);
        continue;
      }
      if (!esperada.tipos.includes(real.tipo))
        problemas.push(`tipo: ${esperada.tabela}.${esperada.coluna} = ${real.tipo}`);
      if (real.obrigatoria !== esperada.obrigatoria)
        problemas.push(`obrigatoriedade: ${esperada.tabela}.${esperada.coluna}`);
    }
    expect(problemas).toEqual([]);
  });

  // Spec 003, fatia 1 (T009): o dicionário cobre também as tabelas novas do núcleo, de importacao e do preparo.
  it('o dicionário descreve as tabelas de nucleo, importacao e preparo que o banco tem', async () => {
    const reais = await cliente!.query<{ tabela: string }>(`
      SELECT n.nspname || '.' || c.relname AS tabela FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind = 'r' AND n.nspname IN ('nucleo', 'importacao', 'preparo') ORDER BY 1`);
    const doDicionario = [...new Set(colunasEsperadas().map((c) => c.tabela))].sort();
    expect(doDicionario).toEqual(reais.rows.map((r) => r.tabela));
    expect(doDicionario.filter((tabela) => tabela.startsWith('preparo.'))).toHaveLength(18);
  });

  it('não tem colunas fora do dicionário', async () => {
    const reais = await colunasReais();
    const esperadas = new Set(colunasEsperadas().map((c) => `${c.tabela}.${c.coluna}`));
    for (const [tabela, extras] of Object.entries(COLUNAS_DE_APOIO))
      for (const extra of extras) esperadas.add(`${tabela}.${extra}`);
    expect([...reais.keys()].filter((chave) => !esperadas.has(chave)).sort()).toEqual([]);
  });

  // A única exceção é a da constituição (princípio I, desde a 2.0.0): o campo de origem que a própria fonte traz
  // como dado do registro, `ato_funcional.origem` (SIARH, DOSSIÊ FÍSICO ou CADASTRO MANUAL), gravado como veio.
  it('não tem nenhuma coluna de origem em nenhum esquema, salvo a origem do ato trazida pela fonte', async () => {
    const resultado = await cliente!.query<{ coluna: string }>(
      `
      SELECT table_schema || '.' || table_name || '.' || column_name AS coluna FROM information_schema.columns
      WHERE table_schema IN ('documentos', 'importacao', 'nucleo', 'seguranca') AND column_name = ANY($1)`,
      [COLUNAS_DE_ORIGEM],
    );
    expect(resultado.rows.map((r) => r.coluna)).toEqual(['nucleo.ato_funcional.origem']);
  });

  // Fatia 3 da 002 (contracts/bloqueio-banco.md item 3): só uma trigger nova; nenhuma tabela, coluna ou tipo muda.
  it('protege os cargos comissionados com encaminhamento aberto (trigger cargo_encaminhado)', async () => {
    const resultado = await cliente!.query<{ evento: string; momento: string; acao: string }>(`
      SELECT event_manipulation AS evento, action_timing AS momento, action_statement AS acao
      FROM information_schema.triggers
      WHERE event_object_schema = 'documentos' AND event_object_table = 'documento_cargo_comissionado'
        AND trigger_name = 'cargo_encaminhado'
      ORDER BY event_manipulation`);
    expect(resultado.rows.map((linha) => linha.evento)).toEqual(['DELETE', 'INSERT', 'UPDATE']);
    expect(new Set(resultado.rows.map((linha) => linha.momento))).toEqual(new Set(['BEFORE']));
    expect(new Set(resultado.rows.map((linha) => linha.acao))).toEqual(
      new Set(['EXECUTE FUNCTION documentos.proteger_filho_encaminhado()']),
    );
  });

  it('rejeita CPF do dependente igual ao do titular e campos de férias fora de FERIAS', async () => {
    const hash = randomBytes(32);
    await cliente!.query('BEGIN');
    try {
      const pessoa = await cliente!.query<{ id: string }>(
        `
        INSERT INTO nucleo.pessoa (cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
        VALUES ('\\x01', $1, 'PESSOA FICTICIA', 'pessoa ficticia', '1980-01-01') RETURNING id`,
        [hash],
      );
      await cliente!.query('SAVEPOINT s');
      await expect(
        cliente!.query(
          `
        INSERT INTO nucleo.dependente (pessoa_id, seq, nome_cifrado, cpf_dependente_cifrado, cpf_dependente_hash, parentesco, data_nascimento)
        VALUES ($1, 1, '\\x01', '\\x01', $2, 'FILHO', '2010-01-01')`,
          [pessoa.rows[0].id, hash],
        ),
      ).rejects.toThrow(/titular/);
      await cliente!.query('ROLLBACK TO SAVEPOINT s');
      await cliente!.query("INSERT INTO nucleo.matricula (matricula, pessoa_id) VALUES ('1001', $1)", [
        pessoa.rows[0].id,
      ]);
      await cliente!.query(
        `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao, cargo_codigo, cargo_descricao)
        VALUES ('1001', 1, $1, 'ATIVO', 'ESTATUTARIO', '2000-01-01', 'C1', 'CARGO FICTICIO')`,
        [pessoa.rows[0].id],
      );
      await expect(
        cliente!.query(`
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio, terco_constitucional)
        VALUES (1, '1001', 1, 'FALTA', '2020-01-01', 'S')`),
      ).rejects.toThrow(/historico_funcional_ferias_check/);
    } finally {
      await cliente!.query('ROLLBACK');
    }
  });

  it('incrementa a revisão do vínculo quando um histórico dele muda', async () => {
    await cliente!.query('BEGIN');
    try {
      const pessoa = await cliente!.query<{ id: string }>(
        `
        INSERT INTO nucleo.pessoa (cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
        VALUES ('\\x01', $1, 'PESSOA FICTICIA', 'pessoa ficticia', '1980-01-01') RETURNING id`,
        [randomBytes(32)],
      );
      await cliente!.query("INSERT INTO nucleo.matricula (matricula, pessoa_id) VALUES ('2002', $1)", [
        pessoa.rows[0].id,
      ]);
      await cliente!.query(
        `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao, cargo_codigo, cargo_descricao)
        VALUES ('2002', 1, $1, 'ATIVO', 'ESTATUTARIO', '2000-01-01', 'C1', 'CARGO FICTICIO')`,
        [pessoa.rows[0].id],
      );
      const revisao = async () =>
        (
          await cliente!.query<{ r: string }>(
            "SELECT revisao_fonte::text AS r FROM nucleo.vinculo WHERE matricula = '2002'",
          )
        ).rows[0].r;
      expect(await revisao()).toBe('1');
      await cliente!.query(`
        INSERT INTO nucleo.historico_financeiro (id, matricula, numero_vinculo, tipo, data_inicio, valor)
        VALUES (10, '2002', 1, 'SALARIO', '2020-01-01', 1234.50)`);
      expect(await revisao()).toBe('2');
    } finally {
      await cliente!.query('ROLLBACK');
    }
  });
});
