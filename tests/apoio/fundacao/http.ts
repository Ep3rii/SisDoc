import type { IncomingHttpHeaders } from 'node:http';
import http from 'node:http';
import { respostaSessaoSchema } from '@sisdoc/contratos';
import { expect } from 'vitest';
import { origemTeste } from '../ambiente-servico';
import { caPem } from './constantes';

/** GET direto à API em loopback; o TLS é do proxy e não participa destes testes. */
export async function requisitar(
  porta: number,
  _ca: string,
  rota = '/api/v1/health',
): Promise<{
  status: number | undefined;
  corpo: string;
  headers: IncomingHttpHeaders;
}> {
  return new Promise((resolve, reject) => {
    const pedido = http.get(
      {
        host: '127.0.0.1',
        port: porta,
        path: rota,
        agent: false,
        timeout: 3000,
      },
      (resposta) => {
        let corpo = '';
        resposta.setEncoding('utf8');
        resposta.on('data', (parte: string) => {
          corpo += parte;
        });
        resposta.once('end', () => resolve({ status: resposta.statusCode, corpo, headers: resposta.headers }));
      },
    );
    pedido.once('timeout', () => pedido.destroy(new Error('Tempo de resposta esgotado.')));
    pedido.once('error', reject);
  });
}

export async function requisitarApi(
  porta: number,
  ca: string,
  opcoes: {
    metodo: 'GET' | 'POST' | 'PATCH';
    rota: string;
    corpo?: unknown;
    cookie?: string;
    csrf?: string;
    origem?: string;
    provaFonte?: string;
  },
): Promise<{ status: number | undefined; corpo: string; headers: IncomingHttpHeaders }> {
  const conteudo = opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo);
  return new Promise((resolve, reject) => {
    const pedido = http.request(
      {
        host: '127.0.0.1',
        port: porta,
        path: opcoes.rota,
        method: opcoes.metodo,
        agent: false,
        timeout: 5000,
        headers: {
          Origin: opcoes.origem ?? origemTeste,
          ...(conteudo === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(opcoes.cookie ? { Cookie: opcoes.cookie } : {}),
          ...(opcoes.csrf ? { 'X-CSRF-Token': opcoes.csrf } : {}),
          ...(opcoes.provaFonte === undefined ? {} : { 'X-Sisdoc-Fonte-Dof': opcoes.provaFonte }),
        },
      },
      (resposta) => {
        let corpo = '';
        resposta.setEncoding('utf8');
        resposta.on('data', (parte: string) => {
          corpo += parte;
        });
        resposta.on('end', () => resolve({ status: resposta.statusCode, corpo, headers: resposta.headers }));
        resposta.on('error', reject);
      },
    );
    pedido.once('timeout', () =>
      pedido.destroy(new Error(`Tempo de resposta esgotado em ${opcoes.metodo} ${opcoes.rota.split('?')[0]}.`)),
    );
    pedido.once('error', reject);
    pedido.end(conteudo);
  });
}

/** Entra com cada usuário sintético e devolve as sessões (cookie e CSRF) pela chave de cada um. */
export async function entrarPerfis(
  porta: number,
  usuarios: readonly { chave: string; matricula: string }[],
  senha: string,
  mensagemCookieAusente: string,
): Promise<Map<string, { cookie: string; csrf: string }>> {
  const sessoes = new Map<string, { cookie: string; csrf: string }>();
  for (const usuario of usuarios) {
    const login = await requisitarApi(porta, caPem, {
      metodo: 'POST',
      rota: '/api/v1/auth/login',
      corpo: { matricula: usuario.matricula, senha },
    });
    expect(login.status, login.corpo).toBe(200);
    const cookie = login.headers['set-cookie']?.[0].split(';')[0];
    if (!cookie) throw new Error(mensagemCookieAusente);
    sessoes.set(usuario.chave, { cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf });
  }
  return sessoes;
}
