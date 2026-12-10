import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { abrirAdministracao, prepararNavegadorWebEstatica, simular } from './apoio/navegador-web-estatica.js';

const web = prepararNavegadorWebEstatica();

it('mantém as abas da importação utilizáveis em 375 px sem overflow da página', async () => {
  const page = await web.navegador.newPage({ viewport: { width: 375, height: 812 } });
  try {
    await simular(page, 'admin');
    await page.goto(web.origem);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await abrirAdministracao(page, 'Importar planilhas');
    for (const titulo of ['Importar', 'Importações realizadas']) {
      await page.getByRole('tab', { name: titulo, exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const caixa = await page.getByRole('tab', { name: titulo, exact: true }).boundingBox();
      expect(caixa?.height).toBeGreaterThanOrEqual(44);
    }
  } finally {
    await page.close();
  }
});

it('valida e grava um pacote ZIP com a validação do mesmo arquivo', async () => {
  const page = await web.navegador.newPage();
  const hash = 'b'.repeat(64);
  const pedidos: URLSearchParams[] = [];
  const buffer = Buffer.from('PK\u0003\u0004pacote-ficticio');
  const relatorio = (gravar: boolean) => ({
    canal: 'arquivo',
    modo: 'incremental',
    hashPacote: hash,
    podeGravar: true,
    ocorrenciasOmitidas: 0,
    contagens: { pessoa: { linhas: 2, incluir: 1, alterar: 0, inalteradas: 0, rejeitadas: 1, divergentes: 0 } },
    ocorrencias: [
      {
        tabela: 'pessoa',
        posicao: 3,
        tipo: 'rejeitada',
        motivo: 'cpf: Informe um CPF com dígitos verificadores válidos.',
      },
    ],
    cargaId: gravar ? randomUUID() : null,
  });
  try {
    await simular(page, 'admin');
    await page.route('**/api/v1/admin/cargas?**', async (rota) => {
      if (rota.request().method() === 'GET') {
        await rota.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ itens: [], proximoCursor: null }),
        });
        return;
      }
      const consulta = new URL(rota.request().url()).searchParams;
      pedidos.push(consulta);
      expect(rota.request().postDataBuffer()).toEqual(buffer);
      expect(rota.request().headers()['x-csrf-token']).toBe('A'.repeat(43));
      await rota.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(relatorio(consulta.get('modo') === 'gravar')),
      });
    });
    await page.goto(web.origem);
    await abrirAdministracao(page, 'Importar planilhas');
    await page
      .getByLabel('Arquivo CSV, XLSX ou ZIP', { exact: true })
      .setInputFiles({ name: 'pacote.zip', mimeType: 'application/zip', buffer });
    expect(await page.getByLabel(/^Planilha do arquivo/).count()).toBe(0);
    expect(await page.getByRole('button', { name: 'Gravar importação', exact: true }).isDisabled()).toBe(true);
    await page.getByRole('button', { name: 'Conferir arquivo', exact: true }).click();
    await page.getByRole('heading', { name: 'Conferência concluída — nada foi gravado' }).waitFor();
    await page.getByRole('cell', { name: 'cpf: Informe um CPF com dígitos verificadores válidos.' }).waitFor();
    await page.getByRole('button', { name: 'Gravar importação', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Gravar importação' })
      .getByRole('button', { name: 'Gravar importação', exact: true })
      .click();
    await page.getByRole('heading', { name: 'Importação gravada' }).waitFor();
    expect(pedidos.map((p) => [p.get('modo'), p.get('modoCarga'), p.get('validacao'), p.get('tabela')])).toEqual([
      ['validar', 'incremental', null, null],
      ['gravar', 'incremental', hash, null],
    ]);
    expect(await page.getByRole('button', { name: 'Gravar importação', exact: true }).isDisabled()).toBe(true);
  } finally {
    await page.close();
  }
});

