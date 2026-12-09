// Fatia 9 (T141; US6 cenas 1 a 4; FR-025, FR-026; contracts/emitidos-busca.md; contracts/rotas-web.md §4): tela
// "Documentos emitidos" com busca no servidor, paginação, "Baixar PDF" e "Mais ações" pelas flags, diálogos de cancelar
// e excluir, cópia que abre o rascunho e filtros pessoais só em memória. API inteiramente fictícia.
import path from 'node:path';
import { perfilPermiteAcao, type ItemEmissao } from '@sisdoc/contratos';
import { chromium, type Browser, type Page, type Route } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { documentoId, simular, uuid } from './visual/fixtures';
import type { PerfilVisual } from './visual/tipos';

const cpf = cpfSintetico(970000001);
const cpfPontuado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
const NOME = 'Pessoa Emitida Fictícia com Nome Bem Comprido para Conferir a Linha de Uma Altura';

/** Emissão fictícia número n (DOF nos pares, DTC IPAM nos ímpares), com as flags pela matriz e pela regra de linha. */
function emissao(n: number, perfil: PerfilVisual, extra: Partial<ItemEmissao> = {}): ItemEmissao {
  const dof = n % 2 === 0;
  const status = extra.status ?? 'emitido';
  const falhou = n === 3;
  const papel = perfil === 'sem-login' ? 'analista' : perfil;
  return {
    emissaoId: uuid(100 + n),
    documentoId: uuid(400 + n),
    tipo: dof ? 'DOF' : 'DTC_IPAM',
    numero: dof ? `N° ${n}P/2026` : `N° ${n}/2026`,
    emitidoEm: `2026-0${1 + (n % 9)}-1${n % 10}T15:00:00.000Z`,
    emitidoPorNome: 'Emitente fictício',
    status,
    canceladoEm: status === 'cancelado' ? '2026-11-01T12:00:00.000Z' : null,
    pdf: {
      status: falhou ? 'falhou' : 'concluido',
      tentativas: 1,
      erro: falhou ? 'Erro fictício.' : null,
      disponivel: !falhou,
    },
    autorNome: 'Autor fictício',
    conferencia: 'coordenador',
    conferidoPorNome: 'Conferente fictício',
    conferidoEm: '2026-01-02T11:00:00.000Z',
    nome: NOME,
    matricula: `M${n}`,
    revisao: 2,
    podeCopiar: perfilPermiteAcao(papel, 'criar_rascunho'),
    podeCancelar: status === 'emitido' && perfilPermiteAcao(papel, 'cancelar_emitido'),
    podeBaixar: !falhou,
    podeExcluir: perfilPermiteAcao(papel, 'administrar_documentos'),
    exclusaoEmAndamento: false,
    ...extra,
  };
}

type Pedido = Record<string, string>;
/** "Buscar" da tela (o cabeçalho tem outro "Buscar", o da busca de servidores). */
const buscar = (pagina: Page) =>
  pagina
    .getByRole('search', { name: 'Busca de documentos emitidos', exact: true })
    .getByRole('button', { name: 'Buscar', exact: true });

