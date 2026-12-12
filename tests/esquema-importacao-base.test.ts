// Spec 003, fatia 1 (T005; data-model.md, seções 4 e 5; research.md R5, R11, R14, R24): esquemas importacao e
// preparo e o gatilho do histórico por comando, num banco descartável criado só pelo esquema consolidado.
import { PLANILHAS_BASE } from '@sisdoc/contratos';
import type { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  emTransacaoDesfeita,
  falha,
  inserirVinculoSintetico,
  PAPEL_APLICATIVO,
  prepararEsquemaDescartavel,
} from './apoio/esquema-descartavel';
import { colunasDaTabela } from './apoio/estrutura-nucleo-ampliado';
import { COLUNAS_COMUNS_PREPARO, COLUNAS_IMPORTACAO_NOVAS, colunasPreparoEsperadas } from './apoio/estrutura-preparo';

async function novaCarga(cliente: Client, situacao: string, extras = ''): Promise<string> {
  const resultado = await cliente.query<{ id: string }>(
    `INSERT INTO importacao.carga (canal, modo, situacao${extras ? ', concluida_em' : ''})
     VALUES ('api', 'completa', $1${extras ? `, ${extras}` : ''}) RETURNING id`,
    [situacao],
  );
  return resultado.rows[0].id;
}

async function usuarioFicticio(cliente: Client): Promise<string> {
  const resultado = await cliente.query<{ id: string }>(
    `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel)
     VALUES (gen_random_uuid(), 'ADM-IMPORTACAO', 'Admin Fictício', 'x', 'admin') RETURNING id`,
  );
  return resultado.rows[0].id;
}

