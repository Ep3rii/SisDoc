// Preparação dos testes de referências e transferência na interface: o build da web servido por um servidor
// HTTP estático em loopback, um chromium headless e a API simulada por page.route.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll } from 'vitest';
import { cpfSintetico } from './dados-sinteticos.js';

export type NavegadorWebEstatica = { navegador: Browser; origem: string };

export const pessoaId = randomUUID();
export const vinculoId = randomUUID();
export const situacao = {
  configurada: false,
  intervaloMinutos: null,
  horarios: null,
  emAndamento: false,
  ultimoSucessoEm: null,
  ultimaTentativaEm: null,
  proximoPrevistoEm: null,
  ultimoResultado: null,
  ultimaCargaId: null,
  falhasConsecutivas: 0,
  suspensoAte: null,
  avisoAtraso: false,
};

/**
 * Registra no nível do arquivo o beforeAll que sobe o servidor estático e o navegador e o afterAll que fecha os
 * dois. O objeto devolvido é preenchido no beforeAll.
 */
export function prepararNavegadorWebEstatica(): NavegadorWebEstatica {
  const web = {} as NavegadorWebEstatica;
  let servidor: http.Server | undefined;
  beforeAll(async () => {
    const dist = path.resolve('apps', 'web', 'dist');
    const aberto = http.createServer(async (req, res) => {
      const destino = path.resolve(
        dist,
        `.${
          new URL(req.url ?? '/', 'http://localhost').pathname === '/'
            ? `${path.sep}index.html`
            : new URL(req.url ?? '/', 'http://localhost').pathname.replace(/\//g, path.sep)
        }`,
      );
      if (!destino.startsWith(`${dist}${path.sep}`)) {
        res.writeHead(403).end();
        return;
      }
      try {
        const arquivo = await readFile(destino);
        res.setHeader(
          'Content-Type',
          destino.endsWith('.js') ? 'text/javascript' : destino.endsWith('.css') ? 'text/css' : 'text/html',
        );
        res.end(arquivo);
      } catch {
        res.writeHead(404).end();
      }
    });
    servidor = aberto;
    await new Promise<void>((resolve) => aberto.listen(0, '127.0.0.1', resolve));
    const endereco = aberto.address();
    if (!endereco || typeof endereco === 'string') throw new Error('Servidor de interface indisponível.');
    web.origem = `http://127.0.0.1:${endereco.port}`;
    web.navegador = await chromium.launch({ headless: true });
  });
  afterAll(async () => {
    if (web.navegador) await web.navegador.close();
    const aberto = servidor;
    if (aberto) await new Promise<void>((resolve, reject) => aberto.close((erro) => (erro ? reject(erro) : resolve())));
  });
  return web;
}

/**
 * As seções administrativas ficam dentro de "Dados" (importação e atualização automática) e de "Administração"
 * (usuários e auditoria), não no menu lateral (fatia 6, FR-003).
 */
export async function abrirAdministracao(page: Page, secao: string) {
  const area = ['Importar planilhas', 'Atualização automática'].includes(secao) ? 'Dados' : 'Administração';
  await page.getByRole('navigation', { name: 'Navegação' }).getByRole('button', { name: area, exact: true }).click();
  await page
    .getByRole('navigation', { name: area === 'Dados' ? 'Seções de Dados' : 'Seções da Administração' })
    .getByRole('button', { name: new RegExp(`^${secao}`) })
    .click();
}

/** Lista da busca de servidores com a única pessoa fictícia. */
function buscaServidores(): unknown {
  return {
    itens: [
      {
        pessoaId,
        vinculoId,
        nome: 'Pessoa fictícia',
        cpfMascarado: '***.000.001-**',
        matricula: 'F1',
        numeroVinculo: 1,
        situacao: 'ATIVO',
        cargo: 'Cargo fictício',
        orgao: 'Setor fictício',
      },
    ],
    proximoCursor: null,
  };
}