describe('Documentos emitidos com busca no servidor (fatia 9)', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;

  beforeAll(async () => {
    servidor = await preview({
      configFile: false,
      root: path.join(process.cwd(), 'apps', 'web'),
      logLevel: 'silent',
      preview: { host: '127.0.0.1', port: 0, strictPort: true, headers: { 'Content-Security-Policy': CSP_APLICACAO } },
    });
    const porta = servidor.httpServer.address();
    if (!porta || typeof porta === 'string') throw new Error('Prévia fictícia não iniciou.');
    endereco = `http://127.0.0.1:${porta.port}/`;
    navegador = await chromium.launch({ headless: true });
  });
  afterAll(async () => {
    if (navegador) await navegador.close();
    if (servidor)
      await new Promise<void>((resolve, reject) =>
        servidor.httpServer.close((erro) => (erro ? reject(erro) : resolve())),
      );
  });

  /**
   * Abre a tela com a API fictícia da auditoria visual e uma busca de emissões própria: 60 emissões, paginadas de 25
   * em 25 pelo cursor; `numero` acha a emissão daquele número; `q` (nome, CPF ou matrícula) acha a emissão 2.
   */
  async function abrir(perfil: PerfilVisual, hash = '#/emitidos') {
    const pagina: Page = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const erros: string[] = [];
    const nativos: string[] = [];
    const pedidos: Pedido[] = [];
    const escritas: Array<{ rota: string; corpo: unknown }> = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    const mock = await simular(pagina, { perfil, estado: 'dados', viewport: { width: 1366, height: 768 }, zoom: 100 });
    const base = Array.from({ length: 60 }, (_, i) => emissao(i + 1, perfil));
    await pagina.route(
      (url) => url.pathname === '/api/v1/emissoes',
      async (rota: Route) => {
        const consulta = Object.fromEntries(new URL(rota.request().url()).searchParams);
        pedidos.push(consulta);
        let itens = base;
        if (consulta.numero)
          itens = itens.filter(
            (item) => item.numero === consulta.numero || item.numero.replace('N° ', '') === consulta.numero,
          );
        if (consulta.q)
          itens = itens.filter(
            (item) => [cpf, cpfPontuado, 'M2', 'Pessoa Emitida'].includes(consulta.q) && item.matricula === 'M2',
          );
        if (consulta.grupo === 'DOF') itens = itens.filter((item) => item.tipo === 'DOF');
        const inicio = consulta.cursor ? itens.findIndex((item) => item.emissaoId === consulta.cursor) + 1 : 0;
        const pagina25 = itens.slice(inicio, inicio + 25);
        await rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            itens: pagina25,
            proximoCursor: inicio + 25 < itens.length ? pagina25[pagina25.length - 1].emissaoId : null,
          }),
        });
      },
    );
    await pagina.route(
      (url) => /^\/api\/v1\/documentos\/[^/]+\/cancelar$/.test(url.pathname),
      async (rota) => {
        const corpo = rota.request().postDataJSON() as unknown;
        escritas.push({ rota: new URL(rota.request().url()).pathname, corpo });
        const alvo = base.find((item) => rota.request().url().includes(item.documentoId))!;
        const {
          nome: _n,
          matricula: _m,
          revisao: _r,
          podeCopiar: _c,
          podeCancelar: _pc,
          podeBaixar: _b,
          podeExcluir: _e,
          exclusaoEmAndamento: _x,
          ...situacao
        } = alvo;
        await rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ...situacao, status: 'cancelado', canceladoEm: '2026-12-01T12:00:00.000Z' }),
        });
      },
    );
    await pagina.route(
      (url) => /^\/api\/v1\/admin\/documentos\/[^/]+\/excluir$/.test(url.pathname),
      async (rota) => {
        escritas.push({
          rota: new URL(rota.request().url()).pathname,
          corpo: rota.request().postDataJSON() as unknown,
        });
        await rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ solicitacaoId: uuid(900), estado: 'pendente', numero: 'N° 2P/2026' }),
        });
      },
    );
    await pagina.route(
      (url) => /^\/api\/v1\/documentos\/[^/]+\/copia$/.test(url.pathname),
      async (rota) => {
        escritas.push({
          rota: new URL(rota.request().url()).pathname,
          corpo: rota.request().postDataJSON() as unknown,
        });
        await rota.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ documentoId, revisao: 1, origemEmissaoId: uuid(102) }),
        });
      },
    );
    await pagina.goto(`${endereco}${hash}`);
    await pagina.getByRole('heading', { name: 'Documentos emitidos', exact: true }).waitFor();
    return { pagina, erros, nativos, pedidos, escritas, mock };
  }
  const linhas = (pagina: Page) =>
    pagina.getByRole('region', { name: 'Documentos emitidos encontrados', exact: true }).locator('tbody tr');
  const fechar = async (aberta: Awaited<ReturnType<typeof abrir>>) => {
    expect(aberta.erros).toEqual([]);
    expect(aberta.mock.inesperadas).toEqual([]);
    await aberta.pagina.close({ runBeforeUnload: false });
    aberta.mock.liberar();
  };

  it('abre nas próprias emissões e busca no servidor por número, tipo, situação e período (US6 cena 1)', async () => {
    const aberta = await abrir('coordenador');
    const { pagina, pedidos } = aberta;
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(25);
    // Sem filtro, a lista mostra só as emissões do próprio operador (a busca geral só roda quando ele pesquisa).
    expect(pedidos[0]).toEqual({ escopo: 'proprio' });
    await pagina
      .getByText('Sem número, nome, CPF, matrícula ou período, a lista mostra só as suas emissões.')
      .waitFor();
    // Linhas de uma altura, com "Baixar PDF" e "Mais ações".
    const alturas = await linhas(pagina).evaluateAll((elementos) =>
      elementos.map((linha) => Math.round(linha.getBoundingClientRect().height)),
    );
    expect(Math.max(...alturas), JSON.stringify(alturas)).toBeLessThanOrEqual(56);
    expect(new Set(alturas).size).toBe(1);
    await pagina.getByRole('button', { name: 'Baixar PDF da emissão N° 2P/2026', exact: true }).waitFor();
    await pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true }).waitFor();
    // Nome longo: o nome é cortado com reticências (o título mostra o nome inteiro), mas a matrícula fica inteira na célula.
    const servidor = linhas(pagina).filter({ hasText: 'N° 2P/2026' }).locator('.celula-servidor');
    expect(await servidor.locator('.servidor-nome').getAttribute('title')).toBe(NOME);
    const caixas = await servidor.evaluate((celula) => {
      const nome = celula.querySelector('.servidor-nome')!;
      const matricula = celula.querySelector('.servidor-matricula')!;
      const limite = celula.getBoundingClientRect();
      const caixa = matricula.getBoundingClientRect();
      return {
        texto: matricula.textContent,
        cortado: nome.scrollWidth > nome.clientWidth,
        dentro: caixa.left >= limite.left && caixa.right <= limite.right + 0.5,
        inteira: matricula.scrollWidth <= Math.ceil(caixa.width),
      };
    });
    expect(caixas).toEqual({ texto: ' · M2', cortado: true, dentro: true, inteira: true });
    // PDF que falhou: o texto do estado único.
    expect(await linhas(pagina).filter({ hasText: 'N° 3/2026' }).innerText()).toContain(
      'PDF falhou; nova tentativa automática',
    );
    await pagina.getByLabel('Número', { exact: true }).fill('N° 2P/2026');
    await pagina.getByLabel('Tipo', { exact: true }).selectOption('DOF');
    await pagina.getByLabel('Situação', { exact: true }).selectOption('emitido');
    await pagina.getByLabel('Emitida de', { exact: true }).fill('2026-01-01');
    await pagina.getByLabel('até', { exact: true }).fill('2026-12-31');
    await buscar(pagina).click();
    await expect.poll(() => pedidos.length, { timeout: 10000 }).toBe(2);
    expect(pedidos[1]).toEqual({
      escopo: 'todos',
      grupo: 'DOF',
      situacao: 'emitido',
      numero: 'N° 2P/2026',
      de: '2026-01-01',
      ate: '2026-12-31',
    });
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(1);
    expect(new URL(pagina.url()).hash).toBe(
      `#/emitidos?grupo=DOF&situacao=emitido&numero=${encodeURIComponent('N° 2P/2026').replace(/%20/g, '+')}&de=2026-01-01&ate=2026-12-31`,
    );
    // F5: os filtros do endereço voltam e a busca se repete.
    await pagina.reload();
    await expect.poll(() => pedidos.length, { timeout: 10000 }).toBe(3);
    expect(pedidos[2]).toEqual(pedidos[1]);
    expect(await pagina.getByLabel('Número', { exact: true }).inputValue()).toBe('N° 2P/2026');
    await fechar(aberta);
  });

  it('o coordenador vê "Copiar como rascunho" em "Mais ações", mas não "Cancelar emissão" nem "Excluir" (US6 cena 3)', async () => {
    const aberta = await abrir('coordenador');
    const { pagina } = aberta;
    const mais = pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true });
    await mais.click();
    expect(await mais.getAttribute('aria-expanded')).toBe('true');
    const menu = pagina.getByRole('group', { name: 'Ações da emissão N° 2P/2026', exact: true });
    expect(await menu.getByRole('button').allInnerTexts()).toEqual(['Copiar como rascunho']);
    await pagina.keyboard.press('Escape');
    await expect.poll(() => menu.count(), { timeout: 10000 }).toBe(0);
    expect(await mais.evaluate((botao) => botao === document.activeElement)).toBe(true);
    expect(await pagina.getByRole('button', { name: /Cancelar emissão/ }).count()).toBe(0);
    await fechar(aberta);
  });

  it('o admin cancela no diálogo com resumo e motivo; a linha mostra "Cancelada" sem perder filtro nem página (US6 cena 4)', async () => {
    const aberta = await abrir('admin', '#/emitidos?grupo=DOF&de=2026-01-01');
    const { pagina, pedidos, escritas } = aberta;
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(25);
    expect(pedidos[0]).toEqual({ escopo: 'todos', grupo: 'DOF', de: '2026-01-01' });
    await pagina
      .getByRole('navigation', { name: 'Páginas de documentos emitidos', exact: true })
      .getByRole('button', { name: 'Próxima' })
      .click();
    await expect.poll(() => pagina.locator('.faixa-paginacao').innerText(), { timeout: 10000 }).toBe('26–30');
    const lidas = pedidos.length;
    await pagina.getByRole('button', { name: 'Mais ações da emissão N° 52P/2026', exact: true }).click();
    await pagina
      .getByRole('group', { name: 'Ações da emissão N° 52P/2026' })
      .getByRole('button', { name: 'Cancelar emissão…', exact: true })
      .click();
    const dialogo = pagina.getByRole('dialog', { name: 'Cancelar emissão', exact: true });
    await dialogo.waitFor();
    const texto = await dialogo.innerText();
    for (const trecho of ['N° 52P/2026', NOME, 'M52', 'O cancelamento é definitivo']) expect(texto).toContain(trecho);
    const confirmar = dialogo.getByRole('button', { name: 'Cancelar emissão N° 52P/2026', exact: true });
    expect(await confirmar.isDisabled()).toBe(true);
    await dialogo.getByLabel('Motivo do cancelamento').fill('Motivo fictício do cancelamento');
    await confirmar.click();
    await expect.poll(() => escritas.length, { timeout: 10000 }).toBe(1);
    expect(escritas[0]).toEqual({
      rota: `/api/v1/documentos/${uuid(452)}/cancelar`,
      corpo: { motivo: 'Motivo fictício do cancelamento', confirmar: true },
    });
    const linha = linhas(pagina).filter({ hasText: 'N° 52P/2026' });
    await expect.poll(() => linha.innerText(), { timeout: 10000 }).toContain('Cancelada');
    expect(pedidos.length).toBe(lidas);
    expect(await pagina.locator('.faixa-paginacao').innerText()).toBe('26–30');
    expect(new URL(pagina.url()).hash).toBe('#/emitidos?grupo=DOF&de=2026-01-01');
    await pagina.getByText('Emissão N° 52P/2026 cancelada. O número não é reutilizado.').waitFor();
    await pagina.getByRole('button', { name: 'Mais ações da emissão N° 52P/2026', exact: true }).click();
    expect(
      await pagina.getByRole('group', { name: 'Ações da emissão N° 52P/2026' }).getByRole('button').allInnerTexts(),
    ).toEqual(['Excluir…']);
    await fechar(aberta);
  });

  it('excluir exige digitar o número; a linha passa a "Exclusão em andamento"', async () => {
    const aberta = await abrir('admin', '#/emitidos?de=2026-01-01');
    const { pagina, escritas } = aberta;
    await pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true }).click();
    await pagina
      .getByRole('group', { name: 'Ações da emissão N° 2P/2026' })
      .getByRole('button', { name: 'Excluir…', exact: true })
      .click();
    const dialogo = pagina.getByRole('dialog', { name: 'Excluir documento', exact: true });
    await dialogo.waitFor();
    const excluir = dialogo.getByRole('button', { name: 'Confirmar exclusão física', exact: true });
    await dialogo.getByLabel('Motivo da exclusão').fill('Motivo fictício da exclusão física');
    const campo = dialogo.getByLabel('Digite o número N° 2P/2026 para confirmar', { exact: true });
    // Ano, sufixo P ou número diferentes, ou sem o ano: o botão continua desligado.
    for (const errado of ['N° 2P/2025', 'N° 2/2026', 'N° 3P/2026', 'N° 2P', '2P']) {
      await campo.fill(errado);
      expect(await excluir.isDisabled(), errado).toBe(true);
    }
    // Como na busca: "Nº" (ordinal, AltGr no ABNT2), sem prefixo e em minúsculas valem.
    for (const certo of ['Nº 2P/2026', '2P/2026', 'n° 2p/2026']) {
      await campo.fill(certo);
      expect(await excluir.isDisabled(), certo).toBe(false);
    }
    await campo.fill('Nº 2P/2026');
    await excluir.click();
    await expect.poll(() => escritas.length, { timeout: 10000 }).toBe(1);
    expect(escritas[0]).toEqual({
      rota: `/api/v1/admin/documentos/${uuid(402)}/excluir`,
      corpo: {
        revisao: 2,
        motivo: 'Motivo fictício da exclusão física',
        confirmacao: `EXCLUIR DOCUMENTO ${uuid(402)}`,
      },
    });
    await expect
      .poll(() => linhas(pagina).filter({ hasText: 'N° 2P/2026' }).innerText(), { timeout: 10000 })
      .toContain('Exclusão em andamento');
    expect(await pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true }).count()).toBe(0);
    // "Mais ações" sumiu: o foco vai à mensagem de sucesso, não ao começo da página (WCAG 2.4.3).
    const sucesso = pagina.getByRole('status').filter({ hasText: 'Exclusão de N° 2P/2026 solicitada' });
    await sucesso.waitFor();
    await expect
      .poll(() => sucesso.evaluate((elemento) => elemento === document.activeElement), { timeout: 10000 })
      .toBe(true);
    await fechar(aberta);
  });

  it('falha da exclusão (409) aparece dentro do diálogo, que continua aberto', async () => {
    const aberta = await abrir('admin', '#/emitidos?de=2026-01-01');
    const { pagina } = aberta;
    const tentativas: string[] = [];
    await pagina.route(
      (url) => /^\/api\/v1\/admin\/documentos\/[^/]+\/excluir$/.test(url.pathname),
      async (rota) => {
        tentativas.push(new URL(rota.request().url()).pathname);
        await rota.fulfill({
          status: 409,
          contentType: 'application/problem+json',
          body: JSON.stringify({
            title: 'Conflito',
            status: 409,
            detail: 'O documento mudou desde que foi aberto. Recarregue e tente de novo.',
          }),
        });
      },
    );
    const mais = pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true });
    await mais.click();
    await pagina
      .getByRole('group', { name: 'Ações da emissão N° 2P/2026' })
      .getByRole('button', { name: 'Excluir…', exact: true })
      .click();
    const dialogo = pagina.getByRole('dialog', { name: 'Excluir documento', exact: true });
    await dialogo.waitFor();
    await dialogo.getByLabel('Motivo da exclusão').fill('Motivo fictício da exclusão física');
    await dialogo.getByLabel('Digite o número N° 2P/2026 para confirmar', { exact: true }).fill('N° 2P/2026');
    await dialogo.getByRole('button', { name: 'Confirmar exclusão física', exact: true }).click();
    await expect.poll(() => tentativas.length, { timeout: 10000 }).toBe(1);
    const alerta = dialogo.getByRole('alert');
    await alerta.waitFor();
    expect(await alerta.innerText()).toContain('O documento mudou desde que foi aberto.');
    expect(await dialogo.getByRole('button', { name: 'Confirmar exclusão física', exact: true }).isEnabled()).toBe(
      true,
    );
    // Fora do diálogo (atrás do fundo do modal) não sobra aviso de erro.
    expect(await pagina.locator('.conteudo > p[role="alert"]').count()).toBe(0);
    expect(await linhas(pagina).filter({ hasText: 'N° 2P/2026' }).innerText()).not.toContain('Exclusão em andamento');
    await fechar(aberta);
  });

  it('resposta atrasada de uma busca anterior não sobrescreve a lista da busca nova (lição 1)', async () => {
    const aberta = await abrir('coordenador');
    const { pagina } = aberta;
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(25);
    let liberar: (() => void) | null = null;
    await pagina.route(
      (url) => url.pathname === '/api/v1/emissoes' && url.searchParams.get('numero') === 'N° 2P/2026',
      async (rota) => {
        await new Promise<void>((resolve) => {
          liberar = resolve;
        });
        await rota.fallback();
      },
    );
    await pagina.getByLabel('Número', { exact: true }).fill('N° 2P/2026');
    await buscar(pagina).click();
    await expect.poll(() => liberar !== null, { timeout: 10000 }).toBe(true);
    await pagina.getByLabel('Número', { exact: true }).fill('N° 4P/2026');
    await buscar(pagina).click();
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(1);
    expect(await linhas(pagina).innerText()).toContain('N° 4P/2026');
    const antiga = pagina.waitForResponse(
      (resposta) => new URL(resposta.url()).searchParams.get('numero') === 'N° 2P/2026',
    );
    liberar!();
    await antiga;
    // Dá à tela a chance de aplicar a resposta antiga (o que não pode acontecer).
    await pagina.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));
    expect(await linhas(pagina).count()).toBe(1);
    expect(await linhas(pagina).innerText()).toContain('N° 4P/2026');
    expect(await pagina.getByLabel('Número', { exact: true }).inputValue()).toBe('N° 4P/2026');
    await fechar(aberta);
  });

  it('"Copiar como rascunho" abre o rascunho novo com a faixa "Cópia de" e o número oficial (US6 cena 2)', async () => {
    const aberta = await abrir('analista');
    const { pagina, escritas, pedidos } = aberta;
    expect(await pagina.getByLabel('Escopo', { exact: true }).count()).toBe(0);
    await pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true }).click();
    await pagina
      .getByRole('group', { name: 'Ações da emissão N° 2P/2026' })
      .getByRole('button', { name: 'Copiar como rascunho', exact: true })
      .click();
    const dialogo = pagina.getByRole('dialog', { name: 'Copiar como rascunho', exact: true });
    expect(await dialogo.innerText()).toContain('A emissão original não é alterada');
    await dialogo.getByRole('button', { name: 'Criar rascunho', exact: true }).click();
    await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}`);
    expect(escritas.map((escrita) => escrita.rota)).toEqual([`/api/v1/documentos/${uuid(402)}/copia`]);
    await pagina
      .getByText('Cópia de N° 2P/2026: rascunho novo criado a partir da emissão. A emissão original não foi alterada.')
      .waitFor();
    // Voltar leva de novo a Documentos emitidos, sem a busca do analista virar escopo geral.
    await pagina.goBack();
    await pagina.getByRole('heading', { name: 'Documentos emitidos', exact: true }).waitFor();
    expect(pedidos.every((pedido) => pedido.escopo === 'proprio')).toBe(true);
    await fechar(aberta);
  });

  it('nome, CPF ou matrícula ficam só na memória: nunca no endereço, no título, no armazenamento nem no history.state', async () => {
    const aberta = await abrir('coordenador');
    const { pagina, pedidos } = aberta;
    for (const termo of [cpfPontuado, 'M2', 'Pessoa Emitida']) {
      await pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).fill(termo);
      await pagina.getByLabel('Número', { exact: true }).fill('');
      await buscar(pagina).click();
      await expect.poll(() => pedidos.at(-1)?.q, { timeout: 10000 }).toBe(termo);
      expect(pedidos.at(-1)?.escopo).toBe('todos');
      await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(1);
      const rastro = await pagina.evaluate(() =>
        JSON.stringify({
          href: decodeURIComponent(location.href),
          titulo: document.title,
          local: { ...localStorage },
          sessao: { ...sessionStorage },
          estado: history.state,
        }),
      );
      for (const proibido of [cpf, cpfPontuado, 'M2', 'Pessoa Emitida', cpf.slice(0, 6)])
        expect(rastro, proibido).not.toContain(proibido);
    }
    // Número sem ano também fica só na memória (no endereço, só o número com barra).
    await pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).fill('');
    await pagina.getByLabel('Número', { exact: true }).fill('12');
    await buscar(pagina).click();
    await expect.poll(() => pedidos.at(-1)?.numero, { timeout: 10000 }).toBe('12');
    expect(new URL(pagina.url()).hash).toBe('#/emitidos');
    // Ida e volta pelo menu: o termo da memória volta com a tela; o F5 o apaga.
    await pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).fill('M2');
    await pagina.getByLabel('Número', { exact: true }).fill('');
    await buscar(pagina).click();
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(1);
    await pagina
      .getByRole('navigation', { name: 'Navegação', exact: true })
      .getByRole('button', { name: 'DOFs', exact: true })
      .click();
    await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();
    await pagina.goBack();
    await pagina.getByRole('heading', { name: 'Documentos emitidos', exact: true }).waitFor();
    await expect
      .poll(() => pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).inputValue(), { timeout: 10000 })
      .toBe('M2');
    await pagina.reload();
    await pagina.getByRole('heading', { name: 'Documentos emitidos', exact: true }).waitFor();
    expect(await pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).inputValue()).toBe('');
    await fechar(aberta);
  });

  it('o endereço antigo #/historico continua levando a Documentos emitidos', async () => {
    const aberta = await abrir('analista', '#/historico');
    await expect.poll(() => new URL(aberta.pagina.url()).hash, { timeout: 10000 }).toBe('#/emitidos');
    await expect.poll(() => linhas(aberta.pagina).count(), { timeout: 10000 }).toBe(25);
    await fechar(aberta);
  });
});
