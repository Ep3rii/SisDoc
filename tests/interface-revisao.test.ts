// Fatia 11 (T164, T165; US3 cenas 1 a 5 e 7; FR-015 a FR-019, FR-031; contracts/listas-documentos.md §3): tela de revisão
// (`#/dofs/{id}/revisao`, `#/dtcs/{id}/revisao`) com prévia e painel de decisão pela matriz e pelas flags da API, e fila de
// emissão (`#/dofs/lote`, `#/dtcs/lote`) com uma autorização por documento. API inteiramente fictícia.
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import {
  analistaId,
  coordenadorId,
  docId,
  documento,
  simularRevisao,
  type DocSimulado,
  type SimulacaoRevisao,
} from './apoio/revisao-simulada';
import type { Papel } from '@sisdoc/contratos';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
let navegador: Browser;
let servidor: PreviewServer;
let endereco: string;
let pagina: Page;
let estado: SimulacaoRevisao | null;
/** Confirmações nativas do navegador (window.confirm): nenhuma emissão pode usá-las (FR-031). */
let nativos: string[];
let errosPagina: string[];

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
beforeEach(async () => {
  pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
  estado = null;
  nativos = [];
  errosPagina = [];
  pagina.on('dialog', (dialogo) => {
    nativos.push(dialogo.message());
    void dialogo.dismiss();
  });
  pagina.on('pageerror', (erro) => errosPagina.push(erro.message));
});
afterEach(async () => {
  for (const liberar of estado?.liberarPrevia.values() ?? []) liberar();
  if (estado) {
    estado.segurarListas = false;
    for (const liberar of estado.liberarListas.splice(0)) liberar();
  }
  await pagina.close({ runBeforeUnload: false });
  expect(estado?.erros ?? []).toEqual([]);
  expect(errosPagina).toEqual([]);
});

async function abrir(papel: Papel, docs: DocSimulado[], hash: string, extra: Partial<SimulacaoRevisao> = {}) {
  estado = await simularRevisao(pagina, { papel, docs, ...extra });
  await pagina.goto(`${endereco}${hash}`);
  return estado;
}
const painel = () => pagina.getByRole('complementary', { name: 'Decisão', exact: true });
const botao = (nome: string) => pagina.getByRole('button', { name: nome, exact: true });
const titulo = (texto: string | RegExp) => pagina.getByRole('heading', { name: texto, level: 2 });
/** Texto do motivo ligado ao botão por aria-describedby (FR-032). */
async function motivoDe(nome: string) {
  const id = await botao(nome).getAttribute('aria-describedby');
  return id ? pagina.locator(`[id="${id}"]`).innerText() : null;
}

