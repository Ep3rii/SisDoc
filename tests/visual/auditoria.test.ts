import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../../apps/api/dist/aplicacao.js';
import { capturarConfiguracao, configuracoesDoCenario } from './auditoria-captura';
import { carregarBaseline, gravarResumoERelatorio, type Registro } from './auditoria-relatorio';
import { cenarios } from './cenarios';
import { dataCivilTexto, dataTabela } from '../../apps/web/src/compartilhado/datas-tabela';

const raiz = path.join(process.cwd(), 'tests', 'visual');
const registros: Registro[] = [];
let navegador: Browser;
let servidor: PreviewServer;
let endereco: string;
const fase = process.env.SISDOC_VISUAL_PHASE ?? 'verificacao';
let baseline: Registro[] = [];

it('formata somente apresentação civil e preserva identificadores e entradas', () => {
  const entrada = '2020-01-31';
  expect(dataTabela(entrada)).toBe('31/01/2020');
  expect(entrada).toBe('2020-01-31');
  expect(dataCivilTexto('12345')).toBe('12345');
  expect(dataCivilTexto('Texto sem data')).toBe('Texto sem data');
  expect(dataCivilTexto(null)).toBe('Não informado');
  expect(dataCivilTexto('')).toBe('');
  expect(dataTabela('2026-11-08T12:00:00.000Z')).toBe('08/11/2026, 09:00');
});

describe('Auditoria visual com API inteiramente fictícia', () => {
  beforeAll(async () => {
    await fs.mkdir(path.join(raiz, 'resultados'), { recursive: true });
    if (fase !== 'baseline') baseline = await carregarBaseline(raiz);
    servidor = await preview({
      configFile: false,
      root: path.join(process.cwd(), 'apps', 'web'),
      logLevel: 'silent',
      preview: { host: '127.0.0.1', port: 0, strictPort: true, headers: { 'Content-Security-Policy': CSP_APLICACAO } },
    });
    const porta = servidor.httpServer.address();
    if (!porta || typeof porta === 'string') throw new Error('Preview fictício não iniciou');
    endereco = `http://127.0.0.1:${porta.port}/`;
    navegador = await chromium.launch({ headless: true });
  });
  afterAll(async () => {
    if (navegador) await navegador.close();
    if (servidor)
      await new Promise<void>((resolve, reject) =>
        servidor.httpServer.close((erro) => (erro ? reject(erro) : resolve())),
      );
    await gravarResumoERelatorio(raiz, fase, registros, cenarios.length);
  });

  for (const cenario of cenarios) {
    it.concurrent(
      cenario.id,
      async () => {
        const configs = configuracoesDoCenario(cenario);
        const falhas: string[] = [];
        const ambiente = { navegador, endereco, raiz, fase, baseline, registros };
        for (const config of configs) await capturarConfiguracao(ambiente, cenario, config, falhas);
        expect(falhas, falhas.join('\n')).toEqual([]);
      },
      1800000,
    );
  }
});
