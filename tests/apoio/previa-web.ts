// Preparação comum dos testes de interface: o build da web servido pelo vite preview com a mesma CSP da
// aplicação, só em loopback, e um chromium headless. A API é sempre simulada por page.route em cada teste.
import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll } from 'vitest';
import { CSP_APLICACAO } from '../../apps/api/dist/aplicacao.js';

export type PreviaWeb = { endereco: string; navegador: Browser };

/**
 * Registra o beforeAll que sobe a prévia e o navegador e o afterAll que fecha os dois. O objeto devolvido é
 * preenchido no beforeAll; quem chama copia os campos num beforeAll próprio, registrado depois deste.
 */
export function usarPreviaWeb(): PreviaWeb {
  const previa = {} as PreviaWeb;
  let servidor: PreviewServer | undefined;
  beforeAll(async () => {
    servidor = await preview({
      configFile: false,
      root: path.join(process.cwd(), 'apps', 'web'),
      logLevel: 'silent',
      preview: { host: '127.0.0.1', port: 0, strictPort: true, headers: { 'Content-Security-Policy': CSP_APLICACAO } },
    });
    const porta = servidor.httpServer.address();
    if (!porta || typeof porta === 'string') throw new Error('Prévia de teste não iniciou em loopback.');
    previa.endereco = `http://127.0.0.1:${porta.port}/`;
    previa.navegador = await chromium.launch({ headless: true });
  });
  afterAll(async () => {
    await previa.navegador?.close();
    const aberto = servidor;
    if (aberto)
      await new Promise<void>((resolve, reject) =>
        aberto.httpServer.close((erro) => (erro ? reject(erro) : resolve())),
      );
  });
  return previa;
}