describe('tela de revisão (T164)', () => {
  it('coordenador: revisão da DOF encaminhada com prévia, autor, data do encaminhamento e alertas; confere em 2 cliques', async () => {
    const s = await abrir(
      'coordenador',
      [documento(1, { situacao: 'encaminhadas', destinatarioId: coordenadorId, conferidoPorNome: null })],
      `#/dofs/${docId(1)}/revisao`,
    );
    const h2 = titulo('DOF — Servidora Fictícia 01');
    await h2.waitFor();
    // Foco no título da revisão (glossário, "Foco"); endereço e título só com identificadores (FR-002).
    await expect.poll(() => h2.evaluate((el) => el === document.activeElement), { timeout: 10000 }).toBe(true);
    expect(await pagina.title()).toBe('Revisão de DOF · SisDoc');
    expect(pagina.url()).toContain(`#/dofs/${docId(1)}/revisao`);
    await pagina
      .frameLocator('iframe[title="Prévia da DOF"]')
      .getByText(/PRÉVIA PROVISÓRIA/)
      .waitFor();
    const decisao = painel();
    const texto = await decisao.innerText();
    for (const trecho of [
      'Analista Fictícia',
      'Encaminhada a Coordenadora Fictícia em 01/12/2026',
      'A regra de cálculo ainda é provisória.',
    ]) {
      expect(texto).toContain(trecho);
    }
    // Ações pela matriz e pelas flags: o destinatário confere, devolve e emite.
    for (const nome of ['Conferir', 'Emitir DOF', 'Devolver ao autor'])
      expect(await decisao.getByRole('button', { name: nome, exact: true }).count(), nome).toBe(1);
    expect(await botao('Conferir').isDisabled()).toBe(true);
    expect(await motivoDe('Conferir')).toBe('Marque "Revisei a prévia" para conferir ou emitir.');
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    // Pelo teclado (Enter no botão): o resultado é anunciado pela região de aviso da revisão, sempre montada.
    await botao('Conferir').press('Enter');
    await pagina
      .getByRole('status')
      .filter({ hasText: 'DOF conferida. Ela segue para emissão em Conferidas.' })
      .waitFor();
    expect(s.conferencias).toHaveLength(1);
    expect(s.conferencias[0].corpo).toMatchObject({ revisao: 3, confirmar: true });
    // Conferida, o painel recarrega as ações: "Conferir" sai, "Emitir DOF" fica.
    await expect
      .poll(() => decisao.getByRole('button', { name: 'Conferir', exact: true }).count(), { timeout: 10000 })
      .toBe(0);
    await decisao.getByRole('button', { name: 'Emitir DOF', exact: true }).waitFor();
    // O painel remontado tirou o botão acionado da tela: o foco volta ao título da revisão, nunca fica no body.
    await expect.poll(() => h2.evaluate((el) => el === document.activeElement), { timeout: 10000 }).toBe(true);
    expect(await pagina.evaluate(() => document.activeElement === document.body)).toBe(false);
    expect(nativos).toEqual([]);
  });

  it('coordenador: "Devolver ao autor" da DTC encaminhada pede o motivo num diálogo e volta à lista (US3 cena 2)', async () => {
    const s = await abrir(
      'coordenador',
      [
        documento(2, {
          tipo: 'DTC_IPAM',
          situacao: 'encaminhadas',
          destinatarioId: coordenadorId,
          conferidoPorNome: null,
        }),
      ],
      `#/dtcs/${docId(2)}/revisao`,
    );
    await titulo('DTC IPAM — Servidora Fictícia 02').waitFor();
    expect(await pagina.title()).toBe('Revisão de DTC · SisDoc');
    await pagina.locator('.painel-previa iframe').waitFor();
    await botao('Devolver ao autor').click();
    const dialogo = pagina.getByRole('dialog', { name: 'Devolver ao autor' });
    await dialogo.waitFor();
    expect(await dialogo.innerText()).toContain('Servidora Fictícia 02');
    expect(await dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true }).isDisabled()).toBe(true);
    await dialogo.getByLabel('Motivo da devolução').fill('Conferir o período de 2021.');
    await dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    await pagina.getByText('DTC IPAM devolvida ao autor para ajustes.', { exact: false }).waitFor();
    expect(s.devolucoes).toEqual([
      { id: docId(2), rota: 'devolver-encaminhamento', motivo: 'Conferir o período de 2021.' },
    ]);
    await pagina.locator('#lista-documentos-titulo').waitFor();
    expect(nativos).toEqual([]);
  });

  it('analista: no próprio documento confere e emite; sem Devolver; o de outro autor não abre (FR-015; US3 cena 7)', async () => {
    await abrir(
      'analista',
      [
        documento(3, { situacao: 'rascunhos', conferidoPorNome: null }),
        documento(4, { autorId: coordenadorId }),
        documento(5),
      ],
      `#/dofs/${docId(3)}/revisao`,
    );
    await titulo('DOF — Servidora Fictícia 03').waitFor();
    const decisao = painel();
    await decisao.getByRole('button', { name: 'Conferir', exact: true }).waitFor();
    expect(await decisao.getByRole('button', { name: 'Emitir DOF', exact: true }).count()).toBe(1);
    expect(await decisao.getByRole('button', { name: 'Devolver ao autor', exact: true }).count()).toBe(0);
    // Conferida, a própria: só emitir.
    await pagina.goto(`${endereco}#/dofs/${docId(5)}/revisao`);
    await titulo('DOF — Servidora Fictícia 05').waitFor();
    await decisao.getByRole('button', { name: 'Emitir DOF', exact: true }).waitFor();
    for (const nome of ['Conferir', 'Devolver ao autor'])
      expect(await decisao.getByRole('button', { name: nome, exact: true }).count(), nome).toBe(0);
    // De outro autor: a lista do analista não a traz; nenhuma ação aparece.
    await pagina.goto(`${endereco}#/dofs/${docId(4)}/revisao`);
    await pagina.getByText('O documento pedido não está na primeira página', { exact: false }).waitFor();
    expect(await pagina.getByRole('button', { name: /^(Conferir|Emitir|Devolver)/ }).count()).toBe(0);
  });

  it('admin: abre a revisão só para leitura, sem Conferir, Emitir nem Devolver (US3 cena 7; FR-015a)', async () => {
    const s = await abrir(
      'admin',
      [documento(6), documento(7, { situacao: 'encaminhadas', destinatarioId: coordenadorId, conferidoPorNome: null })],
      `#/dofs/${docId(6)}/revisao`,
    );
    await titulo('DOF — Servidora Fictícia 06').waitFor();
    await pagina.locator('.painel-previa iframe').waitFor();
    await painel()
      .getByText('Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.')
      .waitFor();
    expect(await pagina.getByRole('button', { name: /^(Conferir|Emitir|Devolver)/, includeHidden: true }).count()).toBe(
      0,
    );
    expect(await pagina.getByRole('checkbox', { name: 'Revisei a prévia' }).count()).toBe(0);
    await pagina.goto(`${endereco}#/dofs/${docId(7)}/revisao`);
    await titulo('DOF — Servidora Fictícia 07').waitFor();
    await painel().getByText('Consulta somente leitura', { exact: false }).waitFor();
    expect(await pagina.getByRole('button', { name: /^(Conferir|Emitir|Devolver)/, includeHidden: true }).count()).toBe(
      0,
    );
    expect(s.emissoes).toEqual([]);
  });

  it('"Emitir DOF" abre o diálogo próprio com o resumo (nunca window.confirm) e mostra a situação do PDF, inclusive a falha', async () => {
    const s = await abrir('coordenador', [documento(8, { pdf: 'falhou' })], `#/dofs/${docId(8)}/revisao`);
    await titulo('DOF — Servidora Fictícia 08').waitFor();
    const decisao = painel();
    expect(await decisao.innerText()).toContain('Conferida por Coordenadora Fictícia em 01/12/2026');
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await botao('Emitir DOF').click();
    const dialogo = pagina.getByRole('dialog', { name: 'Emitir DOF' });
    await dialogo.waitFor();
    const resumo = await dialogo.innerText();
    for (const trecho of [
      'Declaração de Ocorrências Funcionais',
      'Servidora Fictícia 08',
      'MT-8',
      'vínculo 1',
      'Conferida por Coordenadora Fictícia',
    ]) {
      expect(resumo).toContain(trecho);
    }
    // Foco inicial fora da ação irreversível; Esc fecha sem emitir.
    expect(
      await dialogo
        .getByRole('button', { name: 'Cancelar', exact: true })
        .evaluate((el) => el === document.activeElement),
    ).toBe(true);
    await pagina.keyboard.press('Escape');
    await expect.poll(() => dialogo.count(), { timeout: 10000 }).toBe(0);
    expect(s.emissoes).toEqual([]);
    await botao('Emitir DOF').click();
    await dialogo.getByRole('button', { name: 'Emitir DOF', exact: true }).click();
    const emitida = pagina.getByRole('heading', { name: 'DOF emitida', exact: true });
    await emitida.waitFor();
    await expect.poll(() => emitida.evaluate((el) => el === document.activeElement), { timeout: 10000 }).toBe(true);
    await decisao.getByText('PDF falhou; nova tentativa automática', { exact: false }).waitFor();
    expect(s.emissoes).toHaveLength(1);
    expect(s.emissoes[0].chave).toMatch(/^[A-Za-z0-9._:-]{16,200}$/);
    expect(s.emissoes[0].corpo).toEqual({ revisao: 3, provaFonte: (8 * 1000 + 3).toString(16).padStart(64, '0') });
    expect(nativos).toEqual([]);
  });

  it('"Emitir e abrir a próxima" emite e abre a revisão da seguinte, com a emissão anterior e o PDF à vista (FR-019)', async () => {
    const s = await abrir('coordenador', [documento(9), documento(10)], `#/dofs/${docId(10)}/revisao`);
    await titulo('DOF — Servidora Fictícia 10').waitFor();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await botao('Emitir e abrir a próxima').click();
    await pagina
      .getByRole('dialog', { name: 'Emitir DOF' })
      .getByRole('button', { name: 'Emitir e abrir a próxima', exact: true })
      .click();
    await titulo('DOF — Servidora Fictícia 09').waitFor();
    await expect.poll(() => new URL(pagina.url()).hash, { timeout: 10000 }).toBe(`#/dofs/${docId(9)}/revisao`);
    const anterior = pagina.getByRole('region', { name: 'Emissão anterior', exact: true });
    await anterior.getByText('N° 10P/2026', { exact: false }).waitFor();
    await anterior.getByText('Situação do PDF', { exact: false }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(10)]);
    // A seguinte não foi emitida: cada emissão é uma autorização explícita.
    expect(await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).isChecked()).toBe(false);
    // Voltar do navegador: o endereço volta à revisão da 10 (já emitida). Enquanto ela é procurada, a revisão da 09 não
    // continua ativa (título, prévia e ações) sob o endereço da 10; achada fora das listas, o aviso aponta a emissão.
    s.segurarListas = true;
    void pagina.goBack();
    await expect.poll(() => new URL(pagina.url()).hash, { timeout: 10000 }).toBe(`#/dofs/${docId(10)}/revisao`);
    await pagina.getByText('Abrindo documento...', { exact: true }).waitFor();
    expect(await titulo('DOF — Servidora Fictícia 09').count()).toBe(0);
    expect(await pagina.getByRole('button', { name: /^(Conferir|Emitir|Devolver)/ }).count()).toBe(0);
    s.segurarListas = false;
    for (const liberar of s.liberarListas.splice(0)) liberar();
    await pagina.getByText('Este documento já foi emitido (N° 10P/2026)', { exact: false }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(10)]);
  });

  it('modelo sem aprovação: "Emissão indisponível: modelo aguardando aprovação" antes das ações e emissão bloqueada (FR-018)', async () => {
    const s = await abrir('coordenador', [documento(11, { modeloSemAprovacao: true })], `#/dofs/${docId(11)}/revisao`);
    await titulo('DOF — Servidora Fictícia 11').waitFor();
    const aviso = painel().locator('.bloqueio-modelo');
    await aviso.waitFor();
    expect(await aviso.innerText()).toContain('Emissão indisponível: modelo aguardando aprovação');
    // Antes da revisão: o aviso vem antes da confirmação e dos botões.
    expect(
      await aviso.evaluate((el) => {
        const caixa = document.querySelector('.painel-decisao input[type="checkbox"]');
        return Boolean(caixa && el.compareDocumentPosition(caixa) & Node.DOCUMENT_POSITION_FOLLOWING);
      }),
    ).toBe(true);
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    expect(await botao('Emitir DOF').isDisabled()).toBe(true);
    expect(await motivoDe('Emitir DOF')).toBe('Emissão indisponível: modelo aguardando aprovação.');
    expect(s.emissoes).toEqual([]);
  });

  it('409 ao emitir (outro operador emitiu antes): recarrega o documento e esconde a ação inválida', async () => {
    const s = await abrir('coordenador', [documento(12)], `#/dofs/${docId(12)}/revisao`, {
      emitidoPorOutro: new Set([docId(12)]),
    });
    await titulo('DOF — Servidora Fictícia 12').waitFor();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await botao('Emitir DOF').click();
    await pagina
      .getByRole('dialog', { name: 'Emitir DOF' })
      .getByRole('button', { name: 'Emitir DOF', exact: true })
      .click();
    await pagina.getByRole('alert').getByText('O documento já foi emitido ou mudou de situação.').waitFor();
    await painel()
      .getByText('Este documento mudou de situação e não está mais disponível para esta ação.', { exact: false })
      .waitFor();
    expect(await pagina.getByRole('button', { name: /^(Conferir|Emitir|Devolver)/ }).count()).toBe(0);
    expect(s.emissoes).toHaveLength(1);
  });

  it('analista: conferir a própria DTC no assistente volta à lista com o aviso; em Conferidas ela abre na revisão com Emitir', async () => {
    const s = await abrir(
      'analista',
      [documento(71, { tipo: 'DTC_IPAM', situacao: 'rascunhos', conferidoPorNome: null })],
      `#/dtcs/${docId(71)}`,
    );
    await pagina.getByRole('heading', { name: 'DTC IPAM — Servidora Fictícia 71', exact: true }).waitFor();
    // Fatia 12: a DTC abre no assistente por etapas; a conferência fica na etapa Revisar.
    await pagina.getByRole('tab', { name: '3. Revisar', exact: true }).click();
    await pagina.getByRole('checkbox', { name: /Conferi a prévia/ }).check();
    await botao('Conferir').click();
    await pagina
      .getByRole('status')
      .filter({ hasText: 'DTC IPAM conferida. Ela segue para emissão em Conferidas.' })
      .waitFor();
    expect(s.conferencias.map((c) => c.id)).toEqual([docId(71)]);
    // Nenhum beco sem saída: o editor saiu da tela (sem "Conferida" sem ações sob o endereço do rascunho).
    await pagina.locator('#lista-documentos-titulo').waitFor();
    expect(new URL(pagina.url()).hash).not.toContain(docId(71));
    await pagina.goto(`${endereco}#/dtcs/conferidas`);
    await pagina.getByRole('button', { name: 'Abrir DTC_IPAM de Servidora Fictícia 71', exact: true }).click();
    await titulo('DTC IPAM — Servidora Fictícia 71').waitFor();
    await expect.poll(() => new URL(pagina.url()).hash, { timeout: 10000 }).toBe(`#/dtcs/${docId(71)}/revisao`);
    await painel().getByRole('button', { name: 'Emitir DTC IPAM', exact: true }).waitFor();
  });

  it('resposta atrasada da prévia de um documento não sobrescreve a revisão de outro aberto depois', async () => {
    const s = await abrir('coordenador', [documento(13), documento(14)], '#/dofs/conferidas', {
      segurarPrevia: new Set([docId(13)]),
    });
    await pagina.getByRole('button', { name: 'Abrir DOF de Servidora Fictícia 13', exact: true }).click();
    await expect.poll(() => s.liberarPrevia.has(docId(13)), { timeout: 10000 }).toBe(true);
    await pagina.evaluate((id) => {
      location.hash = `#/dofs/${id}/revisao`;
    }, docId(14));
    await titulo('DOF — Servidora Fictícia 14').waitFor();
    await pagina
      .frameLocator('iframe[title="Prévia da DOF"]')
      .getByText('Servidora Fictícia 14', { exact: false })
      .first()
      .waitFor();
    // Sinal determinístico: a resposta segurada chegou ao navegador (concluída ou descartada) e a página deu uma volta.
    const processada = new Promise<void>((resolve) => {
      const ver = (requisicao: { url(): string }) => {
        if (requisicao.url().includes(docId(13))) resolve();
      };
      pagina.on('requestfinished', ver);
      pagina.on('requestfailed', ver);
    });
    s.liberarPrevia.get(docId(13))?.();
    await expect.poll(() => s.previasEntregues.has(docId(13)), { timeout: 10000 }).toBe(true);
    await processada;
    await pagina.evaluate(
      () =>
        new Promise((resolve) => {
          setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))), 0);
        }),
    );
    expect(await titulo('DOF — Servidora Fictícia 14').count()).toBe(1);
    expect(
      await pagina
        .frameLocator('iframe[title="Prévia da DOF"]')
        .getByText('Servidora Fictícia 13', { exact: false })
        .count(),
    ).toBe(0);
  });
});

