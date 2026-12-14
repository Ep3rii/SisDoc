// CLI `npm run importacao-base` (spec 003, T040; contracts/cli-importacao-base.md): conferir, situação, cancelar
// e ajuda, com a configuração de uma instalação descartável; códigos de saída 0, 1, 2 e 3. Saída sem valor de
// campo. Base sintética e banco descartáveis.
import { execFile as execFileCallback } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import { comNomeForaDaLista } from './apoio/base18-casos';
import {
  arquivosBase18,
  escreverZipSintetico,
  pastaTemporariaZip,
  type PastaTemporaria,
} from './apoio/base18-sintetica';
import { cpfSintetico } from './apoio/dados-sinteticos';

const execFile = promisify(execFileCallback);
const CLI = path.join(process.cwd(), 'apps', 'api', 'dist', 'importacao', 'base', 'importacao-base.cli.js');

type Saida = { codigo: number; texto: string };

describe('CLI da importação da base', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'impcli' });
  let pasta: PastaTemporaria;
  let pacote = '';
  let configuracao = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    pacote = await escreverZipSintetico(pasta.caminho('base.zip'), arquivosBase18({ servidores: 10 }), { metodo: 8 });
    configuracao = path.join(amb.servico().raiz, 'config', 'aplicacao.json');
  });

  afterAll(async () => {
    await pasta?.remover();
  });

  async function rodar(argumentos: string[], arquivoConfiguracao = configuracao): Promise<Saida> {
    try {
      const { stdout, stderr } = await execFile(process.execPath, [CLI, ...argumentos], {
        env: { ...process.env, SISDOC_CONFIG: arquivoConfiguracao },
        timeout: 300_000,
        windowsHide: true,
      });
      return { codigo: 0, texto: `${stdout}${stderr}` };
    } catch (erro) {
      const falha = erro as { code?: number; stdout?: string; stderr?: string };
      return { codigo: Number(falha.code ?? -1), texto: `${falha.stdout ?? ''}${falha.stderr ?? ''}` };
    }
  }

  it('mostra a ajuda e recusa o pacote dentro do repositório e o usuário que não é administrador', async () => {
    const ajuda = await rodar(['--ajuda']);
    expect(ajuda.codigo).toBe(0);
    expect(ajuda.texto).toContain('--conferir --pacote');
    const dentro = await rodar([
      '--conferir',
      '--pacote',
      path.join(process.cwd(), 'package.json'),
      '--usuario',
      'IMPCLI-ADMIN',
    ]);
    expect(dentro).toMatchObject({ codigo: 1, texto: expect.stringContaining('fora do repositório') });
    const analista = await rodar(['--conferir', '--pacote', pacote, '--usuario', 'IMPCLI-ANALISTA']);
    expect(analista).toMatchObject({ codigo: 1, texto: expect.stringContaining('administrador ativo') });
  });

  it('sem a liberação, só roda com importacao.ambiente "teste"', async () => {
    const atual = JSON.parse(await readFile(configuracao, 'utf8')) as { importacao: Record<string, unknown> };
    const producao = path.join(pasta.pasta, 'aplicacao-producao.json');
    await writeFile(
      producao,
      JSON.stringify({ ...atual, importacao: { ...atual.importacao, base18Liberada: false, ambiente: 'producao' } }),
    );
    const recusada = await rodar(['--conferir', '--pacote', pacote, '--usuario', 'IMPCLI-ADMIN'], producao);
    expect(recusada).toMatchObject({ codigo: 1, texto: expect.stringContaining('não foi liberada') });
  });

  it('confere o pacote (0), recusa o pacote inválido (2) e mostra a situação sem valor de campo', async () => {
    const conferida = await rodar([
      '--conferir',
      '--pacote',
      pacote,
      '--usuario',
      'IMPCLI-ADMIN',
      '--data-corte',
      '2025-12-31',
    ]);
    expect(conferida.codigo, conferida.texto).toBe(0);
    expect(conferida.texto).toMatch(/conferida/);
    expect(conferida.texto).toMatch(/pessoa: lidas 10/);
    expect(conferida.texto).not.toContain(cpfSintetico(1));
    const id = /Carga ([0-9a-f-]{36})/.exec(conferida.texto)?.[1] ?? '';
    const situacao = await rodar(['--situacao', id]);
    expect(situacao.codigo).toBe(0);
    expect(situacao.texto).toContain(`Carga ${id}: conferida`);
    expect((await rodar(['--cancelar', id, '--usuario', 'IMPCLI-ADMIN'])).codigo).toBe(3);

    const invalido = await escreverZipSintetico(
      pasta.caminho('p1.zip'),
      comNomeForaDaLista(arquivosBase18({ servidores: 5 })),
      { metodo: 8 },
    );
    const recusado = await rodar([
      '--conferir',
      '--pacote',
      invalido,
      '--usuario',
      'IMPCLI-ADMIN',
      '--data-corte',
      '2025-12-31',
    ]);
    expect(recusado).toMatchObject({ codigo: 2, texto: expect.stringContaining('P1') });
  });

  it('com outra carga ativa, sai com 3 (conflito)', async () => {
    const banco = amb.servico().banco;
    const ativa = await banco.query<{ id: string }>(
      `INSERT INTO importacao.carga (canal, modo, formato, usuario_id, situacao, data_corte, pulso_em)
       VALUES ('arquivo', 'completa', 'base18', $1, 'gravando', '2025-12-31', now()) RETURNING id`,
      [amb.usuarioId('admin')],
    );
    try {
      const conflito = await rodar([
        '--conferir',
        '--pacote',
        pacote,
        '--usuario',
        'IMPCLI-ADMIN',
        '--data-corte',
        '2025-12-31',
      ]);
      expect(conflito).toMatchObject({ codigo: 3, texto: expect.stringContaining(ativa.rows[0].id) });
    } finally {
      await banco.query("UPDATE importacao.carga SET situacao = 'interrompida' WHERE id = $1", [ativa.rows[0].id]);
    }
  });
});