it('envia um XLSX de uma tabela com a aba escolhida e a carga completa', async () => {
  const page = await web.navegador.newPage();
  const pedidos: URLSearchParams[] = [];
  try {
    await simular(page, 'admin');
    const { escreverXlsx } = await import('../apps/api/dist/importacao/planilhas.js');
    const buffer = escreverXlsx([
      ['cpf', 'nome', 'data_nascimento'],
      [cpfSintetico(), 'PESSOA FICTICIA', '1980-01-01'],
    ]);
    await page.route('**/api/v1/admin/cargas/abas', (rota) =>
      rota.fulfill({ contentType: 'application/json', body: JSON.stringify(['Dados fictícios', 'Outra']) }),
    );
    await page.route('**/api/v1/admin/cargas?**', async (rota) => {
      if (rota.request().method() === 'GET') {
        await rota.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ itens: [], proximoCursor: null }),
        });
        return;
      }
      pedidos.push(new URL(rota.request().url()).searchParams);
      await rota.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          canal: 'arquivo',
          modo: 'completa',
          hashPacote: 'c'.repeat(64),
          podeGravar: false,
          ocorrenciasOmitidas: 0,
          ocorrencias: [],
          contagens: { pessoa: { linhas: 1, incluir: 0, alterar: 0, inalteradas: 1, rejeitadas: 0, divergentes: 0 } },
          cargaId: null,
        }),
      });
    });
    await page.goto(web.origem);
    await abrirAdministracao(page, 'Importar planilhas');
    await page.getByLabel('Arquivo CSV, XLSX ou ZIP', { exact: true }).setInputFiles({
      name: 'pessoas.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer,
    });
    await page.getByLabel(/^Planilha do arquivo/).selectOption('pessoa');
    await page.getByRole('button', { name: 'Consultar abas do arquivo' }).click();
    await page.getByLabel('Aba a importar').selectOption('Outra');
    await page.getByLabel(/^Conferir ausências/).check();
    await page.getByRole('button', { name: 'Conferir arquivo', exact: true }).click();
    await page.getByText('Nada a incluir ou alterar: o cadastro já está igual a este arquivo.').waitFor();
    expect(await page.getByRole('button', { name: 'Gravar importação', exact: true }).isDisabled()).toBe(true);
    expect([...pedidos[0].entries()]).toEqual([
      ['modo', 'validar'],
      ['modoCarga', 'completa'],
      ['tabela', 'pessoa'],
      ['aba', 'Outra'],
    ]);
  } finally {
    await page.close();
  }
});

it('lista as cargas e desfaz uma carga mediante confirmação', async () => {
  const page = await web.navegador.newPage();
  const cargaId = randomUUID();
  let desfeita = false;
  try {
    await simular(page, 'admin');
    await page.route('**/api/v1/admin/cargas?**', (rota) =>
      rota.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          itens: [
            {
              id: cargaId,
              canal: 'arquivo',
              modo: 'incremental',
              situacao: desfeita ? 'desfeita' : 'gravada',
              usuario: 'Operador fictício',
              iniciadaEm: '2026-11-25T12:00:00.000Z',
              concluidaEm: '2026-11-25T12:00:01.000Z',
              desfeitaEm: desfeita ? '2026-11-25T13:00:00.000Z' : null,
              contagens: {},
              podeDesfazer: !desfeita,
            },
          ],
          proximoCursor: null,
        }),
      }),
    );
    await page.route(`**/api/v1/admin/cargas/${cargaId}/ocorrencias`, (rota) =>
      rota.fulfill({
        contentType: 'application/json',
        body: JSON.stringify([
          {
            tabela: 'vinculo',
            posicao: 4,
            tipo: 'rejeitada',
            motivo: 'A matrícula do vínculo não existe ou foi rejeitada.',
          },
        ]),
      }),
    );
    await page.route(`**/api/v1/admin/cargas/${cargaId}/desfazer`, async (rota) => {
      expect(rota.request().method()).toBe('POST');
      desfeita = true;
      await rota.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ cargaId, removidos: 3, restaurados: 0 }),
      });
    });
    await page.goto(web.origem);
    await abrirAdministracao(page, 'Importar planilhas');
    await page.getByRole('tab', { name: 'Importações realizadas', exact: true }).click();
    await page.getByRole('cell', { name: 'Gravada', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Ocorrências', exact: true }).click();
    await page.getByRole('cell', { name: 'A matrícula do vínculo não existe ou foi rejeitada.' }).waitFor();
    await page.getByRole('button', { name: 'Desfazer', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Desfazer importação' })
      .getByRole('button', { name: 'Desfazer importação', exact: true })
      .click();
    await page.getByRole('cell', { name: /^Desfeita em/ }).waitFor();
    expect(desfeita).toBe(true);
    expect(await page.getByRole('button', { name: 'Desfazer', exact: true }).count()).toBe(0);
  } finally {
    await page.close();
  }
});
