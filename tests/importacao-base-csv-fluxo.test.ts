// Analisador de CSV em fluxo da base de 18 tabelas (spec 003, T034; R4, FR-003, FR-007, FR-038): leitura
// certa com cortes em qualquer byte, regras P4, G1, G2, G3 e limite de linhas (dispara e não dispara),
// propriedade contra o analisador atual (apps/api/src/arquivos/csv.ts) e contrapressão. Tudo fictício.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { campoCsv } from './apoio/base18-sintetica';

const carregar = createRequire(import.meta.url);
const { lerCsv } = carregar(
  '../apps/api/dist/importacao/base/leitura/csv-fluxo.js',
) as typeof import('../apps/api/dist/importacao/base/leitura/csv-fluxo.js');
const { RecusaPacote } = carregar(
  '../apps/api/dist/importacao/base/leitura/recusa-pacote.js',
) as typeof import('../apps/api/dist/importacao/base/leitura/recusa-pacote.js');
const oraculo = carregar('../apps/api/dist/arquivos/csv.js') as typeof import('../apps/api/dist/arquivos/csv.js');

type Opcoes = Parameters<typeof lerCsv>[1];
type Registro = { linha: number; bruto: string; valores: Readonly<Record<string, string>> | null };

const OPCOES: Opcoes = { colunas: ['a', 'b'], limiteLinhas: 1000, tamanhoLote: 2, arquivo: 'pessoa.csv' };

/** Fonte que entrega os bytes cortados nas posições informadas. */
async function* emPedacos(conteudo: Buffer | string, cortes: readonly number[] = []): AsyncGenerator<Buffer> {
  const bytes = typeof conteudo === 'string' ? Buffer.from(conteudo, 'utf8') : conteudo;
  let inicio = 0;
  for (const corte of [...new Set(cortes)].sort((a, b) => a - b)) {
    if (corte <= inicio || corte >= bytes.length) continue;
    yield bytes.subarray(inicio, corte);
    inicio = corte;
  }
  if (inicio < bytes.length) yield bytes.subarray(inicio);
}

async function lerTudo(conteudo: Buffer | string, opcoes: Partial<Opcoes> = {}, cortes: readonly number[] = []) {
  const leitura = lerCsv(emPedacos(conteudo, cortes), { ...OPCOES, ...opcoes });
  const registros: Registro[] = [];
  for await (const lote of leitura.lotes) registros.push(...lote);
  return { registros, resumo: leitura.resumo() };
}

async function recusaDe(promessa: Promise<unknown>) {
  try {
    await promessa;
  } catch (erro) {
    if (erro instanceof RecusaPacote) return erro;
    throw erro;
  }
  throw new Error('Era esperada a recusa do pacote.');
}

const valoresDe = (registros: readonly Registro[]) => registros.map((registro) => registro.valores);

describe('leitura certa', () => {
  it('junta o caractere UTF-8 partido entre dois pedaços', async () => {
    const texto = 'a;b\nÁé;x😀\n';
    const bytes = Buffer.from(texto, 'utf8');
    for (let corte = 1; corte < bytes.length; corte += 1) {
      const { registros } = await lerTudo(bytes, {}, [corte]);
      expect(valoresDe(registros)).toEqual([{ a: 'Áé', b: 'x😀' }]);
    }
  });

  it('remove o BOM só no início', async () => {
    const { registros } = await lerTudo('﻿a;b\n﻿1;2\n', {}, [1, 2, 3]);
    expect(valoresDe(registros)).toEqual([{ a: '﻿1', b: '2' }]);
  });

  it('aceita LF e CRLF, inclusive com o CRLF partido, e numera a linha física', async () => {
    const texto = 'a;b\r\n1;2\n3;4\r\n5;6';
    for (let corte = 1; corte < texto.length; corte += 1) {
      const { registros } = await lerTudo(texto, {}, [corte]);
      expect(registros.map((registro) => [registro.linha, registro.bruto])).toEqual([
        [2, '1;2'],
        [3, '3;4'],
        [4, '5;6'],
      ]);
    }
  });

  it('lê aspas RFC 4180 e conta o registro pela linha em que começa', async () => {
    const texto = 'a;b\n"x;y";"di""z"\n"linha\r\nquebrada";"um\ndois"\n"";fim\n';
    const { registros } = await lerTudo(texto, {}, [6, 9, 12, 25]);
    expect(valoresDe(registros)).toEqual([
      { a: 'x;y', b: 'di"z' },
      { a: 'linha\r\nquebrada', b: 'um\ndois' },
      { a: '', b: 'fim' },
    ]);
    expect(registros.map((registro) => registro.linha)).toEqual([2, 3, 6]);
    expect(registros[1].bruto).toBe('"linha\r\nquebrada";"um\ndois"');
  });

  it('lê os campos pelo nome com o cabeçalho em outra ordem', async () => {
    const { registros } = await lerTudo('b;a\n2;1\n');
    expect(valoresDe(registros)).toEqual([{ a: '1', b: '2' }]);
  });

  it('não conta a linha em branco no fim e calcula bytes e SHA-256 no fluxo', async () => {
    const texto = 'a;b\r\n1;2\r\n\r\n';
    const { registros, resumo } = await lerTudo(texto, {}, [3, 7]);
    expect(registros).toHaveLength(1);
    expect(resumo).toEqual({
      linhas: 1,
      bytes: Buffer.byteLength(texto),
      sha256: createHash('sha256').update(texto).digest('hex'),
      avisos: [],
      rejeitadasG3: 0,
    });
  });
});

