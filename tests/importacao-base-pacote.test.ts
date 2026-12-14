// Regras do pacote da base de 18 tabelas (spec 003, T035; contracts/pacote-zip.md, seção 3): um caso que dispara
// e um que não dispara de cada regra. Em toda recusa: a regra e o arquivo no motivo, sem dado pessoal, o
// preparo vazio e nada gravado no núcleo (FR-004). Base sintética gerada pelo teste; banco descartável.
import { createRequire } from 'node:module';
import { NOMES_PLANILHAS } from '@sisdoc/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import { comDuplicadaEmPasta, comNomeForaDaLista, semArquivo } from './apoio/base18-casos';
import {
  arquivosBase18,
  escreverZipSintetico,
  manifestoSintetico,
  pastaTemporariaZip,
  type ArquivoSintetico,
  type OpcoesZipSintetico,
  type PastaTemporaria,
} from './apoio/base18-sintetica';
import { cpfSintetico } from './apoio/dados-sinteticos';

const carregar = createRequire(import.meta.url);
const regras = carregar(
  '../apps/api/dist/importacao/base/leitura/regras-pacote.js',
) as typeof import('../apps/api/dist/importacao/base/leitura/regras-pacote.js');

const DATA_CORTE = '2025-12-31';
const opcoesBase = { servidores: 20 };

