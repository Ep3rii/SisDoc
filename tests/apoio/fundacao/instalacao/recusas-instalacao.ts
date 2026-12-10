import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'vitest';
import { carregarConfiguracao } from '../../../../apps/api/dist/configuracao.js';
import { instalar } from '../../../../apps/api/dist/setup/instalador.js';
import { validarDestinos } from '../../../../scripts/isolar-testes.cjs';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco } from '../banco';
import { administradorTeste, senhaComum } from '../constantes';
import { execFile, variaveisDoProcesso } from '../processos';

export async function rejeitarSenhasComunsEOrigemInvalida(ambiente: AmbienteFundacao): Promise<void> {
  const { opcoes, raizAlternativa } = ambiente;

  await expect(
    instalar({
      ...opcoes,
      raiz: raizAlternativa,
      administrador: { ...administradorTeste, senha: senhaComum },
    }),
  ).rejects.toThrow('lista local de senhas comuns');
  for (const origemPublica of ['http://sisdoc.local', 'https://sisdoc.local/caminho', 'sisdoc.local']) {
    await expect(instalar({ ...opcoes, raiz: raizAlternativa, origemPublica })).rejects.toThrow(
      'parâmetros de instalação estão incompletos ou inválidos',
    );
  }
  await expect(realpath(raizAlternativa)).rejects.toMatchObject({ code: 'ENOENT' });
}

export async function impedirSobreposicaoDaInstalacao(ambiente: AmbienteFundacao): Promise<void> {
  const { temporario } = ambiente;

  const config = path.join(temporario, 'instalacao-ficticia', 'config');
  await mkdir(config, { recursive: true });
  const arquivo = path.join(config, 'aplicacao.json');
  await writeFile(arquivo, '{}');
  expect(() => validarDestinos(process.cwd(), temporario, arquivo)).toThrow(
    'não pode sobrepor a instalação configurada',
  );
}

export async function reconhecerCaminhosDoRepositorioEPerfil(ambiente: AmbienteFundacao): Promise<void> {
  const { opcoes, raizAlternativa, temporario } = ambiente;

  const arquivoRepositorio = realpathSync.native(path.join(process.cwd(), 'package.json'));
  await expect(carregarConfiguracao(arquivoRepositorio)).rejects.toThrow('fora do repositório');
  // No Windows o temporário fica no perfil pessoal; nos demais, a pasta pessoal é o próprio HOME.
  const dentroDoPerfil = process.platform === 'win32' ? temporario : os.homedir();
  await expect(
    instalar({
      ...opcoes,
      raiz: path.join(dentroDoPerfil, `instalacao-proibida-${randomUUID()}`),
    }),
  ).rejects.toThrow('externa ao perfil pessoal');
  await expect(
    instalar({
      ...opcoes,
      raiz: raizAlternativa,
      listaSenhas: arquivoRepositorio,
    }),
  ).rejects.toThrow('fora do repositório');
}

export async function preservarBancoNaoVazio(ambiente: AmbienteFundacao): Promise<void> {
  const { opcoes, raizAlternativa } = ambiente;

  await expect(
    instalar({
      ...opcoes,
      raiz: raizAlternativa,
      banco: { ...opcoes.banco, nome: 'sisdoc_ocupado' },
    }),
  ).rejects.toThrow('banco escolhido não está vazio');
  await expect(realpath(raizAlternativa)).rejects.toMatchObject({ code: 'ENOENT' });
  const cliente = await conectarBanco(ambiente, 'migrador', 'sisdoc_ocupado');
  const resultado = await cliente.query<{ total: string }>('SELECT count(*) AS total FROM public.preexistente');
  await cliente.end();
  expect(resultado.rows[0].total).toBe('1');
}

export async function reverterSemPermissoes(ambiente: AmbienteFundacao): Promise<void> {
  const { opcoes, raizAlternativa } = ambiente;

  await expect(
    instalar({
      ...opcoes,
      raiz: raizAlternativa,
      contaServico: process.platform === 'win32' ? 'S-1-5-999999999999999999999999999' : 'usuario_inexistente_sisdoc',
    }),
  ).rejects.toThrow(process.platform === 'win32' ? 'permissões Windows' : 'usuário de serviço informado');
  await expect(realpath(raizAlternativa)).rejects.toMatchObject({ code: 'ENOENT' });
  const cliente = await conectarBanco(ambiente, 'migrador', 'sisdoc_verificacao');
  const resultado = await cliente.query<{ existe: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'seguranca') AS existe",
  );
  await cliente.end();
  expect(resultado.rows[0].existe).toBe(false);
}

export async function recusarBancoSemEsquema(ambiente: AmbienteFundacao): Promise<void> {
  const { arquivoConfig, temporario } = ambiente;

  const config = await carregarConfiguracao(arquivoConfig);
  config.banco.nome = 'sisdoc_ocupado';
  const arquivoIncompleto = path.join(temporario, 'configuracao-sem-esquema.json');
  await writeFile(arquivoIncompleto, JSON.stringify(config), 'utf8');
  await expect(
    execFile(process.execPath, [path.join(process.cwd(), 'apps', 'api', 'dist', 'main.js')], {
      env: { ...variaveisDoProcesso(), SISDOC_CONFIG: arquivoIncompleto },
      timeout: 10000,
      windowsHide: true,
    }),
  ).rejects.toMatchObject({
    stderr: expect.stringContaining('não contém o esquema do SisDoc; crie-o com npm run setup'),
  });
}

export async function recusarPapelSemAcessoAoEsquema(ambiente: AmbienteFundacao): Promise<void> {
  const { arquivoConfig, temporario } = ambiente;

  const cliente = await conectarBanco(ambiente, 'migrador', 'sisdoc_ocupado');
  try {
    await cliente.query(`
        CREATE SCHEMA seguranca;
        CREATE TABLE seguranca.usuario (id uuid PRIMARY KEY);
        GRANT USAGE ON SCHEMA seguranca TO sisdoc_aplicativo;
      `);
    const config = await carregarConfiguracao(arquivoConfig);
    config.banco.nome = 'sisdoc_ocupado';
    const arquivo = path.join(temporario, 'configuracao-sem-privilegio.json');
    await writeFile(arquivo, JSON.stringify(config), 'utf8');
    await expect(
      execFile(process.execPath, [path.join(process.cwd(), 'apps', 'api', 'dist', 'main.js')], {
        env: { ...variaveisDoProcesso(), SISDOC_CONFIG: arquivo },
        timeout: 10000,
        windowsHide: true,
      }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining('não tem acesso ao esquema do SisDoc'),
    });
  } finally {
    await cliente.query('DROP TABLE seguranca.usuario; DROP SCHEMA seguranca');
    await cliente.end();
  }
}