describe('P4: codificação e cabeçalho', () => {
  it('P4 dispara fora de UTF-8, inclusive com sequência incompleta no fim', async () => {
    for (const bytes of [
      Buffer.from([0x61, 0x3b, 0x62, 0x0a, 0x31, 0xff, 0x3b, 0x32]),
      Buffer.from([0x61, 0x3b, 0x62, 0xc3]),
    ]) {
      const recusa = await recusaDe(lerTudo(bytes));
      expect(recusa).toMatchObject({ regra: 'P4', arquivo: 'pessoa.csv' });
      expect(recusa.message).toMatch(/fora de UTF-8/);
    }
  });

  it('P4 dispara com arquivo vazio, só com BOM ou sem cabeçalho', async () => {
    for (const texto of ['', '﻿', '\n1;2\n']) {
      expect(await recusaDe(lerTudo(texto))).toMatchObject({ regra: 'P4', arquivo: 'pessoa.csv' });
    }
  });

  it('P4 não dispara com cabeçalho e nenhuma linha de dados', async () => {
    const { registros, resumo } = await lerTudo('a;b\n');
    expect(registros).toEqual([]);
    expect(resumo.linhas).toBe(0);
  });
});

describe('G1, G2 e G3', () => {
  it('G1 dispara com a coluna do dicionário ausente, com o nome dela', async () => {
    const recusa = await recusaDe(lerTudo('a\n1\n'));
    expect(recusa).toMatchObject({ regra: 'G1', arquivo: 'pessoa.csv' });
    expect(recusa.message).toMatch(/\bb\b/);
  });

  it('G1 não dispara com todas as colunas do dicionário, mesmo em outra ordem', async () => {
    const { registros } = await lerTudo('b;a\n2;1\n');
    expect(valoresDe(registros)).toEqual([{ a: '1', b: '2' }]);
  });

  it('G2 dispara: avisa a coluna a mais e a ignora', async () => {
    const comExtra = await lerTudo('a;extra;b\n1;x;2\n');
    expect(valoresDe(comExtra.registros)).toEqual([{ a: '1', b: '2' }]);
    expect(comExtra.resumo.avisos).toEqual([{ regra: 'G2', coluna: 'extra' }]);
  });

  it('G2 não dispara sem coluna a mais', async () => {
    expect((await lerTudo('a;b\n1;2\n')).resumo.avisos).toEqual([]);
  });

  it('G3 dispara: rejeita a linha com campos a mais ou a menos e continua na seguinte', async () => {
    const { registros, resumo } = await lerTudo('a;b\n1;2;3\n4\n5;6\n');
    expect(registros.map((registro) => [registro.linha, registro.bruto, registro.valores])).toEqual([
      [2, '1;2;3', null],
      [3, '4', null],
      [4, '5;6', { a: '5', b: '6' }],
    ]);
    expect(resumo).toMatchObject({ linhas: 3, rejeitadasG3: 2 });
  });

  it('G3 não dispara com o número de campos do cabeçalho', async () => {
    expect((await lerTudo('a;b\n5;6\n')).resumo.rejeitadasG3).toBe(0);
  });
});

