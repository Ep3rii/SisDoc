// Spec 003, fatia 1 (T004; data-model.md, seções 2 e 3; FR-008, FR-010, FR-015 a FR-018, FR-066; D3): núcleo
// ampliado num banco descartável criado só pelo esquema consolidado. Só dados sintéticos.
import { describe, expect, it } from 'vitest';
import {
  emTransacaoDesfeita,
  falha,
  inserirVinculoSintetico,
  prepararEsquemaDescartavel,
} from './apoio/esquema-descartavel';
import {
  CHAVES_TABELAS_NOVAS,
  COLUNAS_NOVAS,
  colunasDaTabela,
  definicoesDaTabela,
  VALORES_RECEBIDOS,
} from './apoio/estrutura-nucleo-ampliado';

const HISTORICO = `INSERT INTO nucleo.historico_funcional (matricula, numero_vinculo, tipo, data_inicio, chave_carga,
  evento_cargo, evento_cargo_codigo, evento_horas_mensais, evento_valor) VALUES ($1, 1, $2, '2020-01-01', $3, $4, $5, $6, $7)`;
const FINANCEIRO = `INSERT INTO nucleo.historico_financeiro (matricula, numero_vinculo, tipo, data_inicio, valor, chave_carga)
  VALUES ($1, 1, $2, $3, $4, $5)`;

