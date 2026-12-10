// Busca de servidor pela tela (spec 001): DOF "a partir da última emitida" pela cópia da emissão. Dados
// exclusivamente sintéticos.
import type { Page } from 'playwright';
import { beforeEach, describe, expect, it } from 'vitest';
import { buscarServidor, pessoas, prepararBuscaServidor } from './apoio/busca-servidor-simulada.js';
import { usarPreviaWeb } from './apoio/previa-web.js';

describe('busca de servidor por CPF, matrícula e nome com API fictícia', () => {
  const previa = usarPreviaWeb();
  const tela = prepararBuscaServidor(previa);
  let pagina: Page;
  beforeEach(() => ({ pagina } = tela));
  const buscar = (campo: ReturnType<Page['getByRole']>, termo: string) => buscarServidor(pagina, campo, termo);

  it('cria a DOF "a partir da última emitida" do vínculo pela cópia da emissão (POST /documentos/:id/copia)', async () => {
    const ultima = 'dddddddd-0000-4000-8000-000000000003';
    const antiga = 'dddddddd-0000-4000-8000-000000000001';
    const emissaoUltima = 'eeeeeeee-0000-4000-8000-000000000003';
    const novo = 'ffffffff-0000-4000-8000-000000000001';
    const copias: Array<{ caminho: string; corpo: unknown }> = [];
    const item = (
      id: string,
      tipo: string,
      situacao: string,
      atualizadoEm: string,
      numero: string | null,
      emissaoId: string | null,
    ) => ({
      id,
      vinculoId: pessoas[0],
      matricula: '15-1',
      numeroVinculo: 1,
      tipo,
      situacao,
      atualizadoEm,
      numero,
      emissaoId,
      abrivel: true,
      falhaPdf: null,
    });
    await pagina.route(
      (url) => url.pathname === `/api/v1/servidores/${pessoas[0]}/documentos`,
      (rota) =>
        rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            itens: [
              item(
                antiga,
                'DOF',
                'emitido',
                '2025-03-01T12:00:00.000Z',
                'N° 1/2025',
                'eeeeeeee-0000-4000-8000-000000000001',
              ),
              item(
                'dddddddd-0000-4000-8000-000000000002',
                'DTC_IPAM',
                'emitido',
                '2026-05-01T12:00:00.000Z',
                'N° 9/2026',
                'eeeeeeee-0000-4000-8000-000000000002',
              ),
              item(ultima, 'DOF', 'emitido', '2026-02-01T12:00:00.000Z', 'N° 3/2026', emissaoUltima),
              item(
                'dddddddd-0000-4000-8000-000000000004',
                'DOF',
                'cancelado',
                '2026-06-01T12:00:00.000Z',
                'N° 4/2026',
                'eeeeeeee-0000-4000-8000-000000000004',
              ),
            ],
            proximoCursor: null,
          }),
        }),
    );
    await pagina.route(
      (url) => url.pathname.endsWith('/copia'),
      (rota) => {
        copias.push({ caminho: new URL(rota.request().url()).pathname, corpo: rota.request().postDataJSON() });
        return rota.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ documentoId: novo, revisao: 1, origemEmissaoId: emissaoUltima }),
        });
      },
    );
    // O rascunho criado abre pelo endereço próprio; a leitura dele fica pendente (fora do escopo deste teste).
    await pagina.route(
      (url) => url.pathname === `/api/v1/documentos/${novo}`,
      () => new Promise<void>(() => undefined),
    );
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    await pagina
      .locator('.faixa-ficha')
      .getByRole('button', { name: 'Nova DOF a partir da última emitida', exact: true })
      .click();
    const dialogo = pagina.getByRole('dialog', { name: 'Copiar como rascunho' });
    await dialogo.waitFor();
    expect(await dialogo.innerText()).toContain('N° 3/2026');
    expect(copias).toHaveLength(0);
    await dialogo.getByRole('button', { name: 'Criar rascunho', exact: true }).click();
    await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/dofs/${novo}`);
    expect(copias).toEqual([{ caminho: `/api/v1/documentos/${ultima}/copia`, corpo: { confirmar: true } }]);
    await pagina.getByText('Cópia de N° 3/2026: rascunho novo criado a partir da emissão.', { exact: false }).waitFor();
  });
});
