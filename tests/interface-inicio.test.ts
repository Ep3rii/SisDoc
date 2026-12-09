// Fatia 8 (T131; US5 cenas 1 a 4; FR-003, FR-018, FR-023, FR-024; contracts/pendencias.md): Início com os cartões de
// pendências por perfil, contadores no menu, painel do admin e "Continuar de onde parei", com API inteiramente fictícia.
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { documentoId, pendenciasVisual, pessoaId, simular, usuarioId, uuid, vinculoId } from './visual/fixtures';
import type { PerfilVisual } from './visual/tipos';

let navegador: Browser;
let servidor: PreviewServer;
let endereco: string;
const viewport = { width: 1366, height: 768 };
const CHAVE_RECENTES = `sisdoc:recentes:${usuarioId}`;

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
  await navegador?.close();
  if (servidor)
    await new Promise<void>((resolve, reject) =>
      servidor.httpServer.close((erro) => (erro ? reject(erro) : resolve())),
    );
});

/** Abre uma página com a API fictícia e registra as chamadas de cada rota de interesse. */
async function abrir(perfil: PerfilVisual, contexto?: BrowserContext) {
  const pagina = contexto ? await contexto.newPage() : await navegador.newPage({ viewport });
  const mock = await simular(pagina, { perfil, estado: 'dados', viewport, zoom: 100 });
  const chamadas: string[] = [];
  pagina.on('request', (pedido) => {
    const url = new URL(pedido.url());
    if (url.pathname.startsWith('/api/v1/')) chamadas.push(`${url.pathname.replace('/api/v1/', '')}${url.search}`);
  });
  return {
    pagina,
    mock,
    chamadas,
    contar: (rota: string) => chamadas.filter((chamada) => chamada.split('?')[0] === rota).length,
  };
}

const pendencias = (pagina: Page) => pagina.getByRole('region', { name: 'Minhas pendências', exact: true });
const menu = (pagina: Page) => pagina.getByRole('navigation', { name: 'Navegação', exact: true });

