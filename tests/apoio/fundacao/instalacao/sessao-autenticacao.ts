import { createHash } from 'node:crypto';
import { expect } from 'vitest';
import { z } from 'zod';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco } from '../banco';
import { administradorTeste, caPem, senhaAdmin, senhaAdminNova, senhaComum } from '../constantes';
import { requisitar, requisitarApi } from '../http';
import { iniciarServico } from '../processos';

export async function iniciarServicoComHealth(ambiente: AmbienteFundacao): Promise<void> {
  const { arquivoConfig, portaHttps } = ambiente;

  const encerrar = await iniciarServico(portaHttps, caPem, arquivoConfig);
  try {
    const health = await requisitar(portaHttps, caPem);
    expect(health.status).toBe(200);
    expect(JSON.parse(health.corpo)).toEqual({ status: 'ok' });
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.headers['content-security-policy']).toContain("default-src 'self'");
    expect(health.headers['strict-transport-security']).toContain('max-age=');
    const pagina = await requisitar(portaHttps, caPem, '/');
    expect(pagina.status).toBe(200);
    expect(pagina.corpo).toContain('<title>SisDoc</title>');
    expect((await requisitar(portaHttps, caPem, '/api/v1/servidores')).status).toBe(401);
  } finally {
    await encerrar();
  }
}

const formatoSessao = z.object({
  csrf: z.string(),
  usuario: z.object({ id: z.uuid(), matricula: z.string(), papel: z.string(), trocaSenhaObrigatoria: z.boolean() }),
});

export async function autenticarPorHttps(ambiente: AmbienteFundacao): Promise<void> {
  const { arquivoConfig, portaHttps } = ambiente;

  const encerrar = await iniciarServico(portaHttps, caPem, arquivoConfig);
  try {
    await conferirLoginsRecusados(portaHttps);
    const { cookie, csrf } = await entrarComSenhaInicial(ambiente);
    await conferirSessaoERecusasDaTroca(portaHttps, cookie, csrf);
    await trocarSenha(portaHttps, cookie, csrf);
    await conferirNovoLoginERotacao(portaHttps, cookie);
  } finally {
    await encerrar();
  }
}

/** Sem sessão, 401 em problem+json; de outra origem, 403; matrícula inexistente e senha errada respondem igual. */
async function conferirLoginsRecusados(portaHttps: number) {
  const semSessao = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/auth/me' });
  expect(semSessao.status).toBe(401);
  expect(semSessao.headers['content-type']).toContain('application/problem+json');
  const origemInvalida = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/login',
    origem: 'https://outro.local',
    corpo: { matricula: administradorTeste.matricula, senha: senhaAdmin },
  });
  expect(origemInvalida.status).toBe(403);
  const inexistente = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/login',
    corpo: { matricula: 'INEXISTENTE-SINTETICA', senha: senhaAdmin },
  });
  const incorreta = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/login',
    corpo: { matricula: administradorTeste.matricula, senha: 'SenhaErradaFicticia!12345' },
  });
  expect(inexistente.status).toBe(401);
  expect(incorreta.status).toBe(401);
  expect(inexistente.corpo).toBe(incorreta.corpo);
}

/** Entra com a senha inicial: troca obrigatória, cookie seguro e sessão guardada só pelo hash, por 8 horas. */
async function entrarComSenhaInicial(ambiente: AmbienteFundacao) {
  const { portaHttps } = ambiente;
  const login = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/login',
    corpo: { matricula: administradorTeste.matricula, senha: senhaAdmin },
  });
  expect(login.status).toBe(200);
  const dados = formatoSessao.parse(JSON.parse(login.corpo));
  expect(dados.usuario.trocaSenhaObrigatoria).toBe(true);
  expect(login.corpo).not.toContain(senhaAdmin);
  const cookieCompleto = login.headers['set-cookie']?.[0];
  if (!cookieCompleto) throw new Error('Cookie de sessão ausente.');
  expect(cookieCompleto).toContain('Path=/; HttpOnly; Secure; SameSite=Lax');
  expect(cookieCompleto).not.toContain('Domain=');
  const cookie = cookieCompleto.split(';')[0];
  const token = cookie.slice(cookie.indexOf('=') + 1);
  expect(login.corpo).not.toContain(token);
  const cliente = await conectarBanco(ambiente, 'migrador');
  try {
    const sessao = await cliente.query<{ id_hash: Buffer; duracao: number }>(
      'SELECT id_hash, extract(epoch FROM expira_em - criada_em)::integer AS duracao FROM seguranca.sessao WHERE usuario_id = $1',
      [dados.usuario.id],
    );
    expect(sessao.rows[0].id_hash).toEqual(createHash('sha256').update(Buffer.from(token, 'base64url')).digest());
    expect(sessao.rows[0].id_hash).not.toEqual(Buffer.from(token, 'base64url'));
    expect(sessao.rows[0].duracao).toBe(8 * 60 * 60);
  } finally {
    await cliente.end();
  }
  return { cookie, csrf: dados.csrf };
}