describe('fila de emissão (T165)', () => {
  it('seleção em Conferidas com inelegíveis bloqueados; fila com uma autorização por documento, Pular, Devolver e resumo', async () => {
    const s = await abrir(
      'coordenador',
      [
        documento(21),
        documento(22, { pdf: 'falhou' }),
        documento(23),
        documento(24, { dadosMudaram: true }),
        documento(25),
      ],
      '#/dofs/conferidas',
    );
    const inelegivel = pagina.getByRole('checkbox', { name: 'Selecionar DOF de Servidora Fictícia 24', exact: true });
    await inelegivel.waitFor();
    expect(await inelegivel.isDisabled()).toBe(true);
    const descricao = await inelegivel.getAttribute('aria-describedby');
    expect(await pagina.locator(`[id="${descricao}"]`).innerText()).toBe('Dados mudaram: devolver');
    expect(await botao('Revisar e emitir selecionadas (0)').isDisabled()).toBe(true);
    await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (4)', exact: true }).check();
    await pagina.getByRole('checkbox', { name: 'Selecionar DOF de Servidora Fictícia 21', exact: true }).uncheck();
    await botao('Revisar e emitir selecionadas (3)').click();
    await titulo('Emissão em fila').waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/dofs/lote');
    expect(await pagina.title()).toBe('Emissão em fila · SisDoc');
    // Só UUIDs no history.state (contracts/rotas-web.md §4).
    const historico = await pagina.evaluate(() => JSON.stringify(history.state));
    const fila = (JSON.parse(historico) as { filaEmissao: string[] }).filaEmissao;
    expect(fila).toEqual([docId(25), docId(23), docId(22)]);
    expect(fila.every((id) => UUID.test(id))).toBe(true);
    expect(historico).not.toContain('Servidora');

    // 1º: autoriza (sem diálogo a mais: o botão é a confirmação do documento).
    await pagina.getByText('Documento 1 de 3', { exact: false }).waitFor();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 25', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    // 2º: pula.
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 23', exact: true }).waitFor();
    expect(await pagina.getByRole('dialog').count()).toBe(0);
    await botao('Pular').click();
    // 3º: autoriza também.
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 22', exact: true }).waitFor();
    await botao('Revisei e autorizo: emitir').click();
    const resumo = pagina.getByRole('region', { name: 'Resumo da fila', exact: true });
    await resumo.waitFor();
    await resumo.getByText('Emitidas: 2 · Puladas: 1 · Devolvidas: 0 · Não emitidas: 0', { exact: true }).waitFor();
    await resumo.getByText('PDF falhou; nova tentativa automática', { exact: false }).waitFor();
    await resumo.getByText('N° 25P/2026', { exact: false }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(25), docId(22)]);
    expect(new Set(s.emissoes.map((e) => e.chave)).size).toBe(2);
    expect(nativos).toEqual([]);
    const armazenado = await pagina.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    expect(armazenado).not.toContain('Servidora');
  });

  it('"Devolver" na fila pede o motivo; uma falha de rede repete a mesma chave na nova tentativa', async () => {
    const s = await abrir('coordenador', [documento(31), documento(32)], '#/dofs/conferidas', {
      falharRede: new Set([docId(32)]),
      falharRedeDevolucao: new Set([docId(31)]),
    });
    await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (2)', exact: true }).check();
    await botao('Revisar e emitir selecionadas (2)').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 32', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('alert').first().waitFor();
    // A conexão caiu: o servidor pode ter gravado a emissão. "Pular" fica bloqueado até a nova tentativa com a mesma chave.
    expect(await botao('Pular').isDisabled()).toBe(true);
    expect(await motivoDe('Pular')).toBe(
      'A emissão anterior não foi confirmada: tente de novo antes de pular (a mesma solicitação não gera número duplicado).',
    );
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 31', exact: true }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(32), docId(32)]);
    expect(s.emissoes[0].chave).toBe(s.emissoes[1].chave);
    await botao('Devolver').click();
    const dialogo = pagina.getByRole('dialog', { name: 'Devolver ao autor' });
    await dialogo.getByLabel('Motivo da devolução').fill('Rever lançamentos de 2020.');
    await dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    // A conexão cai na devolução: o documento continua na fila e o motivo volta preenchido na nova tentativa.
    await pagina.locator('.fila-emissao').getByRole('alert').waitFor();
    expect(s.devolucoes).toEqual([]);
    await botao('Devolver').click();
    expect(await dialogo.getByLabel('Motivo da devolução').inputValue()).toBe('Rever lançamentos de 2020.');
    await dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    const resumo = pagina.getByRole('region', { name: 'Resumo da fila', exact: true });
    await resumo.getByText('Emitidas: 1 · Puladas: 0 · Devolvidas: 1 · Não emitidas: 0', { exact: true }).waitFor();
    expect(s.devolucoes).toEqual([{ id: docId(31), rota: 'devolver-conferido', motivo: 'Rever lançamentos de 2020.' }]);
  });

  it('a recusa temporária "A fonte está sendo atualizada" mantém o documento na fila, com a mesma chave na nova tentativa', async () => {
    const s = await abrir('coordenador', [documento(61), documento(62)], '#/dofs/conferidas', {
      fonteOcupada: new Set([docId(62)]),
    });
    await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (2)', exact: true }).check();
    await botao('Revisar e emitir selecionadas (2)').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 62', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina
      .locator('.fila-emissao')
      .getByRole('alert')
      .getByText('A fonte está sendo atualizada', { exact: false })
      .waitFor();
    // Não foi para o resumo como "Não emitida": o mesmo documento segue na fila, e a nova tentativa repete a chave.
    expect(await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 62', exact: true }).count()).toBe(1);
    expect(await pagina.getByText('Documento 1 de 2', { exact: false }).count()).toBe(1);
    expect(await botao('Pular').isEnabled()).toBe(true);
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 61', exact: true }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(62), docId(62)]);
    expect(s.emissoes[0].chave).toBe(s.emissoes[1].chave);
    await botao('Pular').click();
    const resumo = pagina.getByRole('region', { name: 'Resumo da fila', exact: true });
    await resumo.getByText('Emitidas: 1 · Puladas: 1 · Devolvidas: 0 · Não emitidas: 0', { exact: true }).waitFor();
    await resumo.getByText('N° 62P/2026', { exact: false }).waitFor();
  });

  it('fila interrompida (F5): o que foi emitido continua emitido e não é emitido de novo; a fila segue com os demais', async () => {
    const s = await abrir('coordenador', [documento(41), documento(42)], '#/dofs/conferidas');
    await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (2)', exact: true }).check();
    await botao('Revisar e emitir selecionadas (2)').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 42', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 41', exact: true }).waitFor();
    await pagina.reload();
    await titulo('Emissão em fila').waitFor();
    await pagina.getByText('Não está mais em Conferidas', { exact: false }).waitFor();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 41', exact: true }).waitFor();
    await pagina.getByText('Documento 1 de 1', { exact: false }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('region', { name: 'Resumo da fila', exact: true }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(42), docId(41)]);
  });

  it('DTC: a fila de #/dtcs/lote emite cada DTC com a sua chave; o admin não vê a seleção', async () => {
    const s = await abrir(
      'coordenador',
      [documento(51, { tipo: 'DTC_IPAM' }), documento(52, { tipo: 'DTC_INSS' })],
      '#/dtcs/conferidas',
    );
    await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (2)', exact: true }).check();
    await botao('Revisar e emitir selecionadas (2)').click();
    await expect.poll(() => new URL(pagina.url()).hash, { timeout: 10000 }).toBe('#/dtcs/lote');
    await pagina.getByRole('heading', { name: 'DTC INSS — Servidora Fictícia 52', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('heading', { name: 'DTC IPAM — Servidora Fictícia 51', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('region', { name: 'Resumo da fila', exact: true }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(52), docId(51)]);
    expect(new Set(s.emissoes.map((e) => e.chave)).size).toBe(2);
    s.papel = 'admin';
    await pagina.goto(`${endereco}#/dofs/conferidas`);
    await pagina.locator('#lista-documentos-titulo').waitFor();
    await pagina.locator('.paginacao-documentos').waitFor({ state: 'attached' });
    expect(await pagina.getByRole('checkbox', { name: /^Selecionar/ }).count()).toBe(0);
    expect(await pagina.getByRole('button', { name: /^Revisar e emitir/ }).count()).toBe(0);
    expect(analistaId).toMatch(UUID);
  });
});
