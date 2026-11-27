// Busca de servidor pela tela (spec 001): CPF digitado com ou sem pontuação vai para a API como tipo 'cpf'
// e só com os dígitos; matrícula e nome continuam inferidos. Dados exclusivamente sintéticos.
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';

const csrf = 'a'.repeat(43);
const pessoas = ['11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999'];
const cpf = cpfSintetico(920000011);
const cpfPontuado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
const situacaoSincronizacao = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null,
  ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0,
  suspensoAte: null, avisoAtraso: false };

describe('busca de servidor por CPF, matrícula e nome com API fictícia', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;
  let pagina: Page;
  let erros: string[];
  let buscas: URLSearchParams[];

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
    erros = []; buscas = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    await pagina.route('**/api/v1/**', async (rota) => {
      const req = rota.request();
      const url = new URL(req.url());
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = { usuario: { id: '44444444-4444-4444-8444-444444444444', matricula: 'ANALISTA-FICTICIO',
          nome: 'Analista fictício', papel: 'analista', trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = situacaoSincronizacao;
      } else if (url.pathname === '/api/v1/servidores') {
        buscas.push(url.searchParams);
        // Duas pessoas: a tela fica na lista em vez de abrir a ficha direto.
        resposta = { itens: pessoas.map((id, indice) => ({
          pessoaId: id, vinculoId: id, nome: `Pessoa fictícia ${indice + 1}`, matricula: `15-${indice + 1}`,
          cpf: cpfSintetico(920000020 + indice), orgao: 'Órgão fictício', numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício',
        })), proximoCursor: null };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = { itens: [], total: 0, totalPaginas: 0, pagina: 1,
          contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 0 } };
      } else {
        erros.push(`${req.method()} ${url.pathname}`);
        return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota fictícia ausente"}' });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    await pagina.goto(endereco);
    await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).waitFor();
  });
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(erros).toEqual([]);
  });

  /** Digita o termo, pressiona Enter e devolve os parâmetros da próxima busca enviada à API. */
  async function buscar(campo: ReturnType<Page['getByRole']>, termo: string) {
    const resposta = pagina.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/servidores'
      && r.request().method() === 'GET' && new URL(r.url()).searchParams.has('q'));
    await campo.fill(termo);
    await campo.press('Enter');
    return new URL((await resposta).url()).searchParams;
  }

  it('envia CPF pontuado como tipo cpf e 11 dígitos sem tipo (CPF ou matrícula 2), só com os dígitos, sem levá-los à URL', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    for (const [termo, tipo] of [[cpfPontuado, 'cpf'], [` ${cpfPontuado} `, 'cpf'], [cpf, null]] as const) {
      const parametros = await buscar(central, termo);
      expect(parametros.get('tipo')).toBe(tipo);
      expect(parametros.get('q')).toBe(cpf);
      await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
      expect(pagina.url()).not.toContain(cpf);
      expect(pagina.url()).not.toContain(cpfPontuado);
    }
    const topo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
    const parametros = await buscar(topo, cpfPontuado);
    expect(parametros.get('tipo')).toBe('cpf');
    expect(parametros.get('q')).toBe(cpf);
  });

  it('mantém matrícula e nome e recusa CPF pontuado com dígito verificador errado sem buscar', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    for (const [termo, tipo, q] of [['15-1', 'matricula', '15-1'], ['123', 'matricula', '123'],
      ['Pessoa fictícia', 'nome', 'Pessoa fictícia'], ['12345678900', null, '12345678900']] as const) {
      const parametros = await buscar(central, termo);
      expect(parametros.get('tipo')).toBe(tipo);
      expect(parametros.get('q')).toBe(q);
    }
    const errado = `${cpfPontuado.slice(0, -1)}${(Number(cpf.at(-1)) + 1) % 10}`;
    const antes = buscas.length;
    await central.fill(errado);
    await central.press('Enter');
    await pagina.getByRole('alert').filter({ hasText: 'CPF' }).waitFor();
    expect(buscas.length).toBe(antes);
  });

  it('busca por CPF também na seleção de servidor da DTC', async () => {
    await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
    await pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).waitFor();
    expect(await pagina.getByText(/busca do topo por nome, CPF ou matrícula/).count()).toBe(1);
    const topo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
    const parametros = await buscar(topo, cpfPontuado);
    expect(parametros.get('tipo')).toBe('cpf');
    expect(parametros.get('q')).toBe(cpf);
    await pagina.getByRole('button', { name: /^Selecionar Pessoa fictícia 1/ }).waitFor();
    expect(await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).count()).toBe(1);
  });
});
