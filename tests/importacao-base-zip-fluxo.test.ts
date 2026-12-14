// Leitor de ZIP em fluxo da base de 18 tabelas (spec 003, T033; R3, FR-002, FR-004, FR-007): cada recusa
// dispara com a regra e o arquivo, e o caso válido correspondente não dispara. Tudo gerado pelo teste.
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { arquivosBase18, bytesDoArquivo, planilhaLancamentos, csvEmFluxo } from './apoio/base18-sintetica';
import type { ArquivoSintetico } from './apoio/base18-sintetica';
import {
  escreverZipSintetico,
  pastaTemporariaZip,
  type OpcoesZipSintetico,
  type PastaTemporaria,
} from './apoio/base18-zip-sintetico';

// O build da API é CommonJS; um único loader mantém a identidade da classe RecusaPacote.
const carregar = createRequire(import.meta.url);
const { abrirZip, LIMITES_ZIP_PADRAO } = carregar(
  '../apps/api/dist/importacao/base/leitura/zip-fluxo.js',
) as typeof import('../apps/api/dist/importacao/base/leitura/zip-fluxo.js');
const { RecusaPacote, motivoRecusa } = carregar(
  '../apps/api/dist/importacao/base/leitura/recusa-pacote.js',
) as typeof import('../apps/api/dist/importacao/base/leitura/recusa-pacote.js');

type ZipAberto = Awaited<ReturnType<typeof abrirZip>>;
type Recusa = InstanceType<typeof RecusaPacote>;

const BASE = arquivosBase18({ servidores: 5, anos: [2023, 2024] });
const NOMES = BASE.map((arquivo) => arquivo.nome).sort();
let temporaria: PastaTemporaria;
let sequencia = 0;

beforeAll(async () => {
  temporaria = await pastaTemporariaZip();
});
afterAll(async () => {
  await temporaria.remover();
});

async function zipDe(arquivos: readonly ArquivoSintetico[], opcoes: OpcoesZipSintetico = {}): Promise<string> {
  sequencia += 1;
  return escreverZipSintetico(temporaria.caminho(`pacote-${sequencia}.zip`), arquivos, opcoes);
}

async function lerEntrada(zip: ZipAberto, nome: string): Promise<Buffer> {
  const entrada = zip.entradas.find((item) => item.nome === nome);
  if (!entrada) throw new Error(`Entrada ${nome} ausente.`);
  const pedacos: Buffer[] = [];
  for await (const pedaco of zip.ler(entrada)) pedacos.push(pedaco as Buffer);
  return Buffer.concat(pedacos);
}

async function recusaDe(promessa: Promise<unknown>): Promise<Recusa> {
  try {
    await promessa;
  } catch (erro) {
    if (erro instanceof RecusaPacote) return erro;
    throw erro;
  }
  throw new Error('Era esperada a recusa do pacote.');
}

async function comZip<T>(caminho: string, acao: (zip: ZipAberto) => Promise<T>, limites = LIMITES_ZIP_PADRAO) {
  const zip = await abrirZip(caminho, limites);
  try {
    return await acao(zip);
  } finally {
    await zip.fechar();
  }
}

async function conferirConteudo(caminho: string): Promise<void> {
  await comZip(caminho, async (zip) => {
    expect(zip.entradas.map((entrada) => entrada.nome).sort()).toEqual(NOMES);
    for (const arquivo of BASE) expect(await lerEntrada(zip, arquivo.nome)).toEqual(await bytesDoArquivo(arquivo));
  });
}

const comprimivel: ArquivoSintetico = { nome: 'evento.csv', conteudo: () => [Buffer.alloc(1024 * 1024, 0x61)] };

describe('motivo da recusa', () => {
  it('junta regra, arquivo e mensagem, omite o arquivo nulo e corta em 500 caracteres', () => {
    expect(motivoRecusa(new RecusaPacote('ZIP', 'pessoa.csv', 'protegido por senha'))).toBe(
      'ZIP · pessoa.csv · protegido por senha',
    );
    expect(motivoRecusa(new RecusaPacote('LIMITE', null, 'soma acima do limite'))).toBe(
      'LIMITE · soma acima do limite',
    );
    expect(motivoRecusa(new RecusaPacote('P4', 'a.csv', 'x'.repeat(900)))).toHaveLength(500);
  });
});

describe('ZIP válido (não dispara)', () => {
  it('lê entradas armazenadas (método 0) e deflate (método 8) com o conteúdo exato', async () => {
    await conferirConteudo(await zipDe(BASE, { metodo: 0 }));
    await conferirConteudo(await zipDe(BASE, { metodo: 8 }));
  });

  it('acha os arquivos dentro de pasta e ignora a pasta, .DS_Store e __MACOSX/', async () => {
    const caminho = await zipDe(BASE, { pasta: 'base ficticia/', lixoMac: true });
    await conferirConteudo(caminho);
    await comZip(caminho, async (zip) => {
      expect(zip.entradas.every((entrada) => entrada.caminho === `base ficticia/${entrada.nome}`)).toBe(true);
    });
  });

  it('lê ZIP64, com tamanhos e deslocamentos no campo extra 0x0001', async () => {
    const caminho = await zipDe(BASE, { zip64: true });
    await conferirConteudo(caminho);
    await comZip(caminho, async (zip) => {
      const pessoa = zip.entradas.find((entrada) => entrada.nome === 'pessoa.csv');
      expect(pessoa?.descompactado).toBe((await bytesDoArquivo(BASE[0])).length);
      expect(pessoa?.metodo).toBe(8);
    });
  });
});