/** Cadastro e ficha da pessoa fictícia (a ficha acrescenta dependentes e totais). */
function servidorFicticio(endpoint: string): unknown {
  return {
    pessoa: { id: pessoaId, nome: 'Pessoa fictícia', cpf: cpfSintetico() },
    matriculas: [
      {
        matricula: 'F1',
        matricula2: null,
        vinculos: [
          {
            id: vinculoId,
            numeroVinculo: 1,
            situacao: 'ATIVO',
            categoria: null,
            regimeJuridico: 'ESTATUTARIO',
            tipoVinculo: null,
            cargo: 'Cargo fictício',
            classe: null,
            nivel: null,
            referencia: 'A-1',
            setor: null,
            orgao: null,
            unidadeExercicio: null,
            turno: null,
            jornadaSemanal: null,
            admissao: '2000-01-01',
            desligamento: null,
          },
        ],
      },
    ],
    ...(endpoint.endsWith('/ficha') ? { dependentes: [], totalVinculos: 1, totalHistoricoFuncional: 0 } : {}),
  };
}

/** Referências da pessoa fictícia, com o tipo pedido ecoado no registro. */
function referenciasFicticias(url: URL): unknown {
  return {
    pessoaId,
    vinculoId,
    revisaoPessoa: '1',
    revisaoVinculo: '1',
    cadastro: {
      nome: 'Pessoa fictícia',
      cpf: '52998224725',
      nascimento: null,
      nomeMae: null,
      nomePai: null,
      pisPasep: null,
      rgNumero: null,
      rgOrgao: null,
      rgExpedicao: null,
      tituloEleitor: null,
      endereco: null,
      matricula: 'F1',
      numeroVinculo: 1,
      situacao: 'ATIVO',
      regimeJuridico: null,
      cargo: null,
      classe: null,
      nivel: null,
      referencia: null,
      setor: null,
      orgaoCodigo: null,
      orgao: null,
      admissao: null,
      desligamento: null,
    },
    pessoa: { Nome: 'Pessoa fictícia', CPF: 'CPF fictício completo', RG: 'RG fictício' },
    registros: [{ id: '1', campos: { tipo: url.searchParams.get('tipo'), descricao: 'Referência fictícia' } }],
    proximoCursor: null,
  };
}

/** Dados da API fictícia para o endpoint; undefined quando não há simulação para ele. */
function dadosSimulados(endpoint: string, url: URL, papel: 'admin' | 'analista'): unknown {
  if (endpoint === 'auth/me')
    return {
      usuario: {
        id: randomUUID(),
        matricula: 'FICTICIO',
        nome: 'Operador fictício',
        papel,
        trocaSenhaObrigatoria: false,
      },
      csrf: 'A'.repeat(43),
    };
  if (endpoint === 'sincronizacao/situacao') return situacao;
  if (endpoint === 'admin/cargas') return { itens: [], proximoCursor: null };
  if (endpoint === 'servidores') return buscaServidores();
  if (endpoint === `servidores/${pessoaId}/documentos`) return { itens: [], proximoCursor: null };
  if (endpoint === `servidores/${pessoaId}` || endpoint === `servidores/${pessoaId}/ficha`)
    return servidorFicticio(endpoint);
  if (endpoint === `servidores/${pessoaId}/referencias`) return referenciasFicticias(url);
  return undefined;
}

export async function simular(page: Page, papel: 'admin' | 'analista') {
  await page.route('**/api/v1/**', async (rota) => {
    const url = new URL(rota.request().url());
    const endpoint = url.pathname.replace('/api/v1/', '');
    const dados = dadosSimulados(endpoint, url, papel);
    if (dados === undefined) {
      await rota.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ detail: `Mock ausente: ${endpoint}` }),
      });
      return;
    }
    await rota.fulfill({ contentType: 'application/json', body: JSON.stringify(dados) });
  });
}
