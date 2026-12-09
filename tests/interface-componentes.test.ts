// Fatia 4 da spec 002 (T075): diálogo único de confirmação (<DialogoConfirmacao>, FR-031 e FR-034).
// Abre a confirmação de "Copiar como rascunho" em Documentos emitidos ("Mais ações"), confere título, resumo e rótulo da ação,
// Esc, foco de volta à origem e que nenhuma tecla única dispara a ação; o "Emitir agora" da DOF usa o
// mesmo diálogo; e uma busca no código-fonte prova que não sobra `window.confirm` em ação irreversível.
// API inteiramente fictícia (tests/visual/fixtures.ts).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { documentoId, simular, uuid } from './visual/fixtures';
import type { ConfiguracaoVisual } from './visual/tipos';

const raizWeb = path.join(process.cwd(), 'apps', 'web', 'src');

function arquivosFonte(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = path.join(pasta, nome);
    if (statSync(caminho).isDirectory()) return arquivosFonte(caminho);
    return /\.(tsx?|css)$/.test(nome) ? [caminho] : [];
  });
}

describe('código-fonte da web sem confirmação nativa em ação irreversível (R12)', () => {
  const fontes = arquivosFonte(raizWeb).map((arquivo) => ({
    arquivo: path.relative(raizWeb, arquivo).replaceAll('\\', '/'),
    texto: readFileSync(arquivo, 'utf8'),
  }));

  it('não sobra window.confirm nas 7 ações irreversíveis; só a confirmação de saída continua nativa', () => {
    for (const arquivo of [
      'revisao/painel-decisao.tsx',
      'revisao/fila-emissao.tsx',
      'documentos/emitidos.tsx',
      'dtc/assistente-dtc.tsx',
      'transferencia/importacao.tsx',
      'transferencia/sincronizacao.tsx',
    ]) {
      const fonte = fontes.find((item) => item.arquivo === arquivo);
      expect(fonte, arquivo).toBeDefined();
      expect(fonte!.texto, arquivo).not.toMatch(/\bconfirm\s*\(/);
    }
    const nativos = fontes.filter((item) => /window\.confirm\s*\(/.test(item.texto)).map((item) => item.arquivo);
    // A confirmação de saída (beforeunload/hashchange) exige resposta síncrona e continua nativa (R12).
    expect(nativos).toEqual(['aplicacao/app.tsx']);
    // Fatia 11 (T169): a DOF conferida avulsa e o bloco de emissão em lote saíram, absorvidos pela revisão e pela fila.
    // Fatia 12 (T174, T175): o editor e o detalhe da DTC viraram o assistente por etapas; "Selecionar servidor" saiu.
    for (const removido of [
      'dof/conferidos-dof.tsx',
      'documentos/emissao-em-lote.tsx',
      'dof/preconferencia-dof.tsx',
      'dtc/editor.tsx',
      'dtc/documento.tsx',
      'dtc/busca-servidor.tsx',
    ]) {
      expect(
        fontes.some((item) => item.arquivo === removido),
        removido,
      ).toBe(false);
    }
    const app = fontes.find((item) => item.arquivo === 'aplicacao/app.tsx')!.texto;
    expect(app.match(/window\.confirm\s*\(/g)).toHaveLength(1);
    expect(app).toContain('Há alterações não salvas.');
  });

  it('o "Emitir agora" da DOF e da DTC usa o diálogo único; o diálogo local da fatia 2 deixou de existir', () => {
    expect(fontes.some((item) => item.arquivo === 'compartilhado/dialogo-emitir-agora.tsx')).toBe(false);
    expect(fontes.some((item) => item.texto.includes('dialogo-emitir-agora'))).toBe(false);
    for (const arquivo of [
      'revisao/painel-decisao.tsx',
      'revisao/fila-emissao.tsx',
      'dof/concluir-dof.tsx',
      'dtc/assistente-dtc.tsx',
      'documentos/emitidos.tsx',
      'transferencia/importacao.tsx',
      'transferencia/sincronizacao.tsx',
    ]) {
      expect(fontes.find((item) => item.arquivo === arquivo)!.texto, arquivo).toContain('useConfirmacao');
    }
    expect(fontes.find((item) => item.arquivo === 'aplicacao/app.tsx')!.texto).toContain('ProvedorConfirmacao');
  });
});

describe('<DialogoConfirmacao> no navegador', () => {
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

  async function abrir(config: ConfiguracaoVisual, rota: string) {
    const pagina: Page = await navegador.newPage({ viewport: config.viewport });
    const erros: string[] = [];
    const nativos: string[] = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    const mock = await simular(pagina, config);
    await pagina.goto(`${endereco}${rota}`);
    return { pagina, erros, nativos, mock };
  }

  it('"Copiar como rascunho" pede confirmação no diálogo único: resumo, Esc, foco de volta e nenhuma tecla única', async () => {
    const config: ConfiguracaoVisual = {
      perfil: 'analista',
      estado: 'dados',
      viewport: { width: 1366, height: 768 },
      zoom: 100,
    };
    const { pagina, erros, nativos, mock } = await abrir(config, '#/historico');
    const copias: string[] = [];
    await pagina.route(`**/api/v1/documentos/${documentoId}/copia`, (rota) => {
      copias.push(rota.request().method());
      return rota.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ documentoId, revisao: 1, origemEmissaoId: uuid(0) }),
      });
    });
    try {
      // "Copiar como rascunho" fica em "Mais ações" (fatia 9); o foco volta ao botão do menu, que segue na tela.
      const copiar = pagina.getByRole('button', { name: 'Mais ações da emissão N° 1P/2026', exact: true });
      const pedirCopia = async () => {
        await copiar.click();
        await pagina
          .getByRole('group', { name: 'Ações da emissão N° 1P/2026', exact: true })
          .getByRole('button', { name: 'Copiar como rascunho', exact: true })
          .click();
      };
      await pedirCopia();
      const dialogo = pagina.getByRole('dialog', { name: 'Copiar como rascunho', exact: true });
      await dialogo.waitFor();
      expect(await dialogo.getAttribute('data-dialogo')).toBe('confirmacao');
      const texto = await dialogo.innerText();
      for (const trecho of ['N° 1P/2026', 'Matrícula', 'A emissão original não é alterada'])
        expect(texto).toContain(trecho);
      expect(await dialogo.getByRole('button', { name: 'Criar rascunho', exact: true }).isVisible()).toBe(true);
      // Foco inicial em "Cancelar": Enter cancela, nunca dispara a ação (FR-034).
      expect(
        await dialogo
          .getByRole('button', { name: 'Cancelar', exact: true })
          .evaluate((botao) => botao === document.activeElement),
      ).toBe(true);
      await pagina.keyboard.press('Enter');
      await expect.poll(() => dialogo.count()).toBe(0);
      expect(copias).toEqual([]);
      expect(await copiar.evaluate((botao) => botao === document.activeElement)).toBe(true);
      // Esc fecha sem criar e devolve o foco ao botão de origem.
      await pedirCopia();
      await dialogo.waitFor();
      for (const tecla of ['c', 'r', ' ']) await pagina.keyboard.press(tecla);
      expect(copias).toEqual([]);
      await pagina.keyboard.press('Escape');
      await expect.poll(() => dialogo.count()).toBe(0);
      expect(copias).toEqual([]);
      expect(await copiar.evaluate((botao) => botao === document.activeElement)).toBe(true);
      // Voltar/Avançar troca a tela por trás do diálogo: o pedido é recusado, nada é criado.
      await pedirCopia();
      await dialogo.waitFor();
      await pagina.evaluate(() => {
        window.location.hash = '#/dofs/rascunhos';
      });
      await expect.poll(() => dialogo.count()).toBe(0);
      await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();
      expect(copias).toEqual([]);
      await pagina.evaluate(() => {
        window.location.hash = '#/historico';
      });
      // A ação só acontece pelo botão do diálogo.
      await pedirCopia();
      await dialogo.getByRole('button', { name: 'Criar rascunho', exact: true }).click();
      await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
      expect(copias).toEqual(['POST']);
      expect(nativos).toEqual([]);
      expect(mock.inesperadas).toEqual([]);
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
      mock.liberar();
    }
  });

  it('<Paginacao>: Enter em "Próxima" carrega a página e o foco volta ao botão, não cai no <body> (WCAG 2.4.3)', async () => {
    const config: ConfiguracaoVisual = {
      perfil: 'admin',
      estado: 'lista-longa',
      viewport: { width: 1366, height: 768 },
      zoom: 100,
    };
    const { pagina, erros, nativos, mock } = await abrir(config, '#/administracao/usuarios');
    try {
      const paginacao = pagina.getByRole('navigation', { name: 'Páginas de usuários', exact: true });
      const proxima = paginacao.getByRole('button', { name: 'Próxima', exact: true });
      await proxima.waitFor();
      expect(await paginacao.locator('.faixa-paginacao').innerText()).toBe('1–50');
      await proxima.focus();
      await pagina.keyboard.press('Enter');
      await expect.poll(() => paginacao.locator('.faixa-paginacao').innerText()).toBe('26–75');
      // O botão acionado volta a ter o foco, e a faixa da página o descreve para o leitor de tela.
      await expect.poll(() => proxima.evaluate((botao) => botao === document.activeElement)).toBe(true);
      const descricao = await proxima.getAttribute('aria-describedby');
      expect(await pagina.locator(`[id="${descricao}"]`).innerText()).toBe('26–75');
      // O Tab seguinte continua dali, sem recomeçar do topo da página.
      await pagina.keyboard.press('Shift+Tab');
      expect(
        await paginacao
          .getByRole('button', { name: 'Anterior', exact: true })
          .evaluate((botao) => botao === document.activeElement),
      ).toBe(true);
      await pagina.keyboard.press('Enter');
      await expect.poll(() => paginacao.locator('.faixa-paginacao').innerText()).toBe('1–50');
      // Na primeira página, "Anterior" fica desabilitado: o foco vai ao outro botão da paginação.
      await expect.poll(() => proxima.evaluate((botao) => botao === document.activeElement)).toBe(true);
      expect(nativos).toEqual([]);
      expect(mock.inesperadas).toEqual([]);
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
      mock.liberar();
    }
  });

  it('"Emitir agora" da DOF abre o mesmo diálogo, com o resumo do documento e o foco fora da ação', async () => {
    const config: ConfiguracaoVisual = {
      perfil: 'coordenador',
      estado: 'dados',
      viewport: { width: 1366, height: 768 },
      zoom: 100,
    };
    const { pagina, erros, nativos, mock } = await abrir(config, '#/dofs/rascunhos');
    try {
      await pagina.locator('.linha-documento').first().click();
      await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
      // Fatia 10: "Emitir agora" é uma escolha da etapa Concluir do assistente.
      await pagina.getByRole('tab', { name: '3. Concluir', exact: true }).click();
      await pagina.locator('.painel-previa iframe').first().waitFor();
      await pagina.getByRole('radio', { name: 'Emitir agora' }).check();
      await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
      const emitir = pagina.getByRole('button', { name: 'Emitir agora', exact: true });
      await emitir.click();
      const dialogo = pagina.getByRole('dialog', { name: 'Emitir agora', exact: true });
      await dialogo.waitFor();
      expect(await dialogo.getAttribute('data-dialogo')).toBe('confirmacao');
      const texto = await dialogo.innerText();
      for (const trecho of ['Declaração de Ocorrências Funcionais', 'Matrícula e vínculo', 'Conferência', 'Rascunho'])
        expect(texto).toContain(trecho);
      expect(
        await dialogo
          .getByRole('button', { name: 'Cancelar', exact: true })
          .evaluate((botao) => botao === document.activeElement),
      ).toBe(true);
      await pagina.keyboard.press('Escape');
      await expect.poll(() => dialogo.count()).toBe(0);
      expect(await emitir.evaluate((botao) => botao === document.activeElement)).toBe(true);
      expect(nativos).toEqual([]);
      expect(mock.inesperadas).toEqual([]);
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
      mock.liberar();
    }
  });
});
