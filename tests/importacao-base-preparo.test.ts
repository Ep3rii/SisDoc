// Escritor do preparo da importação da base (spec 003, T038; research.md R5, R6): lotes de 5.000 linhas com
// `unnest` de vetores tipados, campos sensíveis cifrados e CPF também em HMAC, contrapressão, TRUNCATE e ANALYZE.
// Banco descartável e dados fictícios gerados aqui.
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { PLANILHAS_BASE, type PlanilhaBase } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cpfSintetico } from './apoio/dados-sinteticos';
import { iniciarServicoDescartavel, type ServicoDescartavel } from './apoio/servico-descartavel';

const carregar = createRequire(import.meta.url);
const { gravarLotePreparo, TAMANHO_LOTE_PREPARO } = carregar(
  '../apps/api/dist/importacao/base/preparo/escritor-preparo.js',
) as typeof import('../apps/api/dist/importacao/base/preparo/escritor-preparo.js');
const { esvaziarPreparo } = carregar(
  '../apps/api/dist/importacao/base/preparo/limpeza-preparo.js',
) as typeof import('../apps/api/dist/importacao/base/preparo/limpeza-preparo.js');
const { atualizarEstatisticasPreparo } = carregar(
  '../apps/api/dist/importacao/base/preparo/estatisticas-preparo.js',
) as typeof import('../apps/api/dist/importacao/base/preparo/estatisticas-preparo.js');
const { carregarArquivoNoPreparo } = carregar(
  '../apps/api/dist/importacao/base/preparo/carga-arquivo-preparo.js',
) as typeof import('../apps/api/dist/importacao/base/preparo/carga-arquivo-preparo.js');

const pessoa = PLANILHAS_BASE.find((item) => item.nome === 'pessoa') as PlanilhaBase;
const financeiro = PLANILHAS_BASE.find((item) => item.nome === 'lancamento_financeiro') as PlanilhaBase;

/** Valor canônico fictício de cada campo da pessoa. */
function valoresPessoa(indice: number): Record<string, string> {
  const valores: Record<string, string> = {};
  for (const campo of pessoa.campos) {
    if (campo.tipo === 'inteiro') valores[campo.nome] = String(indice);
    else if (campo.tipo === 'data') valores[campo.nome] = '1980-02-29';
    else if (campo.tipo === 'decimal') valores[campo.nome] = '10.50';
    else if (campo.tipo === 'sim_nao') valores[campo.nome] = 'SIM';
    else valores[campo.nome] = 'X';
  }
  valores.cpf = cpfSintetico(indice);
  valores.nome = `Pessoa Ficticia ${indice}`;
  valores.nome_mae = `Mae Ficticia ${indice}`;
  valores.nome_social = '';
  return valores;
}

function registro(linha: number, valores: Record<string, string> | null) {
  return { linha, bruto: `linha-ficticia-${linha}`, valores };
}