describe('núcleo ampliado da base de 18 tabelas (spec 003, fatia 1)', () => {
  const banco = prepararEsquemaDescartavel('nucleo-ampliado');

  it('(a) tem as colunas novas com tipo, tamanho e anulabilidade do data-model, seção 2', async () => {
    const problemas: string[] = [];
    for (const [tabela, colunas] of Object.entries(COLUNAS_NOVAS)) {
      const reais = await colunasDaTabela(banco.cliente(), tabela);
      const diferentes = colunas.filter(([coluna, tipo, tamanho]) => {
        const real = reais.get(coluna);
        return real?.tipo !== tipo || real.tamanho !== tamanho || !real.nula;
      });
      problemas.push(...diferentes.map(([coluna]) => `${tabela}.${coluna}: ${JSON.stringify(reais.get(coluna))}`));
    }
    expect(problemas).toEqual([]);
    const vinculo = await colunasDaTabela(banco.cliente(), 'nucleo.vinculo');
    expect([
      vinculo.get('situacao')?.tamanho,
      vinculo.get('nivel')?.tamanho,
      vinculo.get('referencia')?.tamanho,
    ]).toEqual([30, 20, 20]);
    const financeiro = await colunasDaTabela(banco.cliente(), 'nucleo.historico_financeiro');
    expect(financeiro.get('valor')?.nula).toBe(true);
  });

  it('(b) situação aceita 30 caracteres e recusa 31; nível e referência aceitam 20 e recusam 21 (G13)', async () => {
    const cliente = banco.cliente();
    await emTransacaoDesfeita(cliente, async () => {
      await inserirVinculoSintetico(cliente, 'T1', 1, { nivel: 'N'.repeat(20), referencia: 'R'.repeat(20) });
      await cliente.query("UPDATE nucleo.vinculo SET situacao = repeat('S', 30)");
      expect(await falha(cliente, "UPDATE nucleo.vinculo SET situacao = repeat('S', 31)")).toMatch(/situacao_check/);
      expect(await falha(cliente, "UPDATE nucleo.vinculo SET nivel = repeat('N', 21)")).toMatch(/nivel_check/);
      expect(await falha(cliente, "UPDATE nucleo.vinculo SET referencia = repeat('R', 21)")).toMatch(
        /referencia_check/,
      );
    });
  });

  it('(c) matrícula do SIARH e id_funcionario únicos; cod_pessoa único só quando preenchido', async () => {
    const cliente = banco.cliente();
    await emTransacaoDesfeita(cliente, async () => {
      await inserirVinculoSintetico(cliente, 'U1', 1, { matricula_siarh: '1000001', id_funcionario: 501 });
      await inserirVinculoSintetico(cliente, 'U2', 1, { matricula_siarh: '1000002', id_funcionario: 502 });
      expect(
        await falha(cliente, "UPDATE nucleo.vinculo SET matricula_siarh = '1000001' WHERE matricula = 'U2'"),
      ).toMatch(/matricula_siarh/);
      expect(await falha(cliente, "UPDATE nucleo.vinculo SET id_funcionario = 501 WHERE matricula = 'U2'")).toMatch(
        /id_funcionario/,
      );
      await cliente.query('UPDATE nucleo.pessoa SET cod_pessoa = NULL');
      await cliente.query(
        "UPDATE nucleo.pessoa SET cod_pessoa = 7 WHERE id = (SELECT pessoa_id FROM nucleo.vinculo WHERE matricula = 'U1')",
      );
      expect(await falha(cliente, 'UPDATE nucleo.pessoa SET cod_pessoa = 7')).toMatch(/cod_pessoa/);
    });
  });

  it('(d) ids dos históricos gerados quando omitidos e aceitos quando informados; chave_carga única', async () => {
    const cliente = banco.cliente();
    await emTransacaoDesfeita(cliente, async () => {
      await inserirVinculoSintetico(cliente, 'H1');
      const gerado = await cliente.query<{ id: string }>(
        "INSERT INTO nucleo.historico_funcional (matricula, numero_vinculo, tipo, data_inicio, chave_carga) VALUES ('H1', 1, 'FALTA', '2020-01-01', 'ferias:1') RETURNING id",
      );
      expect(Number(gerado.rows[0].id)).toBeGreaterThanOrEqual(1);
      await cliente.query(
        "INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio) VALUES (900001, 'H1', 1, 'FALTA', '2020-01-02')",
      );
      expect(
        await falha(
          cliente,
          "INSERT INTO nucleo.historico_funcional (matricula, numero_vinculo, tipo, data_inicio, chave_carga) VALUES ('H1', 1, 'FALTA', '2020-01-03', 'ferias:1')",
        ),
      ).toMatch(/chave_carga/);
      await cliente.query(FINANCEIRO, ['H1', 'SALARIO', '2020-01-01', 10, 'historico_cargo:1000001:2020-01-01']);
      await cliente.query(
        "INSERT INTO nucleo.historico_financeiro (id, matricula, numero_vinculo, tipo, data_inicio, valor) VALUES (900002, 'H1', 1, 'SALARIO', '2021-01-01', 1)",
      );
      expect(
        await falha(cliente, FINANCEIRO, ['H1', 'SALARIO', '2022-01-01', 1, 'historico_cargo:1000001:2020-01-01']),
      ).toMatch(/chave_carga/);
    });
  });

  it('(e) evento_* aceitos em linha de historico_vinculo de qualquer tipo e recusados fora dela', async () => {
    const cliente = banco.cliente();
    await emTransacaoDesfeita(cliente, async () => {
      await inserirVinculoSintetico(cliente, 'E1');
      const valores = ['CARGO FICTICIO', '77', 160, 1234.5];
      await cliente.query(HISTORICO, ['E1', 'PROMOCAO', 'historico_vinculo:1000001:2020-01-01:PROMOÇÃO', ...valores]);
      await cliente.query(HISTORICO, ['E1', 'EVENTO', 'ferias:9', ...valores]);
      expect(await falha(cliente, HISTORICO, ['E1', 'PROMOCAO', 'ferias:10', ...valores])).toMatch(/evento_check/);
      expect(await falha(cliente, HISTORICO, ['E1', 'FALTA', null, ...valores])).toMatch(/evento_check/);
    });
  });

  it('(f) valor vazio só no período COMISSAO derivado de historico_vinculo (D3)', async () => {
    const cliente = banco.cliente();
    await emTransacaoDesfeita(cliente, async () => {
      await inserirVinculoSintetico(cliente, 'F1');
      await cliente.query(FINANCEIRO, [
        'F1',
        'COMISSAO',
        '2020-01-01',
        null,
        'historico_vinculo:comissao:1000001:2020-01-01',
      ]);
      expect(
        await falha(cliente, FINANCEIRO, ['F1', 'SALARIO', '2020-02-01', null, 'historico_vinculo:comissao:1000001:x']),
      ).toMatch(/valor_check/);
      expect(
        await falha(cliente, FINANCEIRO, ['F1', 'COMISSAO', '2020-03-01', null, 'historico_cargo:cc:1000001:x']),
      ).toMatch(/valor_check/);
    });
  });

  it('(g) as 13 tabelas novas têm as chaves do data-model, seção 3, e FK das cargas', async () => {
    const problemas: string[] = [];
    for (const [tabela, esperadas] of Object.entries(CHAVES_TABELAS_NOVAS)) {
      const reais = await definicoesDaTabela(banco.cliente(), tabela, 'puf');
      const daCarga = ['carga_id', 'carga_inclusao_id'].map(
        (coluna) => `FOREIGN KEY (${coluna}) REFERENCES importacao.carga(id)`,
      );
      const todas = tabela === 'nucleo.evento_marcacao' ? esperadas : [...esperadas, ...daCarga];
      problemas.push(...todas.filter((definicao) => !reais.includes(definicao)).map((d) => `${tabela}: ${d}`));
    }
    expect(problemas).toEqual([]);
    expect(Object.keys(CHAVES_TABELAS_NOVAS)).toHaveLength(13);
    for (const tabela of ['nucleo.ato_funcional', 'nucleo.documento_referencia']) {
      const fks = await definicoesDaTabela(banco.cliente(), tabela, 'f');
      expect(fks.filter((definicao) => /\((id_documento|conferido_por)\)/.test(definicao))).toEqual([]);
    }
  });

  it('(g) evento_marcacao tem uma única marcação vigente por evento', async () => {
    const cliente = banco.cliente();
    await emTransacaoDesfeita(cliente, async () => {
      const usuario = await cliente.query<{ id: string }>(
        `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel) VALUES (gen_random_uuid(), 'ADM-FICT', 'Admin Fictício', 'x', 'admin') RETURNING id`,
      );
      await cliente.query(
        "INSERT INTO nucleo.evento (cod_evento, nome_evento, tipo_evento) VALUES (1, 'EVENTO FICTICIO', 'PROVENTO')",
      );
      const marcar = `INSERT INTO nucleo.evento_marcacao (cod_evento, base_ipam, base_inss, usar_em_dof, usar_em_dtc,
        referencia_aprovacao, registrado_por, substituida_em) VALUES (1, true, false, true, false, 'APROVACAO FICTICIA', $1, $2)`;
      await cliente.query(marcar, [usuario.rows[0].id, '2026-01-01T00:00:00Z']);
      await cliente.query(marcar, [usuario.rows[0].id, null]);
      expect(await falha(cliente, marcar, [usuario.rows[0].id, null])).toMatch(/vigente/);
    });
  });

  it('(h) documento_referencia guarda só a referência: sem imagem nem texto do OCR', async () => {
    const colunas = await colunasDaTabela(banco.cliente(), 'nucleo.documento_referencia');
    expect([...colunas.keys()].filter((nome) => /texto|ocr_texto|imagem|conteudo|arquivo_binario/.test(nome))).toEqual(
      [],
    );
    expect([...colunas.values()].some((coluna) => coluna.tipo === 'bytea')).toBe(false);
  });

  it('(i) cada valor calculado recebido tem o comentário com a regra que o confere', async () => {
    for (const [tabela, coluna, regra] of VALORES_RECEBIDOS) {
      const comentario = await banco
        .cliente()
        .query<{ texto: string | null }>(
          `SELECT col_description($1::regclass, attnum) AS texto FROM pg_attribute WHERE attrelid = $1::regclass AND attname = $2`,
          [tabela, coluna],
        );
      expect(comentario.rows[0]?.texto, `${tabela}.${coluna}`).toBe(
        `Valor calculado recebido da origem; conferido pela regra ${regra}`,
      );
    }
  });

  it('(j) campos sensíveis novos só existem cifrados (*_cifrado bytea)', async () => {
    const pessoa = await colunasDaTabela(banco.cliente(), 'nucleo.pessoa');
    for (const nome of ['end_complemento', 'email', 'telefone']) {
      expect(pessoa.has(nome), nome).toBe(false);
      expect(pessoa.get(`${nome}_cifrado`)?.tipo, nome).toBe('bytea');
    }
  });
});