describe('recusas no diretório central', () => {
  it('dispara com o bit de criptografia (senha)', async () => {
    const recusa = await recusaDe(abrirZip(await zipDe(BASE, { corromper: { senha: 'vinculo.csv' } })));
    expect(recusa).toMatchObject({ regra: 'ZIP', arquivo: 'vinculo.csv' });
    expect(recusa.message).toMatch(/protegido por senha/);
  });

  it('dispara com método diferente de 0 e 8', async () => {
    const recusa = await recusaDe(abrirZip(await zipDe(BASE, { corromper: { metodo12: 'ferias.csv' } })));
    expect(recusa).toMatchObject({ regra: 'ZIP', arquivo: 'ferias.csv' });
  });

  it('dispara com disco múltiplo, inclusive em ZIP64', async () => {
    for (const zip64 of [false, true]) {
      const recusa = await recusaDe(abrirZip(await zipDe(BASE, { zip64, corromper: { discoMultiplo: true } })));
      expect(recusa.regra).toBe('ZIP');
      expect(recusa.message).toMatch(/disco/);
    }
  });

  it('dispara com taxa declarada acima de 100:1 e não dispara com o limite acima da taxa', async () => {
    const caminho = await zipDe([comprimivel]);
    const recusa = await recusaDe(abrirZip(caminho));
    expect(recusa).toMatchObject({ regra: 'ZIP', arquivo: 'evento.csv' });
    expect(recusa.message).toMatch(/taxa de compressão anômala/);
    await comZip(caminho, async (zip) => expect(zip.entradas).toHaveLength(1), {
      ...LIMITES_ZIP_PADRAO,
      taxaMaxima: 5000,
    });
  });

  it('dispara quando a soma declarada passa do limite e não dispara exatamente no limite', async () => {
    const caminho = await zipDe(BASE);
    const soma = await comZip(caminho, async (zip) =>
      zip.entradas.reduce((total, item) => total + item.descompactado, 0),
    );
    const recusa = await recusaDe(abrirZip(caminho, { ...LIMITES_ZIP_PADRAO, somaDeclaradaMaxima: soma - 1 }));
    expect(recusa).toMatchObject({ regra: 'LIMITE', arquivo: null });
    await comZip(caminho, async (zip) => expect(zip.entradas).toHaveLength(NOMES.length), {
      ...LIMITES_ZIP_PADRAO,
      somaDeclaradaMaxima: soma,
    });
  });

  it('dispara com o ZIP truncado', async () => {
    const recusa = await recusaDe(abrirZip(await zipDe(BASE, { corromper: { truncar: true } })));
    expect(recusa.regra).toBe('ZIP');
    expect(recusa.message).toMatch(/corrompid/);
  });
});

describe('recusas na leitura da entrada', () => {
  it('dispara quando os bytes reais passam do declarado (bomba), nos dois métodos', async () => {
    for (const metodo of [0, 8] as const) {
      const caminho = await zipDe(BASE, { metodo, corromper: { declaradoMenor: 'vinculo.csv' } });
      await comZip(caminho, async (zip) => {
        expect(await lerEntrada(zip, 'pessoa.csv')).toEqual(await bytesDoArquivo(BASE[0]));
        const recusa = await recusaDe(lerEntrada(zip, 'vinculo.csv'));
        expect(recusa).toMatchObject({ regra: 'ZIP', arquivo: 'vinculo.csv' });
        expect(recusa.message).toMatch(/tamanho real acima do declarado/);
      });
    }
  });

  it('dispara com CRC-32 errado e lê as demais entradas', async () => {
    const caminho = await zipDe(BASE, { corromper: { crcErrado: 'evento.csv' } });
    await comZip(caminho, async (zip) => {
      const recusa = await recusaDe(lerEntrada(zip, 'evento.csv'));
      expect(recusa).toMatchObject({ regra: 'ZIP', arquivo: 'evento.csv' });
      expect(recusa.message).toMatch(/CRC-32 errado/);
      expect((await lerEntrada(zip, 'pessoa.csv')).length).toBeGreaterThan(0);
    });
  });
});

describe('memória', () => {
  const MIB = 1024 * 1024;
  const TAMANHO = 256 * MIB;
  const TETO = 64 * MIB;

  function bloco(): Buffer {
    const planilha = planilhaLancamentos(2024, { servidores: 50, lancamentosPorAno: 40000 });
    return Buffer.concat([...csvEmFluxo(planilha.colunas, planilha.linhas())]).subarray(0, MIB);
  }

  const emUso = (): number => {
    const uso = process.memoryUsage();
    return uso.heapUsed + uso.arrayBuffers;
  };

  it(`lê uma entrada de ${TAMANHO / MIB} MiB com a memória abaixo de ${TETO / MIB} MiB`, async () => {
    const pedaco = bloco();
    const grande: ArquivoSintetico = {
      nome: 'lancamento_financeiro_2024.csv',
      conteudo: function* () {
        for (let vez = 0; vez < TAMANHO / MIB; vez += 1) yield pedaco;
      },
    };
    const caminho = await zipDe([grande], { metodo: 0 });
    const inicial = emUso();
    let pico = 0;
    let lidos = 0;
    await comZip(caminho, async (zip) => {
      for await (const parte of zip.ler(zip.entradas[0])) {
        lidos += (parte as Buffer).length;
        pico = Math.max(pico, emUso() - inicial);
      }
    });
    expect(lidos).toBe(TAMANHO);
    expect(pico).toBeLessThan(TETO);
  });
});
