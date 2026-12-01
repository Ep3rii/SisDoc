import { randomBytes } from 'node:crypto';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { configuracaoSchema, type Configuracao } from '@sisdoc/contratos';
import {
  cookieExpirado,
  cookieSessao,
  csrfValido,
  hashSessao,
  novoTokenSessao,
  origemValida,
  referenciaSessao,
  tokenCsrf,
  tokenDoCookie,
} from '../apps/api/dist/seguranca/tokens.js';

describe('tokens de sessão e CSRF', () => {
  it('gera um cookie opaco __Host e armazena somente hash', () => {
    const token = novoTokenSessao();
    const outro = novoTokenSessao();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(token).not.toBe(outro);
    expect(hashSessao(token)).toHaveLength(32);
    expect(hashSessao(token)).not.toEqual(Buffer.from(token, 'base64url'));
    expect(cookieSessao(token)).toContain('__Host-sisdoc=');
    expect(cookieSessao(token)).toContain('Path=/; HttpOnly; Secure; SameSite=Lax');
    expect(cookieSessao(token)).not.toContain('Domain=');
    expect(cookieExpirado()).toContain('Max-Age=0');
    const req = new IncomingMessage(new Socket());
    req.headers.cookie = `outro=valor; __Host-sisdoc=${token}`;
    expect(tokenDoCookie(req)).toBe(token);
    req.headers.cookie = `__Host-sisdoc=${token}; __Host-sisdoc=${outro}`;
    expect(tokenDoCookie(req)).toBeUndefined();
    req.headers.cookie = '__Host-sisdoc=invalido';
    expect(tokenDoCookie(req)).toBeUndefined();
  });

  it('vincula o CSRF à sessão e à chave e rejeita tokens malformados', () => {
    const chave = randomBytes(32).toString('base64');
    const outraChave = randomBytes(32).toString('base64');
    const token = novoTokenSessao();
    const csrf = tokenCsrf(token, chave);
    expect(csrf).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(csrfValido(token, csrf, chave)).toBe(true);
    expect(csrfValido(novoTokenSessao(), csrf, chave)).toBe(false);
    expect(csrfValido(token, csrf, outraChave)).toBe(false);
    expect(csrfValido(token, 'invalido', chave)).toBe(false);
    expect(csrfValido(token, undefined, chave)).toBe(false);
  });

  it('aceita somente a origem HTTPS pública do proxy', () => {
    const config: Configuracao = {
      porta: 8443,
      banco: { host: '127.0.0.1', porta: 5432, nome: 'teste', usuario: 'teste', senha: 'sintetica' },
      chaves: { cifra: randomBytes(32).toString('base64'), hmac: randomBytes(32).toString('base64') },
      proxy: { origemPublica: 'https://localhost' },
    };
    const req = new IncomingMessage(new Socket());
    req.headers.origin = 'https://localhost';
    expect(origemValida(req, config)).toBe(true);
    for (const origem of [
      'http://localhost', 'http://127.0.0.1:8443', 'https://127.0.0.1:8443', 'https://sisdoc.local:8443',
      'https://localhost/', 'https://localhost.evil', 'https://localhost:443', 'null',
    ]) {
      req.headers.origin = origem;
      expect(origemValida(req, config)).toBe(false);
    }
    delete req.headers.origin;
    expect(origemValida(req, config)).toBe(false);
  });

  it('aceita as origens adicionais configuradas (nome e IP) e nenhuma outra', () => {
    const proxy = { origemPublica: 'https://sisdoc.semadnet', origensAdicionais: ['https://192.168.70.26'] };
    expect(configuracaoSchema.shape.proxy.safeParse(proxy).success).toBe(true);
    for (const invalida of [['http://192.168.70.26'], ['https://192.168.70.26/'], ['192.168.70.26'], Array(11).fill('https://a.local')]) {
      expect(configuracaoSchema.shape.proxy.safeParse({ ...proxy, origensAdicionais: invalida }).success).toBe(false);
    }
    const config: Configuracao = {
      porta: 8443,
      banco: { host: '127.0.0.1', porta: 5432, nome: 'teste', usuario: 'teste', senha: 'sintetica' },
      chaves: { cifra: randomBytes(32).toString('base64'), hmac: randomBytes(32).toString('base64') },
      proxy,
    };
    const req = new IncomingMessage(new Socket());
    for (const origem of ['https://sisdoc.semadnet', 'https://192.168.70.26']) {
      req.headers.origin = origem;
      expect(origemValida(req, config)).toBe(true);
    }
    for (const origem of ['http://192.168.70.26', 'https://192.168.70.26:443', 'https://192.168.70.2', 'https://sisdoc.semadnet.evil', 'null']) {
      req.headers.origin = origem;
      expect(origemValida(req, config)).toBe(false);
    }
    delete req.headers.origin;
    expect(origemValida(req, config)).toBe(false);
  });

  it('deriva da sessão uma referência de auditoria estável, curta e dependente da chave', () => {
    const hash = hashSessao(novoTokenSessao());
    const chave = randomBytes(32).toString('base64');
    const referencia = referenciaSessao(hash, chave);
    expect(referencia).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(referenciaSessao(hash, chave)).toBe(referencia);
    expect(referenciaSessao(hash, randomBytes(32).toString('base64'))).not.toBe(referencia);
    expect(referenciaSessao(hashSessao(novoTokenSessao()), chave)).not.toBe(referencia);
    expect(hash.toString('base64url')).not.toContain(referencia);
  });
});
