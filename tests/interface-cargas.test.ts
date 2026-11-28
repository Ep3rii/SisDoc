// Importação › Cargas (spec 001; spec 002 FR-030): quando a lista falha, a tela mostra o alerta com
// "Tentar de novo", que repete a requisição. API inteiramente fictícia.
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';

const csrf = 'a'.repeat(43);
const situacaoSincronizacao = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null,
  ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0,
  suspensoAte: null, avisoAtraso: false };

describe('lista de cargas com falha e nova tentativa', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;
  let pagina: Page;
  let erros: string[];
  let falhar: boolean;
  let consultas: number;

  beforeAll(async () => {
    servidor = await preview({
      configFile: false, root: path.join(process.cwd(), 'apps', 'web'), logLevel: 'silent',
      preview: { host: '127.0.0.1', port: 0, strictPort: true, headers: { 'Content-Security-Policy': CSP_APLICACAO } },
    });
    const porta = servidor.httpServer.address();
    if (!porta || typeof porta === 'string') throw new Error('Prévia fictícia não iniciou.');
    endereco = `http://127.0.0.1:${porta.port}/`;
    navegador = await chromium.launch({ headless: true });
  });
  afterAll(async () => {
    if (navegador) await navegador.close();
    if (servidor) await new Promise<void>((resolve, reject) =>
      servidor.httpServer.close((erro) => erro ? reject(erro) : resolve()));
  });
  beforeEach(async () => {
    pagina = await navegador.newPage({ viewport: { width: 1366, height: 900 } });
    erros = []; falhar = true; consultas = 0;
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    await pagina.route('**/api/v1/**', async (rota) => {
      const req = rota.request();
      const url = new URL(req.url());
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = { usuario: { id: '22222222-2222-4222-8222-222222222222', matricula: 'ADMIN-FICTICIO',
          nome: 'Administrador fictício', papel: 'admin', trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = situacaoSincronizacao;
      } else if (url.pathname === '/api/v1/admin/cargas' && req.method() === 'GET') {
        consultas += 1;
        if (falhar) return rota.fulfill({ status: 503, contentType: 'application/json',
          body: JSON.stringify({ detail: 'Serviço fictício indisponível.' }) });
        resposta = { itens: [], proximoCursor: null };
      } else {
        erros.push(`${req.method()} ${url.pathname}`);
        return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota fictícia ausente"}' });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    await pagina.goto(`${endereco}#/administracao/importacao`);
    await pagina.getByRole('tab', { name: 'Cargas', exact: true }).click();
  });
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(erros).toEqual([]);
  });

  it('mostra alerta e o botão Tentar de novo quando a lista falha, e repete a requisição ao clicar', async () => {
    const painel = pagina.getByRole('tabpanel').filter({ visible: true });
    await painel.getByRole('alert').filter({ hasText: 'Não foi possível carregar as cargas' }).waitFor();
    // Uma falha, um alerta: o painel mostra a falha e o alerta global não é usado.
    expect(await pagina.getByRole('alert').count()).toBe(1);
    const tentar = painel.getByRole('button', { name: 'Tentar de novo', exact: true });
    await tentar.waitFor();
    expect(await tentar.isEnabled()).toBe(true);
    // O botão ao lado já diz o que fazer: o alerta não repete a instrução.
    expect(await painel.getByRole('alert').innerText()).not.toContain('Tentar de novo');
    const antes = consultas;
    await tentar.click();
    await painel.getByRole('alert').filter({ hasText: 'Não foi possível carregar as cargas' }).waitFor();
    await expect.poll(() => consultas).toBeGreaterThan(antes);
    await painel.getByRole('button', { name: 'Tentar de novo', exact: true }).waitFor();
    const depois = consultas;
    falhar = false;
    await painel.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
    await painel.getByText('Nenhuma carga registrada.', { exact: true }).waitFor();
    expect(consultas).toBe(depois + 1);
    expect(await painel.getByRole('alert').count()).toBe(0);
    expect(await pagina.getByRole('alert').count()).toBe(0);
    expect(await painel.getByRole('button', { name: 'Atualizar', exact: true }).count()).toBe(1);
  });
});
