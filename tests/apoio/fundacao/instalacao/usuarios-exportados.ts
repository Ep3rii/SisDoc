import { verify } from 'argon2';
import { createHash } from 'node:crypto';
import { readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from 'vitest';
import { HealthController } from '../../../../apps/api/dist/infraestrutura/saude.controller.js';
import { lerUsuariosDoBanco } from '../../../../apps/api/dist/setup/arquivo-usuarios.js';
import { instalar } from '../../../../apps/api/dist/setup/instalador.js';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco } from '../banco';
import { administradorTeste, senhaAdminNova } from '../constantes';

type UsuariosExportados = Awaited<ReturnType<typeof lerUsuariosDoBanco>>;
/** O arquivo exportado, já gravado, com o SHA-256 do conteúdo. */
type Exportacao = { exportado: UsuariosExportados; arquivoUsuarios: string; sha: string };

export async function instalarBancoComUsuariosExportados(ambiente: AmbienteFundacao): Promise<void> {
  const { raizAlternativa } = ambiente;

  const { exportado, arquivoUsuarios, sha } = await exportarUsuarios(ambiente);
  const semAdministrador = await conferirRecusasDaInstalacaoComUsuarios(ambiente, { exportado, arquivoUsuarios, sha });

  await instalar({ ...semAdministrador, usuarios: { arquivo: arquivoUsuarios, sha256: sha } });
  const destino = await conectarBanco(ambiente, 'migrador', 'sisdoc_usuarios');
  try {
    const usuarios = await destino.query<{ matricula: string; senha_hash: string; papel: string; ativo: boolean }>(
      'SELECT matricula, senha_hash, papel, ativo FROM seguranca.usuario ORDER BY matricula',
    );
    expect(usuarios.rows.map((u) => [u.matricula, u.papel, u.ativo])).toEqual(
      exportado.usuarios.map((u) => [u.matricula, u.papel, u.ativo]),
    );
    const administrador = usuarios.rows.find((u) => u.matricula === administradorTeste.matricula);
    expect(administrador).toBeDefined();
    expect(await verify(administrador!.senha_hash, senhaAdminNova)).toBe(true);
    const servidores = await destino.query<{ total: number }>('SELECT count(*)::int AS total FROM nucleo.pessoa');
    expect(servidores.rows[0].total).toBe(0);
  } finally {
    await destino.end();
    await rm(raizAlternativa, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** Exporta do banco já instalado (somente leitura), como faz npm run exportar-usuarios. */
async function exportarUsuarios(ambiente: AmbienteFundacao): Promise<Exportacao> {
  const { temporario } = ambiente;
  const origem = await conectarBanco(ambiente, 'aplicativo');
  let exportado: Awaited<ReturnType<typeof lerUsuariosDoBanco>>;
  try {
    exportado = await lerUsuariosDoBanco(origem);
  } finally {
    await origem.end();
  }
  expect(exportado.usuarios.some((usuario) => usuario.papel === 'admin' && usuario.ativo)).toBe(true);
  const conteudo = `${JSON.stringify(exportado, null, 2)}\n`;
  const arquivoUsuarios = path.join(temporario, 'usuarios-exportados.json');
  await writeFile(arquivoUsuarios, conteudo);
  const sha = createHash('sha256').update(conteudo).digest('hex');
  return { exportado, arquivoUsuarios, sha };
}

/** SHA-256 divergente, arquivo sem administrador ativo ou junto com administrador são recusados sem criar nada. */
async function conferirRecusasDaInstalacaoComUsuarios(
  { administradorBanco, opcoes, raizAlternativa, temporario }: AmbienteFundacao,
  { exportado, arquivoUsuarios, sha }: Exportacao,
) {
  if (!administradorBanco) throw new Error('Cliente administrativo do banco ausente.');
  await administradorBanco.query('CREATE DATABASE sisdoc_usuarios OWNER sisdoc_migrador');
  const semAdministrador = {
    ...opcoes,
    raiz: raizAlternativa,
    administrador: undefined,
    banco: { ...opcoes.banco, nome: 'sisdoc_usuarios' },
  };
  // SHA-256 divergente e arquivo sem administrador ativo são recusados sem criar nada.
  await expect(
    instalar({ ...semAdministrador, usuarios: { arquivo: arquivoUsuarios, sha256: '0'.repeat(64) } }),
  ).rejects.toThrow('SHA-256');
  const semAdmin = `${JSON.stringify({ ...exportado, usuarios: exportado.usuarios.map((u) => ({ ...u, papel: 'analista' })) })}\n`;
  const arquivoSemAdmin = path.join(temporario, 'usuarios-sem-admin.json');
  await writeFile(arquivoSemAdmin, semAdmin);
  await expect(
    instalar({
      ...semAdministrador,
      usuarios: { arquivo: arquivoSemAdmin, sha256: createHash('sha256').update(semAdmin).digest('hex') },
    }),
  ).rejects.toThrow('administrador ativo');
  await expect(realpath(raizAlternativa)).rejects.toMatchObject({ code: 'ENOENT' });
  // Administrador e arquivo ao mesmo tempo também são recusados.
  await expect(
    instalar({
      ...opcoes,
      raiz: raizAlternativa,
      banco: semAdministrador.banco,
      usuarios: { arquivo: arquivoUsuarios, sha256: sha },
    }),
  ).rejects.toThrow('parâmetros de instalação');
  return semAdministrador;
}

export async function conferirHealthSemDetalhes(): Promise<void> {
  const controller = new HealthController({
    query: async () => {
      throw new Error('detalhe interno fictício');
    },
  });
  await expect(controller.verificar()).rejects.toMatchObject({
    message: 'Banco de dados indisponível.',
    status: 503,
  });
}

export async function recusarReinstalacao(ambiente: AmbienteFundacao): Promise<void> {
  const { arquivoConfig, opcoes, raizAlternativa } = ambiente;

  await expect(instalar(opcoes)).rejects.toThrow('raiz da nova instalação já existe');
  await expect(instalar({ ...opcoes, raiz: raizAlternativa })).rejects.toThrow('banco escolhido não está vazio');
  await expect(realpath(raizAlternativa)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await readFile(arquivoConfig, 'utf8')).toContain('"host": "127.0.0.1"');
}