describe('Início por perfil', () => {
  it('mostra ao analista os quatro cartões com contador, sem "Aguardando minha conferência", e os contadores no menu (US5 cena 1)', async () => {
    const { pagina, mock } = await abrir('analista');
    try {
      await pagina.goto(`${endereco}#/inicio`);
      const regiao = pendencias(pagina);
      await regiao.waitFor();
      const titulos = await regiao.getByRole('heading', { level: 4 }).allTextContents();
      expect(titulos).toEqual(['Meus rascunhos', 'Devolvidas a mim', 'Encaminhadas por mim', 'Prontas para emitir']);
      // Nome acessível com a contagem; dois grupos no mesmo cartão viram dois botões.
      for (const nome of [
        'Meus rascunhos (3): ver 2 DOFs',
        'Meus rascunhos (3): ver 1 DTC',
        'Devolvidas a mim (2): ver as DTCs',
        'Encaminhadas por mim (1): abrir a DOF',
        'Prontas para emitir (1): abrir a DOF',
      ]) {
        expect(await regiao.getByRole('button', { name: nome, exact: true }).count(), nome).toBe(1);
      }
      // FR-018: o modelo da DOF sem aprovação aparece no cartão de quem emite, antes da revisão.
      const prontas = regiao
        .getByRole('listitem')
        .filter({ has: pagina.getByRole('heading', { name: 'Prontas para emitir' }) });
      expect(await prontas.innerText()).toContain('Emissão indisponível: modelo aguardando aprovação (DOF)');
      // FR-003: contadores no menu; "Aguardando minha conferência" só para quem recebe encaminhamentos.
      await menu(pagina).getByRole('button', { name: 'Devolvidas a mim: 2', exact: true }).waitFor();
      expect(
        await menu(pagina)
          .getByRole('button', { name: /^Aguardando minha conferência/ })
          .count(),
      ).toBe(0);
      expect(await pagina.getByRole('heading', { name: 'Aguardando minha conferência' }).count()).toBe(0);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('abre o documento quando o cartão tem um só e a lista da aba quando tem mais (US5; FR-023)', async () => {
    const { pagina, mock } = await abrir('analista');
    try {
      await pagina.goto(`${endereco}#/inicio`);
      await pendencias(pagina).getByRole('button', { name: 'Devolvidas a mim (2): ver as DTCs', exact: true }).click();
      await pagina.waitForURL(/#\/dtcs\/devolvidas$/);
      await pagina.goBack();
      await pendencias(pagina).waitFor();
      await pendencias(pagina)
        .getByRole('button', { name: 'Encaminhadas por mim (1): abrir a DOF', exact: true })
        .click();
      await pagina.waitForURL(new RegExp(`#/dofs/${documentoId}$`));
      await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
      await pagina.goBack();
      await pendencias(pagina)
        .getByRole('button', { name: 'Prontas para emitir (1): abrir a DOF', exact: true })
        .click();
      // O conferido abre na revisão.
      await pagina.waitForURL(new RegExp(`#/dofs/${documentoId}/revisao$`));
      await pagina.goBack();
      await pendencias(pagina).getByRole('button', { name: 'Meus rascunhos (3): ver 1 DTC', exact: true }).click();
      await pagina.waitForURL(/#\/dtcs\/rascunhos$/);
      // O contador do menu leva ao mesmo destino do cartão.
      await menu(pagina).getByRole('button', { name: 'Devolvidas a mim: 2', exact: true }).click();
      await pagina.waitForURL(/#\/dtcs\/devolvidas$/);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('mostra ao coordenador também "Aguardando minha conferência", no Início e no menu, com o aviso do modelo (US5 cena 2)', async () => {
    const { pagina, mock } = await abrir('coordenador');
    try {
      await pagina.goto(`${endereco}#/inicio`);
      const regiao = pendencias(pagina);
      await regiao.waitFor();
      expect(await regiao.getByRole('heading', { level: 4 }).allTextContents()).toEqual([
        'Aguardando minha conferência',
        'Prontas para emitir',
        'Meus rascunhos',
        'Devolvidas a mim',
        'Encaminhadas por mim',
      ]);
      const aguardando = regiao
        .getByRole('listitem')
        .filter({ has: pagina.getByRole('heading', { name: 'Aguardando minha conferência' }) });
      expect(await aguardando.innerText()).toContain('Emissão indisponível: modelo aguardando aprovação (DOF)');
      await menu(pagina).getByRole('button', { name: 'Aguardando minha conferência: 3', exact: true }).waitFor();
      await regiao.getByRole('button', { name: 'Aguardando minha conferência (3): ver as DOFs', exact: true }).click();
      await pagina.waitForURL(/#\/dofs\/encaminhadas$/);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('mostra ao admin o painel de dados, sem filas de documento nem contadores (US5 cena 3)', async () => {
    const { pagina, mock, contar } = await abrir('admin');
    try {
      await pagina.goto(`${endereco}#/inicio`);
      const painel = pagina.getByRole('region', { name: 'Painel do administrador', exact: true });
      await painel.waitFor();
      for (const titulo of [
        'Última importação',
        'Atualização automática',
        'Usuários bloqueados',
        'Exclusões de documentos',
      ]) {
        await painel.getByRole('heading', { name: titulo, exact: true }).waitFor();
      }
      const texto = await painel.innerText();
      expect(texto).toContain('3 problemas para conferir');
      expect(texto).toContain('Não configurada');
      expect(texto).toContain('2 pendentes');
      expect(texto).toContain('1 com falha');
      expect(texto).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(await pendencias(pagina).count()).toBe(0);
      expect(
        await menu(pagina)
          .getByRole('button', { name: /^Devolvidas a mim/ })
          .count(),
      ).toBe(0);
      expect(contar('pendencias')).toBe(0);
      await painel.getByRole('button', { name: 'Ver importações realizadas', exact: true }).click();
      await pagina.waitForURL(/#\/dados\/importacoes$/);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('atualiza as pendências ao entrar, ao focar a janela e no evento sisdoc:alteracao, sem polling', async () => {
    const { pagina, mock, contar } = await abrir('coordenador');
    try {
      await pagina.clock.install();
      await pagina.goto(`${endereco}#/inicio`);
      await pendencias(pagina).waitFor();
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(1);
      await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(2);
      await pagina.evaluate(() => window.dispatchEvent(new Event('sisdoc:alteracao')));
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(3);
      // Uma hora sem foco nem alteração: nenhuma consulta nova.
      await pagina.clock.fastForward(60 * 60 * 1000);
      await pagina.getByRole('heading', { name: 'Início', exact: true }).waitFor();
      expect(contar('pendencias')).toBe(3);
      // Voltar ao Início (entrar de novo) relê.
      await menu(pagina).getByRole('button', { name: 'DOFs', exact: true }).click();
      await pagina.waitForURL(/#\/dofs\/rascunhos$/);
      const antes = contar('pendencias');
      await menu(pagina).getByRole('button', { name: 'Início', exact: true }).click();
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(antes + 1);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('dá retorno ao "Tentar de novo" das pendências e avisa quando a releitura falha com números na tela (revisão, achado 2)', async () => {
    const { pagina, mock, contar } = await abrir('analista');
    let falhar = true;
    let portao: Promise<void> | null = null;
    let soltar = () => {};
    const segurar = () => {
      portao = new Promise<void>((resolve) => {
        soltar = () => {
          portao = null;
          resolve();
        };
      });
    };
    try {
      await pagina.route('**/api/v1/pendencias', async (rota) => {
        if (portao) await portao;
        if (pagina.isClosed()) return;
        if (falhar)
          return rota.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ detail: 'Falha fictícia das pendências.' }),
          });
        return rota.fallback();
      });
      await pagina.goto(`${endereco}#/inicio`);
      const regiao = pendencias(pagina);
      const erro = regiao.getByText('Não foi possível carregar as pendências.', { exact: false });
      const carregando = regiao.getByRole('status').filter({ hasText: 'Carregando as pendências...' });
      await erro.waitFor();
      // Com a API ainda em falha: o clique passa por "Carregando" e o erro volta depois da resposta.
      segurar();
      await regiao.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
      await carregando.waitFor();
      expect(await erro.count()).toBe(0);
      soltar();
      await erro.waitFor();
      expect(await carregando.count()).toBe(0);
      // Com a API de volta: "Carregando" e depois os cartões.
      falhar = false;
      segurar();
      await regiao.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
      await carregando.waitFor();
      soltar();
      await regiao.getByRole('heading', { name: 'Devolvidas a mim', exact: true }).waitFor();
      await menu(pagina).getByRole('button', { name: 'Devolvidas a mim: 2', exact: true }).waitFor();

      // Releitura (foco) que falha com números na tela: os cartões ficam, com o aviso de que podem estar desatualizados.
      falhar = true;
      const antes = contar('pendencias');
      await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
      const aviso = regiao.getByRole('status').filter({ hasText: 'Não foi possível atualizar as pendências' });
      await aviso.waitFor();
      expect(contar('pendencias')).toBe(antes + 1);
      expect(await aviso.innerText()).toContain('podem estar desatualizados');
      await regiao.getByRole('heading', { name: 'Devolvidas a mim', exact: true }).waitFor();
      falhar = false;
      await aviso.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
      await aviso.waitFor({ state: 'detached' });
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(antes + 2);
      await regiao.getByRole('heading', { name: 'Devolvidas a mim', exact: true }).waitFor();
      expect(await aviso.count()).toBe(0);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      soltar();
      await pagina.close();
      mock.liberar();
    }
  });

  it('não relê as pendências quando o foco só vai a um quadro da página (a prévia) e volta (revisão, achado 4)', async () => {
    const { pagina, mock, contar } = await abrir('analista');
    try {
      await pagina.goto(`${endereco}#/inicio`);
      await pendencias(pagina).getByRole('heading', { name: 'Devolvidas a mim', exact: true }).waitFor();
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(1);
      // Um quadro como o da prévia do documento (iframe sandbox com srcdoc).
      await pagina.evaluate(() => {
        const quadro = document.createElement('iframe');
        quadro.setAttribute('sandbox', '');
        quadro.title = 'Quadro fictício';
        quadro.srcdoc = '<p>Prévia fictícia para receber o foco.</p>';
        document.querySelector('.conteudo')?.prepend(quadro);
        const janela = window as unknown as { focosJanela: number };
        janela.focosJanela = 0;
        window.addEventListener('focus', () => {
          janela.focosJanela += 1;
        });
      });
      const quadro = pagina.locator('iframe[title="Quadro fictício"]').contentFrame();
      await quadro.getByText('Prévia fictícia', { exact: false }).waitFor();
      const campo = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      for (let vez = 0; vez < 3; vez += 1) {
        await quadro.getByText('Prévia fictícia', { exact: false }).click();
        await expect
          .poll(() => pagina.evaluate(() => document.activeElement instanceof HTMLIFrameElement), { timeout: 10000 })
          .toBe(true);
        await campo.click();
        await expect
          .poll(() => pagina.evaluate(() => (window as unknown as { focosJanela: number }).focosJanela), {
            timeout: 10000,
          })
          .toBe(vez + 1);
      }
      // A janela recebeu "focus" a cada volta do quadro, e nenhuma delas pediu as pendências de novo.
      expect(contar('pendencias')).toBe(1);
      // Voltar de fato à janela (blur fora de um quadro e depois focus) continua relendo.
      await pagina.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('focus'));
      });
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(2);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('cita no aviso do modelo só os tipos de DTC que o cartão conta (FR-018; revisão, achado 3)', async () => {
    const { pagina, mock } = await abrir('coordenador');
    try {
      const base = pendenciasVisual({ perfil: 'coordenador', estado: 'dados', viewport, zoom: 100 });
      await pagina.route('**/api/v1/pendencias', (rota) =>
        rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ...base,
            aguardandoMinhaConferencia: { DOF: 0, DTC: 2, unicoDocumentoId: null, tiposDtc: ['DTC_INSS', 'DTC_IPAM'] },
            prontasParaEmitir: { DOF: 0, DTC: 1, unicoDocumentoId: documentoId, tiposDtc: ['DTC_IPAM'] },
            modeloAprovado: { DOF: true, DTC_IPAM: true, DTC_COMISSIONADO: true, DTC_INSS: false },
          }),
        }),
      );
      await pagina.goto(`${endereco}#/inicio`);
      const regiao = pendencias(pagina);
      const cartao = (titulo: string) =>
        regiao.getByRole('listitem').filter({ has: pagina.getByRole('heading', { name: titulo, exact: true }) });
      await cartao('Prontas para emitir')
        .getByRole('button', { name: 'Prontas para emitir (1): abrir a DTC', exact: true })
        .waitFor();
      // Uma DTC IPAM pronta, com o modelo da DTC IPAM aprovado: sem aviso, mesmo com a DTC INSS sem aprovação.
      expect(await cartao('Prontas para emitir').innerText()).not.toContain('Emissão indisponível');
      // O cartão que tem DTC INSS cita só ela.
      const aguardando = await cartao('Aguardando minha conferência').innerText();
      expect(aguardando).toContain('Emissão indisponível: modelo aguardando aprovação (DTC INSS)');
      expect(aguardando).not.toContain('DTC IPAM');
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });
});

describe('Continuar de onde parei (US5 cena 4; FR-024)', () => {
  it('guarda só { t, id, v?, em }, mostra os rótulos de GET /recentes e sobrevive a fechar e reabrir', async () => {
    const contexto = await navegador.newContext({ viewport });
    try {
      const primeira = await abrir('analista', contexto);
      await primeira.pagina.goto(`${endereco}#/inicio`);
      await pendencias(primeira.pagina).waitFor();
      // Sem itens guardados, o Início não pede nada com dado pessoal (US1 cena 2).
      expect(primeira.contar('recentes')).toBe(0);
      await primeira.pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
      await primeira.pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await primeira.pagina.goto(`${endereco}#/dofs/${documentoId}`);
      await primeira.pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
      const guardado = await primeira.pagina.evaluate((chave) => localStorage.getItem(chave), CHAVE_RECENTES);
      const itens = JSON.parse(guardado ?? 'null') as Array<Record<string, unknown>>;
      expect(itens.map((item) => Object.keys(item).sort())).toEqual([
        ['em', 'id', 't'],
        ['em', 'id', 't', 'v'],
      ]);
      expect(itens.map(({ t, id, v }) => ({ t, id, v }))).toEqual([
        { t: 'dof', id: documentoId, v: undefined },
        { t: 'servidor', id: pessoaId, v: vinculoId },
      ]);
      expect(guardado).not.toMatch(/fictício|Servidor|matrícula/);
      expect(await primeira.pagina.evaluate(() => Object.keys(localStorage))).toEqual([CHAVE_RECENTES]);
      expect(primeira.mock.inesperadas).toEqual([]);
      await primeira.pagina.close();
      primeira.mock.liberar();

      // Reabrir: o Início lê os identificadores guardados e pede só os rótulos.
      const segunda = await abrir('analista', contexto);
      try {
        await segunda.pagina.goto(`${endereco}#/inicio`);
        const recentes = segunda.pagina.getByRole('region', { name: 'Continuar de onde parei', exact: true });
        await recentes.getByRole('button', { name: /^DOF · Servidor fictício visual/ }).waitFor();
        await recentes.getByRole('button', { name: /^Servidor fictício visual · matrícula 15 · vínculo 1/ }).waitFor();
        const pedido = segunda.chamadas.find((chamada) => chamada.startsWith('recentes?')) ?? '';
        expect(new URLSearchParams(pedido.split('?')[1]).getAll('item')).toEqual([
          `d:${documentoId}`,
          `s:${pessoaId}:${vinculoId}`,
        ]);
        await recentes.getByRole('button', { name: /^Servidor fictício visual · matrícula 15/ }).click();
        await segunda.pagina.waitForURL(new RegExp(`#/servidor/${pessoaId}\\?vinculo=${vinculoId}$`));
        expect(segunda.mock.inesperadas).toEqual([]);
      } finally {
        await segunda.pagina.close();
        segunda.mock.liberar();
      }
    } finally {
      await contexto.close();
    }
  });

  it('descarta os itens sem acesso e ignora armazenamento inválido sem erro', async () => {
    const contexto = await navegador.newContext({ viewport });
    try {
      const em = '2026-11-30T12:00:00.000Z';
      const semAcesso = uuid(80);
      await contexto.addInitScript(
        ({ chave, valor }) => {
          if (!sessionStorage.getItem('semeado')) {
            localStorage.setItem(chave, valor);
            sessionStorage.setItem('semeado', '1');
          }
        },
        {
          chave: CHAVE_RECENTES,
          valor: JSON.stringify([
            { t: 'dtc', id: semAcesso, em },
            { t: 'dof', id: documentoId, em },
          ]),
        },
      );
      const { pagina, mock, contar } = await abrir('analista', contexto);
      try {
        await pagina.route('**/api/v1/recentes?**', (rota) =>
          rota.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              itens: [{ item: `d:${documentoId}`, rotulo: 'DOF · Servidor fictício visual', situacao: 'rascunhos' }],
              descartados: [`t:${semAcesso}`],
            }),
          }),
        );
        await pagina.goto(`${endereco}#/inicio`);
        const recentes = pagina.getByRole('region', { name: 'Continuar de onde parei', exact: true });
        await recentes.getByRole('button', { name: /^DOF · Servidor fictício visual/ }).waitFor();
        await expect
          .poll(
            () =>
              pagina.evaluate(
                (chave) => JSON.parse(localStorage.getItem(chave) ?? '[]').map((item: { id: string }) => item.id),
                CHAVE_RECENTES,
              ),
            { timeout: 10000 },
          )
          .toEqual([documentoId]);
        expect(await recentes.getByRole('button').count()).toBe(1);

        // Conteúdo fora do formato (nome guardado por versão antiga ou adulterado): ignorado, sem pedir rótulos.
        for (const invalido of [
          '{',
          JSON.stringify([{ t: 'dof', id: documentoId, em, nome: 'Servidor fictício visual' }]),
          JSON.stringify({ t: 'dof' }),
        ]) {
          await pagina.evaluate(({ chave, valor }) => localStorage.setItem(chave, valor), {
            chave: CHAVE_RECENTES,
            valor: invalido,
          });
          const antes = contar('recentes');
          await pagina.reload();
          await pendencias(pagina).waitFor();
          expect(contar('recentes'), invalido).toBe(antes);
          expect(
            await pagina
              .getByRole('region', { name: 'Continuar de onde parei', exact: true })
              .getByRole('button')
              .count(),
            invalido,
          ).toBe(0);
          expect(await pagina.locator('.conteudo > p[role="alert"]').count()).toBe(0);
        }
        expect(mock.inesperadas).toEqual([]);
      } finally {
        await pagina.close();
        mock.liberar();
      }
    } finally {
      await contexto.close();
    }
  });

  it('não mostra a outro usuário, no mesmo navegador, os recentes de quem saiu (revisão, achado 1)', async () => {
    const contexto = await navegador.newContext({ viewport });
    try {
      const { pagina, mock, contar, chamadas } = await abrir('analista', contexto);
      try {
        const usuarioB = uuid(90);
        const chaveB = `sisdoc:recentes:${usuarioB}`;
        const sessaoB = {
          usuario: {
            id: usuarioB,
            matricula: 'VISUAL-B',
            nome: 'Analista B fictício',
            papel: 'analista',
            trocaSenhaObrigatoria: false,
          },
          csrf: 'b'.repeat(43),
        };
        await pagina.route('**/api/v1/auth/logout', (rota) =>
          rota.fulfill({ status: 200, contentType: 'application/json', body: '{"encerrada":true}' }),
        );
        // O usuário A abre uma ficha e uma DOF.
        await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
        await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
        await pagina.goto(`${endereco}#/dofs/${documentoId}`);
        await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
        const deA = await pagina.evaluate((chave) => localStorage.getItem(chave), CHAVE_RECENTES);
        expect(JSON.parse(deA ?? '[]')).toHaveLength(2);

        // A sai; B entra na mesma página (mesmo contexto e mesmo estado da aplicação).
        await pagina.route('**/api/v1/auth/login', (rota) =>
          rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sessaoB) }),
        );
        await pagina.route('**/api/v1/auth/me', (rota) =>
          rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sessaoB) }),
        );
        await pagina.getByRole('button', { name: 'Sair', exact: true }).click();
        await pagina.getByRole('heading', { name: 'Entrar', exact: true }).waitFor();
        await pagina.getByLabel('Matrícula', { exact: true }).fill('VISUAL-B');
        await pagina.getByLabel('Senha', { exact: true }).fill('senha-ficticia-b');
        await pagina.getByRole('button', { name: 'Entrar', exact: true }).click();
        await pagina.waitForURL(/#\/inicio$/);
        const recentes = pagina.getByRole('region', { name: 'Continuar de onde parei', exact: true });
        await recentes
          .getByText('Os últimos servidores e documentos abertos neste navegador aparecem aqui.', { exact: true })
          .waitFor();
        await pendencias(pagina).getByRole('heading', { name: 'Devolvidas a mim', exact: true }).waitFor();
        // Nenhum pedido de rótulos com os identificadores de A, nenhum item na tela, e a chave de A intacta e separada.
        expect(contar('recentes')).toBe(0);
        expect(await recentes.getByRole('button').count()).toBe(0);
        expect(await pagina.evaluate((chave) => localStorage.getItem(chave), CHAVE_RECENTES)).toBe(deA);
        expect(await pagina.evaluate(() => Object.keys(localStorage))).toEqual([CHAVE_RECENTES]);

        // O que B abre vai para a chave de B, e o Início de B pede só os itens de B.
        await pagina.goto(`${endereco}#/servidor/${pessoaId}`);
        await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
        await expect
          .poll(() => pagina.evaluate(() => Object.keys(localStorage).sort()), { timeout: 10000 })
          .toEqual([CHAVE_RECENTES, chaveB].sort());
        expect(await pagina.evaluate((chave) => localStorage.getItem(chave), CHAVE_RECENTES)).toBe(deA);
        await pagina.goto(`${endereco}#/inicio`);
        await recentes.getByRole('button', { name: /^Servidor fictício visual/ }).waitFor();
        expect(await recentes.getByRole('button').count()).toBe(1);
        const pedidos = chamadas.filter((chamada) => chamada.startsWith('recentes?'));
        expect(pedidos.map((pedido) => new URLSearchParams(pedido.split('?')[1]).getAll('item'))).toEqual([
          [`s:${pessoaId}`],
        ]);
        expect(mock.inesperadas).toEqual([]);
      } finally {
        await pagina.close();
        mock.liberar();
      }
    } finally {
      await contexto.close();
    }
  });
});
