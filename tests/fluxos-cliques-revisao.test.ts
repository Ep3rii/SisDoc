// Contagem de cliques por objetivo (spec 002, quickstart roteiro 9; auditoria visual, seção 5). Playwright com API
// inteiramente fictícia: cada `click` e cada tecla de ação (Enter) conta, a partir de uma tela qualquer depois do login;
// também são contados motivos digitados, gravações (requisições que não são GET) e trocas de aba.
// Fatia 7 (T121): objetivo (a) — achar o servidor e ler os históricos em até 4 cliques; SC-003 — 20 registros do
// histórico funcional em até 2 telas de rolagem a 1366x768.
// Fatia 9 (T141a): objetivo (i) — localizar e baixar uma emissão antiga (entre mais de 200 fictícias) por número e por
// matrícula em até 3 cliques, sem o teto de 5 ou 50 emissões (SC-004).
// Fatia 10 (T155): objetivo (b) — preparar e encaminhar uma DOF a partir da ficha em até 8 cliques, no máximo 1 motivo,
// 1 gravação (mais o encaminhamento, no mesmo gesto) e nenhuma troca de aba (SC-001).
// Fatia 11 (T166): objetivo (c) — conferir ou devolver encaminhada em até 3 cliques; fila de 10 em até 15 cliques (SC-002).
// Fatia 12 (T173): objetivos (d) — preparar DTC a partir da ficha em 4 a 6 cliques, 1 tela e 1 confirmação — e (e) — corrigir
// DTC devolvida em cerca de 4 cliques, com o motivo visível (SC-008).
import type { Browser, Locator, Page } from 'playwright';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { coordenadorId, docId, documento, simularRevisao } from './apoio/revisao-simulada';

// Fatia 11 (T166): objetivo (c) — conferir ou devolver uma DOF encaminhada em até 3 cliques a partir do Início; emitir uma
// fila de 10 em até 15 cliques, com 10 autorizações registradas (10 `POST .../emitir`, cada uma com a sua chave) (SC-002).
describe('objetivo (c): revisão e fila de emissão a partir do Início (SC-002)', () => {
  let navegador: Browser;
  let endereco: string;
  let pagina: Page;
  let acoes: number;
  let gravacoes: string[];
  let erros: string[];

  const previa = usarPreviaWeb();
  beforeAll(() => ({ navegador, endereco } = previa));
  beforeEach(async () => {
    pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    acoes = 0;
    gravacoes = [];
    erros = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    pagina.on('request', (pedido) => {
      const url = new URL(pedido.url());
      if (url.pathname.startsWith('/api/v1/') && pedido.method() !== 'GET')
        gravacoes.push(`${pedido.method()} ${url.pathname.replace('/api/v1/', '')}`);
    });
  });
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(erros).toEqual([]);
  });
  const clicar = async (alvo: Locator) => {
    acoes += 1;
    await alvo.click();
  };
  const cartao = (nome: string) =>
    pagina
      .getByRole('region', { name: 'Minhas pendências', exact: true })
      .getByRole('button', { name: nome, exact: true });
  const umaEncaminhada = { aguardandoMinhaConferencia: { DOF: 1, DTC: 0, unicoDocumentoId: docId(1), tiposDtc: [] } };

  it('confere a DOF encaminhada em 3 cliques a partir do Início', async () => {
    const estado = await simularRevisao(pagina, {
      papel: 'coordenador',
      pendencias: umaEncaminhada,
      docs: [documento(1, { situacao: 'encaminhadas', destinatarioId: coordenadorId, conferidoPorNome: null })],
    });
    await pagina.goto(`${endereco}#/inicio`);
    await clicar(cartao('Aguardando minha conferência (1): abrir a DOF'));
    await pagina.locator('.painel-previa iframe').waitFor();
    await clicar(pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Conferir', exact: true }));
    await pagina.getByText('DOF conferida.', { exact: false }).waitFor();
    expect({ acoes, gravacoes }).toEqual({ acoes: 3, gravacoes: [`POST documentos/${docId(1)}/conferir`] });
    expect(estado.erros).toEqual([]);
  });

  it('devolve a DOF encaminhada em 3 cliques a partir do Início, com o motivo digitado', async () => {
    const estado = await simularRevisao(pagina, {
      papel: 'coordenador',
      pendencias: umaEncaminhada,
      docs: [documento(1, { situacao: 'encaminhadas', destinatarioId: coordenadorId, conferidoPorNome: null })],
    });
    await pagina.goto(`${endereco}#/inicio`);
    await clicar(cartao('Aguardando minha conferência (1): abrir a DOF'));
    await pagina.locator('.painel-previa iframe').waitFor();
    await clicar(pagina.getByRole('button', { name: 'Devolver ao autor', exact: true }));
    const dialogo = pagina.getByRole('dialog', { name: 'Devolver ao autor' });
    await dialogo.getByLabel('Motivo da devolução').fill('Rever os lançamentos de 2021.');
    await clicar(dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true }));
    await pagina.getByText('DOF devolvida ao autor para ajustes.', { exact: false }).waitFor();
    expect({ acoes, gravacoes }).toEqual({ acoes: 3, gravacoes: [`POST documentos/${docId(1)}/devolver`] });
    expect(estado.erros).toEqual([]);
  });

  it('emite uma fila de 10 DOFs em até 15 cliques, com 10 autorizações e 10 chaves distintas', async () => {
    const docs = Array.from({ length: 10 }, (_, i) => documento(i + 1));
    const estado = await simularRevisao(pagina, {
      papel: 'coordenador',
      docs,
      pendencias: { prontasParaEmitir: { DOF: 10, DTC: 0, unicoDocumentoId: null, tiposDtc: [] } },
    });
    await pagina.goto(`${endereco}#/inicio`);
    await clicar(cartao('Prontas para emitir (10): ver as DOFs'));
    await clicar(pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (10)', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Revisar e emitir selecionadas (10)', exact: true }));
    for (let i = 10; i >= 1; i--) {
      await pagina
        .getByRole('heading', { name: `DOF — Servidora Fictícia ${String(i).padStart(2, '0')}`, exact: true })
        .waitFor();
      await pagina.locator('.fila-emissao iframe').waitFor();
      await clicar(pagina.getByRole('button', { name: 'Revisei e autorizo: emitir', exact: true }));
    }
    await pagina
      .getByRole('region', { name: 'Resumo da fila', exact: true })
      .getByText('Emitidas: 10 · Puladas: 0 · Devolvidas: 0 · Não emitidas: 0', { exact: true })
      .waitFor();
    expect(acoes).toBeLessThanOrEqual(15);
    expect(acoes).toBe(13);
    expect(estado.emissoes).toHaveLength(10);
    expect(new Set(estado.emissoes.map((e) => e.chave)).size).toBe(10);
    expect(gravacoes.filter((g) => g.endsWith('/emitir'))).toHaveLength(10);
    expect(estado.erros).toEqual([]);
  });
});