describe('Preparo da importação da base', () => {
  let servico: ServicoDescartavel;
  let cliente: PoolClient;
  const cargaId = randomUUID();

  beforeAll(async () => {
    servico = await iniciarServicoDescartavel('impprep');
    cliente = await servico.pool.connect();
  }, 300_000);

  afterAll(async () => {
    cliente?.release();
    await servico?.encerrar();
  }, 120_000);

  it('grava lotes de 5.000 com unnest, cifra os sensíveis e guarda o resumo da linha bruta', async () => {
    expect(TAMANHO_LOTE_PREPARO).toBe(5000);
    await esvaziarPreparo(cliente);
    const comandos: string[] = [];
    const espiao = {
      query: (texto: string, parametros?: unknown[]) => {
        comandos.push(texto);
        return cliente.query(texto, parametros);
      },
    };
    const contexto = { cliente: espiao, protetor: servico.protetor, cargaId };
    const total = 12_345;
    for (let inicio = 0; inicio < total; inicio += TAMANHO_LOTE_PREPARO) {
      const lote = [];
      for (let i = inicio; i < Math.min(total, inicio + TAMANHO_LOTE_PREPARO); i += 1)
        lote.push(registro(i + 2, valoresPessoa(i + 1)));
      await gravarLotePreparo(contexto, pessoa, null, lote);
    }
    expect(comandos).toHaveLength(3);
    for (const comando of comandos) expect(comando).toMatch(/INSERT INTO preparo\.pessoa .* FROM unnest\(/s);

    const linhas = await cliente.query(
      `SELECT linha, arquivo, estado, resumo_bruto, cod_pessoa, nome, nome_social, data_nascimento,
              cpf_cifrado, cpf_hash, nome_mae_cifrado
         FROM preparo.pessoa ORDER BY linha`,
    );
    expect(linhas.rowCount).toBe(total);
    const primeira = linhas.rows[0];
    expect(primeira).toMatchObject({ linha: 2, arquivo: null, estado: 'formato_ok', cod_pessoa: '1' });
    expect(primeira.nome).toBe('Pessoa Ficticia 1');
    expect(primeira.nome_social).toBeNull();
    expect(primeira.data_nascimento).toBeInstanceOf(Date);
    expect(primeira.resumo_bruto).toEqual(createHash('sha256').update('linha-ficticia-2', 'utf8').digest());
    expect(primeira.cpf_hash).toEqual(servico.protetor.hashCpf(cpfSintetico(1)));
    const contexto1 = { schema: 'importacao', tabela: 'preparo_pessoa', registroId: cargaId } as const;
    expect(
      servico.protetor.decifrar(primeira.cpf_cifrado, { ...contexto1, campo: 'cpf_cifrado' }).toString('utf8'),
    ).toBe(cpfSintetico(1));
    expect(
      servico.protetor.decifrar(primeira.nome_mae_cifrado, { ...contexto1, campo: 'nome_mae_cifrado' }).toString(),
    ).toBe('Mae Ficticia 1');
    expect(JSON.stringify(primeira)).not.toContain(cpfSintetico(1));
  });

  it('rejeita a linha com campos diferentes do cabeçalho e o valor fora do formato canônico', async () => {
    await esvaziarPreparo(cliente);
    const contexto = { cliente, protetor: servico.protetor, cargaId };
    const foraDoFormato = { ...valoresPessoa(3), cod_pessoa: '12a', cpf: '123' };
    await gravarLotePreparo(contexto, pessoa, null, [
      registro(2, valoresPessoa(1)),
      registro(3, null),
      registro(4, foraDoFormato),
    ]);
    const linhas = await cliente.query('SELECT linha, estado, cod_pessoa, cpf_hash FROM preparo.pessoa ORDER BY linha');
    expect(linhas.rows.map((linha) => [linha.linha, linha.estado])).toEqual([
      [2, 'formato_ok'],
      [3, 'rejeitada'],
      [4, 'rejeitada'],
    ]);
    expect(linhas.rows[1]).toMatchObject({ cod_pessoa: null, cpf_hash: null });
  });

  it('guarda o ano do arquivo do financeiro e esvazia todas as tabelas', async () => {
    const contexto = { cliente, protetor: servico.protetor, cargaId };
    await gravarLotePreparo(contexto, financeiro, 2024, [
      registro(2, {
        matricula: '1000-1',
        ano: '2024',
        mes: '1',
        tipo_folha: 'NORMAL',
        cod_evento: '1',
        quantidade: '',
        valor: '1234.56',
      }),
    ]);
    const lido = await cliente.query('SELECT arquivo, ano, valor FROM preparo.lancamento_financeiro');
    expect(lido.rows).toEqual([{ arquivo: 2024, ano: '2024', valor: '1234.56' }]);
    await esvaziarPreparo(cliente);
    for (const item of PLANILHAS_BASE) {
      const contagem = await cliente.query(`SELECT count(*)::int AS total FROM preparo.${item.nome}`);
      expect(contagem.rows[0].total, item.nome).toBe(0);
    }
  });

  it('atualiza as estatísticas do preparo pela função do banco', async () => {
    await gravarLotePreparo({ cliente, protetor: servico.protetor, cargaId }, pessoa, null, [
      registro(2, valoresPessoa(1)),
    ]);
    await atualizarEstatisticasPreparo(cliente);
    const analise = await servico.banco.query(
      `SELECT last_analyze FROM pg_stat_all_tables WHERE schemaname = 'preparo' AND relname = 'pessoa'`,
    );
    expect(analise.rows[0].last_analyze).not.toBeNull();
  });

  it('só lê o lote seguinte depois do INSERT anterior (contrapressão)', async () => {
    await esvaziarPreparo(cliente);
    const eventos: string[] = [];
    const cabecalho = pessoa.campos.map((campo) => campo.nome).join(';');
    const linhaDe = (i: number) => pessoa.campos.map((campo) => valoresPessoa(i)[campo.nome] ?? '').join(';');
    async function* fonte() {
      eventos.push('leitura');
      yield Buffer.from(`${cabecalho}\n`, 'utf8');
      for (let pedaco = 0; pedaco < 3; pedaco += 1) {
        const linhas = [];
        for (let i = 0; i < TAMANHO_LOTE_PREPARO; i += 1) linhas.push(linhaDe(pedaco * TAMANHO_LOTE_PREPARO + i + 1));
        eventos.push('leitura');
        yield Buffer.from(`${linhas.join('\n')}\n`, 'utf8');
      }
    }
    const lento = {
      query: async (texto: string, parametros?: unknown[]) => {
        eventos.push('insert-inicio');
        await new Promise((resolver) => setTimeout(resolver, 50));
        const resultado = await cliente.query(texto, parametros);
        eventos.push('insert-fim');
        return resultado;
      },
    };
    const resumo = await carregarArquivoNoPreparo(
      { cliente: lento, protetor: servico.protetor, cargaId },
      { planilha: pessoa, ano: null, nome: 'pessoa.csv', fonte: fonte(), limiteLinhas: 1_000_000 },
      async () => undefined,
    );
    expect(resumo.linhas).toBe(3 * TAMANHO_LOTE_PREPARO);
    // Entre o início e o fim de cada INSERT, nenhuma leitura da fonte.
    let emCurso = false;
    for (const evento of eventos) {
      if (evento === 'insert-inicio') emCurso = true;
      if (evento === 'insert-fim') emCurso = false;
      if (evento === 'leitura') expect(emCurso).toBe(false);
    }
    expect(eventos.filter((evento) => evento === 'insert-inicio')).toHaveLength(3);
  });
});