/** A sessão vale para /me (mas não para a administração); a troca exige CSRF, mesma origem e senha nova e incomum. */
async function conferirSessaoERecusasDaTroca(portaHttps: number, cookie: string, csrf: string) {
  const me = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/auth/me', cookie });
  expect(me.status).toBe(200);
  expect(formatoSessao.parse(JSON.parse(me.corpo)).csrf).toBe(csrf);
  expect(
    (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/admin/usuarios', cookie })).status,
  ).toBe(403);
  const semCsrf = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/trocar-senha',
    cookie,
    corpo: { senhaAtual: senhaAdmin, senhaNova: senhaAdminNova },
  });
  expect(semCsrf.status).toBe(403);
  const outraOrigem = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/trocar-senha',
    cookie,
    csrf: csrf,
    origem: 'https://outro.local',
    corpo: { senhaAtual: senhaAdmin, senhaNova: senhaAdminNova },
  });
  expect(outraOrigem.status).toBe(403);
  const senhaComumResposta = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/trocar-senha',
    cookie,
    csrf: csrf,
    corpo: { senhaAtual: senhaAdmin, senhaNova: senhaComum },
  });
  expect(senhaComumResposta.status).toBe(400);
  expect(senhaComumResposta.corpo).toContain('lista local de senhas comuns');
  const mesmaSenha = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/trocar-senha',
    cookie,
    csrf: csrf,
    corpo: { senhaAtual: senhaAdmin, senhaNova: senhaAdmin },
  });
  expect(mesmaSenha.status).toBe(400);
}

/** A troca de senha encerra a sessão atual. */
async function trocarSenha(portaHttps: number, cookie: string, csrf: string) {
  const troca = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/trocar-senha',
    cookie,
    csrf: csrf,
    corpo: { senhaAtual: senhaAdmin, senhaNova: senhaAdminNova },
  });
  expect(troca.status).toBe(200);
  expect(troca.headers['set-cookie']?.[0]).toContain('Max-Age=0');
  expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/auth/me', cookie })).status).toBe(401);
}

/** O novo login não exige troca; entrar de novo rotaciona o cookie; o logout exige CSRF e encerra a sessão. */
async function conferirNovoLoginERotacao(portaHttps: number, cookie: string) {
  const novoLogin = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/login',
    corpo: { matricula: administradorTeste.matricula, senha: senhaAdminNova },
  });
  expect(novoLogin.status).toBe(200);
  const novaSessao = formatoSessao.parse(JSON.parse(novoLogin.corpo));
  expect(novaSessao.usuario.trocaSenhaObrigatoria).toBe(false);
  const novoCookie = novoLogin.headers['set-cookie']?.[0].split(';')[0];
  if (!novoCookie) throw new Error('Novo cookie ausente.');
  expect(novoCookie).not.toBe(cookie);
  const rotacao = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/login',
    cookie: novoCookie,
    corpo: { matricula: administradorTeste.matricula, senha: senhaAdminNova },
  });
  expect(rotacao.status).toBe(200);
  const sessaoRotacionada = formatoSessao.parse(JSON.parse(rotacao.corpo));
  const cookieRotacionado = rotacao.headers['set-cookie']?.[0].split(';')[0];
  if (!cookieRotacionado) throw new Error('Cookie rotacionado ausente.');
  expect(cookieRotacionado).not.toBe(novoCookie);
  expect(
    (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/auth/me', cookie: novoCookie })).status,
  ).toBe(401);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/logout',
        cookie: cookieRotacionado,
        csrf: 'invalido',
      })
    ).status,
  ).toBe(403);
  const logout = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/auth/logout',
    cookie: cookieRotacionado,
    csrf: sessaoRotacionada.csrf,
  });
  expect(logout.status).toBe(200);
  expect(
    (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/auth/me', cookie: cookieRotacionado }))
      .status,
  ).toBe(401);
}