describe('limite de linhas', () => {
  it('o arquivo exatamente no limite passa', async () => {
    expect((await lerTudo('a;b\n1;2\n3;4\n5;6\n', { limiteLinhas: 3 })).resumo.linhas).toBe(3);
  });

  it('recusa assim que o limite é excedido, sem ler o resto da fonte', async () => {
    let pedidos = 0;
    async function* fonte() {
      yield Buffer.from('a;b\n');
      for (let linha = 1; linha <= 100; linha += 1) {
        pedidos += 1;
        yield Buffer.from(`${linha};x\n`);
      }
    }
    const leitura = lerCsv(fonte(), { ...OPCOES, limiteLinhas: 3, tamanhoLote: 1 });
    const recusa = await recusaDe(
      (async () => {
        for await (const lote of leitura.lotes) expect(lote).toHaveLength(1);
      })(),
    );
    expect(recusa).toMatchObject({ regra: 'LIMITE', arquivo: 'pessoa.csv' });
    expect(pedidos).toBe(4);
  });
});

describe('propriedade: mesmos registros do analisador atual', () => {
  const UNIDADES = ['a', 'Z', '7', ' ', 'á', 'Ç', '€', '😀', '"', ';', '\n', '\r', '\r\n'];
  const valor = fc.array(fc.constantFrom(...UNIDADES), { maxLength: 6 }).map((partes) => partes.join(''));

  const caso = fc.integer({ min: 2, max: 4 }).chain((colunas) =>
    fc.record({
      colunas: fc.constant(Array.from({ length: colunas }, (_, posicao) => `c${posicao}`)),
      linhas: fc.array(fc.array(valor, { minLength: colunas, maxLength: colunas }), { maxLength: 8 }),
      fins: fc.array(fc.constantFrom('\n', '\r\n'), { minLength: 9, maxLength: 9 }),
      bom: fc.boolean(),
      cortes: fc.array(fc.nat({ max: 400 }), { maxLength: 12 }),
    }),
  );

  const emBranco = (valores: readonly string[]) => valores.every((item) => item.trim() === '');

  it('para textos gerados e cortes aleatórios dos pedaços', async () => {
    await fc.assert(
      fc.asyncProperty(caso, async ({ colunas, linhas, fins, bom, cortes }) => {
        const corpo = [colunas, ...linhas].map((linha, posicao) => `${linha.map(campoCsv).join(';')}${fins[posicao]}`);
        const bytes = Buffer.from(`${bom ? '﻿' : ''}${corpo.join('')}`, 'utf8');
        const esperado = oraculo
          .lerCsv(bytes)
          .linhas.slice(1)
          .filter((linha) => linha.length === colunas.length && !emBranco(linha));
        const { registros } = await lerTudo(bytes, { colunas, limiteLinhas: 100 }, cortes);
        const obtido = registros
          .flatMap((registro) => (registro.valores ? [colunas.map((coluna) => registro.valores?.[coluna] ?? '')] : []))
          .filter((linha) => !emBranco(linha));
        expect(obtido).toEqual(esperado);
      }),
      { numRuns: 300, seed: 20261214 },
    );
  });
});

describe('contrapressão', () => {
  it('só pede o pedaço seguinte quando o consumidor pede o próximo lote', async () => {
    let leituras = 0;
    async function* fonte() {
      const pedacos = ['a;b\n', '1;2\n', '3;4\n', '5;6\n', '7;8\n', '9;0\n'];
      for (const pedaco of pedacos) {
        leituras += 1;
        yield Buffer.from(pedaco);
      }
    }
    const { lotes } = lerCsv(fonte(), { ...OPCOES, tamanhoLote: 2 });
    expect(leituras).toBe(0);
    expect((await lotes.next()).value).toHaveLength(2);
    expect(leituras).toBe(3);
    for (let volta = 0; volta < 5; volta += 1) await new Promise((resolver) => setImmediate(resolver));
    expect(leituras).toBe(3);
    expect((await lotes.next()).value).toHaveLength(2);
    expect(leituras).toBe(5);
  });
});
