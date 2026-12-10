// Busca de servidor pela tela (spec 001): documentos do servidor abertos pela ficha, PDF que falhou e
// documento pedido que não está na lista. Dados exclusivamente sintéticos.
import type { Page } from 'playwright';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buscarServidor,
  DOCUMENTO_NAO_ACHADO,
  pessoas,
  prepararBuscaServidor,
  type SimulacaoBusca,
} from './apoio/busca-servidor-simulada.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { documentoId as documentoDtcId, previaDtc } from './visual/fixtures';

describe('busca de servidor por CPF, matrícula e nome com API fictícia', () => {
  const previa = usarPreviaWeb();
  const tela = prepararBuscaServidor(previa);
  let pagina: Page;
  let sim: SimulacaoBusca;
  beforeEach(() => ({ pagina, sim } = tela));
  const buscar = (campo: ReturnType<Page['getByRole']>, termo: string) => buscarServidor(pagina, campo, termo);

  // Fatia 5 (T098; caso-limite "PDF que falhou"): as linhas de "Documentos deste servidor" abrem o documento;
  // a emissão abre com a situação do PDF pelo componente único.
  it('abre o documento pela linha de "Documentos deste servidor" e mostra "PDF falhou; nova tentativa automática"', async () => {
    const emitidoId = '66666666-6666-4666-8666-666666666666';
    const alheioId = '88888888-8888-4888-8888-888888888888';
    const emissaoId = '77777777-7777-4777-8777-777777777777';
    const vinculo = pessoas[0];
    const configuracao = {
      perfil: 'analista' as const,
      estado: 'dados' as const,
      viewport: { width: 1366, height: 900 },
      zoom: 1,
    };
    const previa = previaDtc(configuracao, 'DTC_INSS', false, false);
    await pagina.route(
      (url) => url.pathname === `/api/v1/servidores/${pessoas[0]}/documentos`,
      (rota) =>
        rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            itens: [
              {
                id: emitidoId,
                vinculoId: vinculo,
                matricula: '15-1',
                numeroVinculo: 1,
                tipo: 'DTC_IPAM',
                situacao: 'emitido',
                atualizadoEm: '2026-01-02T12:00:00.000Z',
                numero: 'N° 5/2026',
                emissaoId,
                abrivel: true,
                falhaPdf: 'nova_tentativa',
              },
              {
                id: documentoDtcId,
                vinculoId: vinculo,
                matricula: '15-1',
                numeroVinculo: 1,
                tipo: 'DTC_INSS',
                situacao: 'rascunho',
                atualizadoEm: '2026-01-03T12:00:00.000Z',
                numero: null,
                emissaoId: null,
                abrivel: true,
                falhaPdf: null,
              },
              // Rascunho de outro autor: a ficha o lista, mas a lista desta sessão não o mostra (abrivel = false).
              {
                id: alheioId,
                vinculoId: vinculo,
                matricula: '15-1',
                numeroVinculo: 1,
                tipo: 'DTC_COMISSIONADO',
                situacao: 'rascunho',
                atualizadoEm: '2026-01-04T12:00:00.000Z',
                numero: null,
                emissaoId: null,
                abrivel: false,
                falhaPdf: null,
              },
            ],
            proximoCursor: null,
          }),
        }),
    );
    await pagina.route(
      (url) => url.pathname === `/api/v1/emissoes/${emissaoId}`,
      (rota) =>
        rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            emissaoId,
            documentoId: emitidoId,
            tipo: 'DTC_IPAM',
            numero: 'N° 5/2026',
            emitidoEm: '2026-01-02T12:00:00.000Z',
            emitidoPorNome: 'Emitente fictício',
            status: 'emitido',
            canceladoEm: null,
            pdf: { status: 'falhou', tentativas: 1, erro: 'Erro fictício.', disponivel: false },
            autorNome: 'Analista fictício',
            conferencia: 'sem_conferencia',
            conferidoPorNome: null,
            conferidoEm: null,
          }),
        }),
    );
    const listas: URLSearchParams[] = [];
    await pagina.route(
      (url) => url.pathname === '/api/v1/documentos/lista',
      (rota) => {
        const consulta = new URL(rota.request().url()).searchParams;
        listas.push(consulta);
        const itens =
          consulta.get('grupo') === 'DTC' && consulta.get('aba') === 'rascunhos'
            ? [
                {
                  id: documentoDtcId,
                  pessoaId: pessoas[0],
                  vinculoId: vinculo,
                  tipo: 'DTC_INSS',
                  nome: previa.documento.nome,
                  matricula: previa.documento.matricula,
                  numeroVinculo: 1,
                  autorNome: 'Analista fictício',
                  situacao: 'rascunhos',
                  revisao: 1,
                  atualizadoEm: '2026-01-03T12:00:00.000Z',
                  somenteLeitura: false,
                  acoes: { editar: true, conferir: true, devolver: false, emitir: true, retirarEncaminhamento: false },
                  encaminhamento: null,
                  devolucao: null,
                  conferencia: null,
                  emissao: null,
                },
              ]
            : [];
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            itens,
            total: itens.length,
            totalPaginas: itens.length ? 1 : 0,
            pagina: 1,
            contagens: { rascunhos: itens.length, encaminhadas: 0, devolvidas: 0, conferidas: 0 },
          }),
        });
      },
    );
    await pagina.route(
      (url) => url.pathname === `/api/v1/dtc/${documentoDtcId}/previa`,
      (rota) =>
        rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(previa),
        }),
    );

    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    // Fatia 7: os documentos ficam na aba Documentos da ficha (FR-007).
    await pagina.getByRole('tab', { name: 'Documentos', exact: true }).click();
    const secao = pagina.getByRole('region', { name: 'Documentos deste servidor' });
    const emitida = secao.getByRole('row').filter({ hasText: 'N° 5/2026' });
    await emitida.waitFor();
    // A falha do PDF já aparece na coluna Situação, antes de abrir a linha (caso-limite: "em todos os lugares").
    expect(await emitida.getByRole('cell').nth(2).innerText()).toContain('PDF falhou; nova tentativa automática');
    // O que a sessão não abre pela lista não vira botão nem linha clicável, e o clique não tira da ficha.
    const alheia = secao.getByRole('row').filter({ hasText: 'Comissionado' });
    await alheia.waitFor();
    expect(await alheia.getByRole('button').count()).toBe(0);
    await alheia.getByRole('cell').nth(2).click();
    expect(await secao.isVisible()).toBe(true);
    expect(listas).toHaveLength(0);
    // A linha inteira abre o documento; o primeiro campo é um botão, para o teclado.
    await emitida.getByRole('cell').nth(2).click();
    const painel = secao.getByRole('region', { name: /Emissão N° 5\/2026/ });
    await painel.waitFor();
    await expect.poll(() => painel.innerText()).toContain('PDF falhou; nova tentativa automática');
    // Foco no painel que abriu e, ao fechar, de volta ao botão da linha (glossário da auditoria, §6 "Foco").
    await expect.poll(() => pagina.evaluate(() => document.activeElement?.textContent ?? '')).toBe('Emissão N° 5/2026');
    await painel.getByRole('button', { name: 'Fechar emissão', exact: true }).click();
    expect(await secao.getByRole('region', { name: /Emissão N° 5\/2026/ }).count()).toBe(0);
    await expect
      .poll(() => pagina.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''))
      .toBe('Abrir DTC IPAM N° 5/2026');
    // Pelo teclado: Enter no botão da linha reabre o painel, com o foco nele.
    await pagina.keyboard.press('Enter');
    await expect.poll(() => pagina.evaluate(() => document.activeElement?.textContent ?? '')).toBe('Emissão N° 5/2026');
    await painel.getByRole('button', { name: 'Fechar emissão', exact: true }).click();

    // O rascunho abre na lista do grupo, na aba da situação, com as ações que a lista dá ao item.
    await secao.getByRole('button', { name: /^Abrir DTC INSS/ }).click();
    await pagina.getByRole('heading', { name: `DTC INSS — ${previa.documento.nome}`, exact: true }).waitFor();
    // Fatia 6: o documento tem endereço próprio, só com o UUID dele (contracts/rotas-web.md §2).
    expect(new URL(pagina.url()).hash).toBe(`#/dtcs/${documentoDtcId}`);
    expect(await pagina.title()).toBe('DTC em rascunho · SisDoc');
    expect(listas.some((consulta) => consulta.get('grupo') === 'DTC' && consulta.get('aba') === 'rascunhos')).toBe(
      true,
    );
    expect(pagina.url()).not.toContain(pessoas[0]);
    // Voltar leva de volta à ficha (que volta a ler a ficha), Avançar reabre o documento.
    await pagina.goBack();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}&aba=documentos`);
    await pagina.getByRole('tab', { name: 'Documentos', exact: true, selected: true }).waitFor();
    await pagina.goForward();
    await pagina.getByRole('heading', { name: `DTC INSS — ${previa.documento.nome}`, exact: true }).waitFor();
    // F5 no documento: a lista do grupo é consultada para achar o item e as ações que ela dá.
    await pagina.reload();
    await pagina.getByRole('heading', { name: `DTC INSS — ${previa.documento.nome}`, exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/dtcs/${documentoDtcId}`);
  });

  // Fatia 5 (revisão): item que a ficha oferece abrir, mas que a lista não traz na página (mudou depois de a ficha
  // carregar): aviso neutro, sem a cor de sucesso e sem mandar paginar.
  it('avisa sem a cor de sucesso quando o documento pedido pela ficha não está na lista', async () => {
    const conferidoId = '55555555-5555-4555-8555-555555555555';
    await pagina.route(
      (url) => url.pathname === `/api/v1/servidores/${pessoas[0]}/documentos`,
      (rota) =>
        rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            itens: [
              {
                id: conferidoId,
                vinculoId: pessoas[0],
                matricula: '15-1',
                numeroVinculo: 1,
                tipo: 'DTC_IPAM',
                situacao: 'conferido',
                atualizadoEm: '2026-01-02T12:00:00.000Z',
                numero: null,
                emissaoId: null,
                abrivel: true,
                falhaPdf: null,
              },
            ],
            proximoCursor: null,
          }),
        }),
    );
    await pagina.route(
      (url) => url.pathname === '/api/v1/documentos/lista',
      (rota) =>
        rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            itens: [],
            total: 0,
            totalPaginas: 0,
            pagina: 1,
            contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 0 },
          }),
        }),
    );

    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    await pagina.getByRole('tab', { name: 'Documentos', exact: true }).click();
    await pagina
      .getByRole('region', { name: 'Documentos deste servidor' })
      .getByRole('button', { name: /^Abrir DTC IPAM/ })
      .click();
    const aviso = pagina.getByText(DOCUMENTO_NAO_ACHADO, { exact: true });
    await aviso.waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/dtcs/conferidas?tipo=DTC_IPAM');
    expect(await aviso.getAttribute('class')).toBe('aviso');
    expect(DOCUMENTO_NAO_ACHADO).not.toMatch(/paginação|ordenação/);
    expect(sim.erros).toEqual([]);
  });
});
