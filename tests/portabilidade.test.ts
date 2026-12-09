import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { arquivoConfiguracao, raizInstalacaoPadrao } from '../apps/api/dist/configuracao.js';
import { ipRequisicao } from '../apps/api/dist/seguranca/guarda.js';
import { provisionamentoPadrao, provisionamentoSchema } from '../apps/api/dist/setup/provisionamento.js';

/** Requisição sintética com o endereço de conexão e X-Forwarded-For informados. */
function requisicao(conexao: string, encaminhado?: string | string[]): IncomingMessage {
  const socket = new Socket();
  Object.defineProperty(socket, 'remoteAddress', { value: conexao });
  const req = new IncomingMessage(socket);
  if (encaminhado !== undefined) req.headers['x-forwarded-for'] = encaminhado as string;
  return req;
}

describe('IP real atrás do proxy em loopback', () => {
  it('usa o último item de X-Forwarded-For somente quando a conexão vem de loopback', () => {
    expect(ipRequisicao(requisicao('127.0.0.1', '192.0.2.10'))).toBe('192.0.2.10');
    expect(ipRequisicao(requisicao('::1', '2001:db8::5'))).toBe('2001:db8::5');
    expect(ipRequisicao(requisicao('::ffff:127.0.0.1', '192.0.2.11'))).toBe('192.0.2.11');
    // Itens anteriores podem ter sido forjados pelo cliente: vale o acrescentado pelo proxy.
    expect(ipRequisicao(requisicao('127.0.0.1', '203.0.113.99, 192.0.2.12'))).toBe('192.0.2.12');
    expect(ipRequisicao(requisicao('127.0.0.1', ['203.0.113.99', '198.51.100.1, 192.0.2.13']))).toBe('192.0.2.13');
  });

  it('ignora o cabeçalho fora de loopback e cai no endereço da conexão sem ele', () => {
    expect(ipRequisicao(requisicao('192.0.2.50', '203.0.113.1'))).toBe('192.0.2.50');
    expect(ipRequisicao(requisicao('127.0.0.1'))).toBe('127.0.0.1');
    expect(ipRequisicao(requisicao('127.0.0.1', ''))).toBe('127.0.0.1');
  });

  it('recusa endereço encaminhado malformado', () => {
    for (const valor of ['não-é-ip', '192.0.2.1, lixo', '999.1.1.1']) {
      expect(() => ipRequisicao(requisicao('127.0.0.1', valor))).toThrow('endereço do cliente');
    }
  });
});

describe('caminhos padrão por sistema operacional', () => {
  it('encontra a configuração sem SISDOC_CONFIG e respeita a variável quando definida', () => {
    expect(raizInstalacaoPadrao('win32', { ProgramData: 'D:\\Dados' })).toBe('D:\\Dados\\SisDoc\\instalacao');
    expect(raizInstalacaoPadrao('linux', {})).toBe('/var/lib/sisdoc');
    expect(arquivoConfiguracao({ ProgramData: 'C:\\ProgramData' }, 'win32')).toBe(
      'C:\\ProgramData\\SisDoc\\instalacao\\config\\aplicacao.json',
    );
    expect(arquivoConfiguracao({}, 'linux')).toBe('/var/lib/sisdoc/config/aplicacao.json');
    expect(arquivoConfiguracao({ SISDOC_CONFIG: '/srv/outra/aplicacao.json' }, 'linux')).toBe(
      '/srv/outra/aplicacao.json',
    );
    expect(arquivoConfiguracao({ SISDOC_CONFIG: '' }, 'linux')).toBe('/var/lib/sisdoc/config/aplicacao.json');
  });

  it('localiza o provisionamento por sistema e aceita a chave antiga "migracao"', () => {
    expect(provisionamentoPadrao('win32', { ProgramData: 'C:\\ProgramData' })).toBe(
      'C:\\ProgramData\\SisDoc\\provisionamento\\banco.json',
    );
    expect(provisionamentoPadrao('linux', {})).toBe('/etc/sisdoc/provisionamento/banco.json');
    const credencial = { usuario: 'dono_ficticio', senha: 'ficticia' };
    const base = { porta: 5432, nome: 'sisdoc', aplicativo: { usuario: 'app_ficticio', senha: 'ficticia' } };
    expect(provisionamentoSchema.parse({ ...base, migracao: credencial }).proprietario).toEqual(credencial);
    expect(provisionamentoSchema.parse({ ...base, proprietario: credencial }).proprietario).toEqual(credencial);
    expect(provisionamentoSchema.safeParse(base).success).toBe(false);
  });
});