describe('Regras do pacote da base de 18 tabelas', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'imppac' });
  let pasta: PastaTemporaria;
  let contador = 0;

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
  });

  afterAll(async () => {
    await pasta?.remover();
  });

  async function zip(arquivos: readonly ArquivoSintetico[], opcoes: OpcoesZipSintetico = {}): Promise<string> {
    contador += 1;
    return escreverZipSintetico(pasta.caminho(`pacote-${contador}.zip`), arquivos, { metodo: 8, ...opcoes });
  }

  async function nadaGravado(): Promise<void> {
    const banco = amb.servico().banco;
    for (const nome of NOMES_PLANILHAS) {
      const contagem = await banco.query(`SELECT count(*)::int AS total FROM preparo.${nome}`);
      expect(contagem.rows[0].total, `preparo.${nome}`).toBe(0);
    }
    for (const tabela of ['pessoa', 'vinculo', 'lancamento_financeiro']) {
      const contagem = await banco.query(`SELECT count(*)::int AS total FROM nucleo.${tabela}`);
      expect(contagem.rows[0].total, `nucleo.${tabela}`).toBe(0);
    }
  }

  /** A conferência concluída de um caso anterior deixa o preparo cheio; descartá-la isola o caso seguinte. */
  async function descartarConferidas(): Promise<void> {
    const conferidas = await amb
      .servico()
      .banco.query<{ id: string }>("SELECT id FROM importacao.carga WHERE situacao = 'conferida'");
    for (const { id } of conferidas.rows) {
      const resposta = await amb
        .servico()
        .requisitar({ metodo: 'POST', rota: `admin/importacoes/${id}/descartar`, sessao: amb.sessao() });
      expect(resposta.status, resposta.corpo).toBe(200);
    }
  }

  async function recusaNoEnvio(arquivos: readonly ArquivoSintetico[], regra: string, arquivo: string | null) {
    await descartarConferidas();
    const resposta = await amb.enviarPacote(await zip(arquivos), { dataCorte: DATA_CORTE });
    expect(resposta.status, resposta.corpo).toBe(422);
    expect(resposta.json).toMatchObject({ regra, arquivo });
    const carga = await amb
      .servico()
      .banco.query(`SELECT situacao, motivo_recusa FROM importacao.carga ORDER BY iniciada_em DESC LIMIT 1`);
    expect(carga.rows[0].situacao).toBe('recusada');
    expect(carga.rows[0].motivo_recusa).toContain(regra);
    if (arquivo) expect(carga.rows[0].motivo_recusa).toContain(arquivo);
    expect(carga.rows[0].motivo_recusa).not.toContain(cpfSintetico(1));
    await nadaGravado();
  }

  async function conferida(arquivos: readonly ArquivoSintetico[], dataCorte?: string) {
    const resposta = await amb.enviarPacote(await zip(arquivos), { dataCorte });
    expect(resposta.status, resposta.corpo).toBe(202);
    return amb.esperarSituacao(String(resposta.json?.id), ['conferida', 'recusada', 'descartada']);
  }

  it('P1 dispara: recusa o nome fora da lista, com o nome na recusa', async () => {
    await recusaNoEnvio(comNomeForaDaLista(arquivosBase18(opcoesBase)), 'P1', 'planilha_extra.csv');
  });

  it('P1 não dispara: o pacote só com os nomes da lista passa', async () => {
    expect((await conferida(arquivosBase18(opcoesBase), DATA_CORTE)).situacao).toBe('conferida');
  });

  it('P2 dispara: recusa planilha não financeira ausente e pacote sem nenhum ano do financeiro', async () => {
    await recusaNoEnvio(semArquivo(arquivosBase18(opcoesBase), 'ferias.csv'), 'P2', 'ferias.csv');
    const semFinanceiro = arquivosBase18(opcoesBase).filter((item) => !item.nome.startsWith('lancamento_'));
    await recusaNoEnvio(semFinanceiro, 'P2', 'lancamento_financeiro_<aaaa>.csv');
  });

  it('P2 não dispara com o ano do financeiro que já existe no banco; sem ele, dispara (até a P16)', async () => {
    const arquivos = [
      { caminho: 'x', nome: 'lancamento_financeiro_2024.csv', planilha: 'lancamento_financeiro', ano: 2024 },
    ];
    expect(() => regras.conferirAnosDoBanco(arquivos as never, [2023, 2024])).toThrow('falta um ano do financeiro');
    expect(() => regras.conferirAnosDoBanco(arquivos as never, [2024])).not.toThrow();
    await expect(regras.anosFinanceiroNoBanco(amb.servico().pool)).resolves.toEqual([]);
  });

  it('P3 dispara: recusa a mesma planilha ou o mesmo ano em pastas diferentes', async () => {
    await recusaNoEnvio(comDuplicadaEmPasta(arquivosBase18(opcoesBase), 'pessoa.csv'), 'P3', 'pessoa.csv');
    await recusaNoEnvio(
      comDuplicadaEmPasta(arquivosBase18(opcoesBase), 'lancamento_financeiro_2024.csv', 'outra/'),
      'P3',
      'lancamento_financeiro_2024.csv',
    );
  });

  it('P3 não dispara: todas as planilhas, uma vez cada, dentro da mesma pasta', async () => {
    const resposta = await amb.enviarPacote(await zip(arquivosBase18(opcoesBase), { pasta: 'base/' }), {
      dataCorte: DATA_CORTE,
    });
    expect(resposta.status, resposta.corpo).toBe(202);
    const carga = await amb.esperarSituacao(String(resposta.json?.id), ['conferida', 'recusada', 'descartada']);
    expect(carga.situacao, carga.motivoRecusa ?? '').toBe('conferida');
  });

  it('P5 não dispara: manifesto igual ao pacote aceita e manda na data de corte', async () => {
    const arquivos = arquivosBase18(opcoesBase);
    const manifesto = await manifestoSintetico(arquivos, '2025-06-30');
    const certo = await conferida([...arquivos, manifesto], DATA_CORTE);
    expect(certo).toMatchObject({ situacao: 'conferida', manifesto: true, dataCorte: '2025-06-30' });
  });

  it('P5 dispara: manifesto com linhas ou SHA-256 diferentes recusa na leitura', async () => {
    const manifesto = await manifestoSintetico(arquivosBase18(opcoesBase), '2025-06-30');
    const outroSha = arquivosBase18({ ...opcoesBase, semente: 7 });
    const comShaErrado = await conferida([...outroSha, manifesto]);
    expect(comShaErrado.situacao).toBe('recusada');
    expect(comShaErrado.motivoRecusa).toMatch(/^P5 · /);

    const maisLinhas = arquivosBase18({ servidores: 21 });
    const comLinhasErradas = await conferida([...maisLinhas, manifesto]);
    expect(comLinhasErradas.situacao).toBe('recusada');
    expect(comLinhasErradas.motivoRecusa).toMatch(/número de linhas diferente do manifesto|SHA-256 diferente/);
    await nadaGravado();
  });

  it('data de corte: ausente sem manifesto ou posterior ao envio recusa antes da leitura; válida passa', async () => {
    await descartarConferidas();
    const semData = await amb.enviarPacote(await zip(arquivosBase18(opcoesBase)));
    expect(semData.status, semData.corpo).toBe(422);
    expect(semData.json).toMatchObject({ regra: 'DATA_CORTE' });
    const futura = await amb.enviarPacote(await zip(arquivosBase18(opcoesBase)), { dataCorte: '2999-01-01' });
    expect(futura.status, futura.corpo).toBe(422);
    expect(futura.json).toMatchObject({ regra: 'DATA_CORTE' });
    expect(() => regras.conferirDataCorte('2025-02-30', '2026-01-01')).toThrow(/inválida/);
    expect(regras.conferirDataCorte('2024-02-29', '2026-01-01')).toBe('2024-02-29');
    expect(regras.conferirDataCorte('2026-01-01', '2026-01-01')).toBe('2026-01-01');
    await nadaGravado();
    expect((await conferida(arquivosBase18(opcoesBase), DATA_CORTE)).dataCorte).toBe(DATA_CORTE);
  });

  it('formato antigo (D11): núcleo com registro do pacote de 6 tabelas recusa; sem ele, passa', async () => {
    await expect(regras.conferirFormatoAntigo(amb.servico().pool)).resolves.toBeUndefined();
    const banco = amb.servico().banco;
    const admin = amb.usuarioId('admin');
    const carga = await banco.query<{ id: string }>(
      `INSERT INTO importacao.carga (canal, modo, usuario_id, situacao) VALUES ('arquivo', 'incremental', $1, 'gravada')
       RETURNING id`,
      [admin],
    );
    const protetor = amb.servico().protetor;
    await banco.query(
      `INSERT INTO nucleo.pessoa (cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento, carga_id)
       VALUES ($1, $2, 'Pessoa Ficticia', 'PESSOA FICTICIA', '1980-01-01', $3)`,
      [Buffer.from('cifra-ficticia'), protetor.hashCpf(cpfSintetico(99)), carga.rows[0].id],
    );
    try {
      const resposta = await amb.enviarPacote(await zip(arquivosBase18(opcoesBase)), { dataCorte: DATA_CORTE });
      expect(resposta.status, resposta.corpo).toBe(422);
      expect(resposta.json).toMatchObject({ regra: 'FORMATO', arquivo: null });
    } finally {
      await banco.query('DELETE FROM nucleo.pessoa');
    }
  });
});