describe('esquemas importacao e preparo da base de 18 tabelas (spec 003, fatia 1)', () => {
  const banco = prepararEsquemaDescartavel('importacao-base');

  it('(a) carga ganha as colunas e situações novas; só uma carga ativa por vez (R14)', async () => {
    const colunas = await colunasDaTabela(banco.cliente(), 'importacao.carga');
    expect(COLUNAS_IMPORTACAO_NOVAS['importacao.carga'].filter((nome) => !colunas.has(nome))).toEqual([]);
    const cliente = banco.cliente();
    for (const ativa of ['conferindo', 'gravando', 'desfazendo']) {
      await emTransacaoDesfeita(cliente, async () => {
        await novaCarga(cliente, ativa);
        for (const outra of ['conferindo', 'gravando', 'desfazendo'])
          expect(
            await falha(
              cliente,
              "INSERT INTO importacao.carga (canal, modo, situacao) VALUES ('api', 'completa', $1)",
              [outra],
            ),
          ).toMatch(/carga_ativa_unica/);
        for (const parada of ['conferida', 'recusada', 'interrompida', 'descartada']) await novaCarga(cliente, parada);
        await novaCarga(cliente, 'conferida');
      });
    }
  });

  it('(b) tem as 7 tabelas novas de importacao e as colunas novas de carga_ocorrencia', async () => {
    const problemas: string[] = [];
    for (const [tabela, esperadas] of Object.entries(COLUNAS_IMPORTACAO_NOVAS)) {
      const reais = await colunasDaTabela(banco.cliente(), tabela);
      problemas.push(...esperadas.filter((coluna) => !reais.has(coluna)).map((coluna) => `${tabela}.${coluna}`));
    }
    expect(problemas).toEqual([]);
    expect(Object.keys(COLUNAS_IMPORTACAO_NOVAS)).toHaveLength(9);
  });

  it('(c) versões, correspondências, cascata e arquivos de carga gravada são imutáveis', async () => {
    const cliente = banco.cliente();
    await emTransacaoDesfeita(cliente, async () => {
      const usuario = await usuarioFicticio(cliente);
      const gravada = await novaCarga(cliente, 'gravada');
      const conferindo = await novaCarga(cliente, 'conferindo');
      await cliente.query(
        `INSERT INTO importacao.versao_artefato (tipo, versao, sha256, conteudo) VALUES ('depara', 1, repeat('a', 64), '{}')`,
      );
      const versao = await cliente.query<{ id: string }>(
        `INSERT INTO importacao.correspondencia_versao (tipo, versao, referencia_aprovacao, registrada_por)
         VALUES ('afastamento', 1, 'APROVACAO FICTICIA', $1) RETURNING id`,
        [usuario],
      );
      await cliente.query(
        `INSERT INTO importacao.correspondencia_item (versao_id, codigo_origem, valor) VALUES ($1, 'LICENCA FICTICIA', '{"tipo":"LICENCA_OUTRA"}')`,
        [versao.rows[0].id],
      );
      const ocorrencia = await cliente.query<{ id: string }>(
        `INSERT INTO importacao.carga_ocorrencia (carga_id, tabela, posicao, tipo, regra) VALUES ($1, 'vinculo', 2, 'rejeitada', 'K6') RETURNING id`,
        [gravada],
      );
      await cliente.query(
        `INSERT INTO importacao.carga_cascata (carga_id, causa_ocorrencia_id, planilha, arquivo, total, linhas)
         VALUES ($1, $2, 'ferias', 'ferias.csv', 2, '{3,4}')`,
        [gravada, ocorrencia.rows[0].id],
      );
      for (const carga of [gravada, conferindo])
        await cliente.query(
          `INSERT INTO importacao.carga_arquivo (carga_id, nome, planilha, linhas, bytes, sha256) VALUES ($1, 'pessoa.csv', 'pessoa', 3, 90, repeat('b', 64))`,
          [carga],
        );
      for (const tabela of ['versao_artefato', 'correspondencia_versao', 'correspondencia_item', 'carga_cascata']) {
        expect(await falha(cliente, `UPDATE importacao.${tabela} SET ${colunaQualquer(tabela)}`), tabela).toMatch(
          /imutável/,
        );
        expect(await falha(cliente, `DELETE FROM importacao.${tabela}`), tabela).toMatch(/imutável/);
      }
      const daGravada = 'FROM importacao.carga_arquivo WHERE carga_id = $1';
      expect(
        await falha(cliente, `UPDATE importacao.carga_arquivo SET linhas = 4 WHERE carga_id = $1`, [gravada]),
      ).toMatch(/imutável/);
      expect(await falha(cliente, `DELETE ${daGravada}`, [gravada])).toMatch(/imutável/);
      await cliente.query('UPDATE importacao.carga_arquivo SET linhas = 4 WHERE carga_id = $1', [conferindo]);
      await cliente.query('DELETE FROM importacao.carga_arquivo WHERE carga_id = $1', [conferindo]);
    });
  });

  it('(d) ocorrências só podem ser apagadas na carga descartada há mais de 30 dias (R24)', async () => {
    const cliente = banco.cliente();
    await emTransacaoDesfeita(cliente, async () => {
      const antiga = await novaCarga(cliente, 'descartada', "now() - interval '31 days'");
      const recente = await novaCarga(cliente, 'descartada', "now() - interval '10 days'");
      const gravada = await novaCarga(cliente, 'gravada', "now() - interval '90 days'");
      for (const carga of [antiga, recente, gravada])
        await cliente.query(
          "INSERT INTO importacao.carga_ocorrencia (carga_id, tabela, posicao, tipo, regra) VALUES ($1, 'pessoa', 2, 'aviso', 'N3')",
          [carga],
        );
      expect(await falha(cliente, "UPDATE importacao.carga_ocorrencia SET regra = 'N4'")).toMatch(/imutável/);
      for (const carga of [recente, gravada])
        expect(await falha(cliente, 'DELETE FROM importacao.carga_ocorrencia WHERE carga_id = $1', [carga])).toMatch(
          /imutável/,
        );
      const apagadas = await cliente.query('DELETE FROM importacao.carga_ocorrencia WHERE carga_id = $1', [antiga]);
      expect(apagadas.rowCount).toBe(1);
    });
  });

  it('(e) preparo tem as 18 tabelas UNLOGGED com as colunas comuns e uma por campo', async () => {
    const tabelas = await banco.cliente().query<{ nome: string; persistencia: string }>(
      `SELECT c.relname AS nome, c.relpersistence AS persistencia FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'preparo' AND c.relkind = 'r' ORDER BY 1`,
    );
    expect(tabelas.rows.map((linha) => linha.nome)).toEqual(PLANILHAS_BASE.map((item) => item.nome).sort());
    expect(new Set(tabelas.rows.map((linha) => linha.persistencia))).toEqual(new Set(['u']));
    const problemas: string[] = [];
    for (const planilha of PLANILHAS_BASE) {
      const reais = await colunasDaTabela(banco.cliente(), `preparo.${planilha.nome}`);
      const esperadas = [...COLUNAS_COMUNS_PREPARO, ...colunasPreparoEsperadas(planilha)];
      const diferentes = esperadas.filter(([coluna, tipo]) => reais.get(coluna)?.tipo !== tipo);
      const aMais = [...reais.keys()].filter((coluna) => !esperadas.some(([nome]) => nome === coluna));
      problemas.push(...diferentes.map(([coluna]) => `${planilha.nome}.${coluna}: ${reais.get(coluna)?.tipo}`));
      problemas.push(...aMais.map((coluna) => `${planilha.nome}.${coluna}: a mais`));
    }
    expect(problemas).toEqual([]);
  });

  it('(e) o papel do aplicativo lê, grava e esvazia o preparo, não cria nada e atualiza as estatísticas', async () => {
    const cliente = banco.cliente();
    const privilegios = await cliente.query<{ nome: string; ok: boolean }>(
      `SELECT c.relname AS nome, has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
              AND has_table_privilege($1, c.oid, 'SELECT') AND has_table_privilege($1, c.oid, 'INSERT')
              AND has_table_privilege($1, c.oid, 'UPDATE') AND has_table_privilege($1, c.oid, 'DELETE')
              AND has_table_privilege($1, c.oid, 'TRUNCATE') AS ok
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'preparo' AND c.relkind = 'r'`,
      [PAPEL_APLICATIVO],
    );
    expect(privilegios.rows.filter((linha) => !linha.ok)).toEqual([]);
    const esquema = await cliente.query<{ uso: boolean; criar: boolean; definer: boolean; executa: boolean }>(
      `SELECT has_schema_privilege($1, 'preparo', 'USAGE') AS uso, has_schema_privilege($1, 'preparo', 'CREATE') AS criar,
              (SELECT prosecdef FROM pg_proc WHERE oid = 'preparo.atualizar_estatisticas()'::regprocedure) AS definer,
              has_function_privilege($1, 'preparo.atualizar_estatisticas()', 'EXECUTE') AS executa`,
      [PAPEL_APLICATIVO],
    );
    expect(esquema.rows[0]).toEqual({ uso: true, criar: false, definer: true, executa: true });
    await emTransacaoDesfeita(cliente, async () => {
      await cliente.query(`SET LOCAL ROLE ${PAPEL_APLICATIVO}`);
      await cliente.query('TRUNCATE preparo.pessoa');
      await cliente.query('SELECT preparo.atualizar_estatisticas()');
      expect(await falha(cliente, 'CREATE TABLE preparo.extra (x integer)')).toMatch(
        /permission denied|permissão negada/,
      );
    });
  });

  it('(f) o gatilho do histórico sobe a revisão de cada vínculo uma vez por comando (R11)', async () => {
    const cliente = banco.cliente();
    const orientacoes = await cliente.query<{ orientacao: string }>(
      `SELECT DISTINCT action_orientation AS orientacao FROM information_schema.triggers
        WHERE trigger_name LIKE 'historico_%_revisa_vinculo%'`,
    );
    expect(orientacoes.rows.map((linha) => linha.orientacao)).toEqual(['STATEMENT']);
    await emTransacaoDesfeita(cliente, async () => {
      for (const matricula of ['R1', 'R2', 'R3']) await inserirVinculoSintetico(cliente, matricula);
      await cliente.query(`INSERT INTO nucleo.historico_funcional (matricula, numero_vinculo, tipo, data_inicio)
        VALUES ('R1', 1, 'FALTA', '2020-01-01'), ('R1', 1, 'FALTA', '2020-01-02'), ('R2', 1, 'FALTA', '2020-01-03')`);
      const revisoes = await cliente.query<{ matricula: string; revisao: string }>(
        "SELECT matricula, revisao_fonte::text AS revisao FROM nucleo.vinculo WHERE matricula IN ('R1', 'R2', 'R3') ORDER BY 1",
      );
      expect(revisoes.rows).toEqual([
        { matricula: 'R1', revisao: '2' },
        { matricula: 'R2', revisao: '2' },
        { matricula: 'R3', revisao: '1' },
      ]);
      await cliente.query("UPDATE nucleo.historico_funcional SET data_fim = data_inicio WHERE matricula = 'R1'");
      await cliente.query("DELETE FROM nucleo.historico_funcional WHERE matricula = 'R2'");
      const depois = await cliente.query<{ revisao: string }>(
        "SELECT revisao_fonte::text AS revisao FROM nucleo.vinculo WHERE matricula IN ('R1', 'R2', 'R3') ORDER BY matricula",
      );
      expect(depois.rows.map((linha) => linha.revisao)).toEqual(['3', '3', '1']);
    });
  });
});

function colunaQualquer(tabela: string): string {
  const atribuicoes: Record<string, string> = {
    versao_artefato: 'versao = 2',
    correspondencia_versao: "referencia_aprovacao = 'OUTRA'",
    correspondencia_item: "codigo_origem = 'OUTRO'",
    carga_cascata: 'total = 3',
  };
  return atribuicoes[tabela];
}
