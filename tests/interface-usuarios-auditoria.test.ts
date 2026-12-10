// Auditoria da Administração (filtros no servidor, exportação e resposta atrasada) com API fictícia.
import type { Page } from 'playwright';
import { beforeEach, describe, expect, it } from 'vitest';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { prepararAdministracaoUsuarios } from './apoio/usuarios-simulados.js';

describe('administração de usuários com API fictícia', () => {
  const previa = usarPreviaWeb();
  const tela = prepararAdministracaoUsuarios(previa);
  let pagina: Page;
  beforeEach(() => ({ pagina } = tela));

  // Fatia 9 (T142; US8 cena 2; FR-029; contracts/auditoria.md): filtros no servidor com o período sempre enviado, a ação
  // em frase com nome e matrícula, o aviso do limite do filtro por documento e a exportação em CSV.
  it('filtra a auditoria no servidor, mostra a ação em frase com nome e matrícula e exporta CSV', async () => {
    const consultas: Array<Record<string, string>> = [];
    const exportacoes: Array<Record<string, string>> = [];
    const evento = (id: number, frase: string, alvo: { tipo: string; rotulo: string | null } | null) => ({
      id: String(id),
      em: '2026-11-20T13:05:00.000Z',
      acao: 'dof_conferida',
      frase,
      entidade: 'documento',
      entidadeId: null,
      usuarioId: '55555555-5555-4555-8555-555555555555',
      usuarioNome: 'Coordenadora fictícia',
      usuarioMatricula: 'COORD-01',
      alvo,
    });
    await pagina.route(
      (url) => url.pathname === '/api/v1/admin/auditoria',
      async (rota) => {
        consultas.push(Object.fromEntries(new URL(rota.request().url()).searchParams));
        await rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            itens: [
              evento(12, 'Conferiu a DOF N° 12P/2026', { tipo: 'documento', rotulo: 'DOF N° 12P/2026' }),
              evento(11, 'Entrou no sistema', null),
            ],
            proximoCursor: null,
          }),
        });
      },
    );
    await pagina.route(
      (url) => url.pathname === '/api/v1/admin/auditoria/exportacao',
      async (rota) => {
        exportacoes.push(Object.fromEntries(new URL(rota.request().url()).searchParams));
        await rota.fulfill({
          status: 200,
          contentType: 'text/csv; charset=utf-8',
          body: '﻿Data;Usuário;Matrícula do usuário;Ação;Alvo\r\n',
          headers: { 'Content-Disposition': 'attachment; filename="auditoria-20261120-130500.csv"' },
        });
      },
    );
    await pagina
      .getByRole('navigation', { name: 'Seções da Administração', exact: true })
      .getByRole('button', { name: 'Auditoria', exact: true })
      .click();
    await pagina.getByRole('heading', { name: 'Auditoria', exact: true }).waitFor();
    await expect.poll(() => consultas.length, { timeout: 10000 }).toBe(1);
    // O período vai sempre: por padrão, os últimos 7 dias (hoje incluído) no fuso de São Paulo.
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    expect(consultas[0].ate).toBe(hoje);
    expect(consultas[0].de).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((Date.parse(consultas[0].ate) - Date.parse(consultas[0].de)) / 86400000).toBe(6);
    const tabela = pagina.getByRole('region', { name: 'Eventos de auditoria', exact: true });
    await tabela.getByRole('cell', { name: 'Conferiu a DOF N° 12P/2026', exact: true }).waitFor();
    expect(await tabela.locator('thead th').allInnerTexts()).toEqual(['Data e hora', 'Usuário', 'Ação', 'Alvo']);
    const primeira = await tabela.locator('tbody tr').first().innerText();
    for (const trecho of [
      '20/11/2026',
      'Coordenadora fictícia',
      'COORD-01',
      'Conferiu a DOF N° 12P/2026',
      'DOF N° 12P/2026',
    ])
      expect(primeira).toContain(trecho);
    expect(primeira).not.toContain('dof_conferida');
    // Filtros: usuário, ação, documento e matrícula do servidor; o aviso do limite do filtro por documento.
    await pagina.getByLabel('De', { exact: true }).fill('2026-11-01');
    await pagina.getByLabel('Até', { exact: true }).fill('2026-11-30');
    await pagina.getByLabel('Usuário (matrícula)', { exact: true }).fill('COORD-01');
    await pagina.getByLabel('Ação', { exact: true }).selectOption('dof_conferida');
    await pagina.getByLabel('Documento (número)', { exact: true }).fill('N° 12P/2026');
    await pagina.getByLabel('Matrícula do servidor', { exact: true }).fill('15-1');
    await pagina.getByText('O filtro por documento não acha eventos gravados sem servidor', { exact: false }).waitFor();
    await pagina.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await expect.poll(() => consultas.length, { timeout: 10000 }).toBe(2);
    expect(consultas[1]).toEqual({
      de: '2026-11-01',
      ate: '2026-11-30',
      usuario: 'COORD-01',
      acao: 'dof_conferida',
      documento: 'N° 12P/2026',
      matricula: '15-1',
    });
    // Usuário e matrícula ficam só na memória; período, ação e documento vão ao endereço.
    const hash = decodeURIComponent(new URL(pagina.url()).hash).replace(/\+/g, ' ');
    expect(hash).toBe('#/admin/auditoria?de=2026-11-01&ate=2026-11-30&acao=dof_conferida&documento=N° 12P/2026');
    expect(hash).not.toContain('COORD-01');
    expect(hash).not.toContain('15-1');
    // Exportar CSV com os mesmos filtros.
    const download = pagina.waitForEvent('download');
    await pagina.getByRole('button', { name: 'Exportar CSV', exact: true }).click();
    expect((await download).suggestedFilename()).toBe('auditoria-20261120-130500.csv');
    expect(exportacoes).toEqual([consultas[1]]);
    // Erro do servidor (período inválido) fica na tela, com a mensagem do contrato.
    await pagina.route(
      (url) => url.pathname === '/api/v1/admin/auditoria',
      (rota) =>
        rota.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            detail: 'Informe um período de até 92 dias ou filtre por usuário, matrícula ou documento.',
          }),
        }),
    );
    await pagina.getByLabel('Usuário (matrícula)', { exact: true }).fill('');
    await pagina.getByLabel('Documento (número)', { exact: true }).fill('');
    await pagina.getByLabel('Matrícula do servidor', { exact: true }).fill('');
    await pagina.getByLabel('De', { exact: true }).fill('2025-01-01');
    await pagina.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await pagina.getByRole('alert').getByText('Informe um período de até 92 dias', { exact: false }).waitFor();
  });

  // Lição 1: a consulta anterior que responde tarde não sobrescreve a tabela da consulta nova.
  it('resposta atrasada de um filtro anterior da auditoria não sobrescreve a tabela do filtro novo', async () => {
    let liberar: (() => void) | null = null;
    const evento = (frase: string) => ({
      id: '1',
      em: '2026-11-20T13:05:00.000Z',
      acao: 'login',
      frase,
      entidade: 'autenticacao',
      entidadeId: null,
      usuarioId: '55555555-5555-4555-8555-555555555555',
      usuarioNome: 'Coordenadora fictícia',
      usuarioMatricula: 'COORD-01',
      alvo: null,
    });
    await pagina.route(
      (url) => url.pathname === '/api/v1/admin/auditoria',
      async (rota) => {
        const usuario = new URL(rota.request().url()).searchParams.get('usuario');
        if (usuario === 'LENTO-01')
          await new Promise<void>((resolve) => {
            liberar = resolve;
          });
        await rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            itens: [
              evento(
                usuario === 'LENTO-01'
                  ? 'Frase da consulta antiga'
                  : usuario === 'NOVO-01'
                    ? 'Frase da consulta nova'
                    : 'Entrou no sistema',
              ),
            ],
            proximoCursor: null,
          }),
        });
      },
    );
    await pagina
      .getByRole('navigation', { name: 'Seções da Administração', exact: true })
      .getByRole('button', { name: 'Auditoria', exact: true })
      .click();
    const tabela = pagina.getByRole('region', { name: 'Eventos de auditoria', exact: true });
    await tabela.getByRole('cell', { name: 'Entrou no sistema', exact: true }).waitFor();
    const usuario = pagina.getByLabel('Usuário (matrícula)', { exact: true });
    await usuario.fill('LENTO-01');
    await pagina.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await expect.poll(() => liberar !== null, { timeout: 10000 }).toBe(true);
    await usuario.fill('NOVO-01');
    await pagina.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await tabela.getByRole('cell', { name: 'Frase da consulta nova', exact: true }).waitFor();
    const antiga = pagina.waitForResponse(
      (resposta) => new URL(resposta.url()).searchParams.get('usuario') === 'LENTO-01',
    );
    liberar!();
    await antiga;
    // Dá à tela a chance de aplicar a resposta antiga (o que não pode acontecer).
    await pagina.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));
    expect(await tabela.locator('tbody tr').allInnerTexts()).toHaveLength(1);
    expect(await tabela.innerText()).toContain('Frase da consulta nova');
    expect(await tabela.innerText()).not.toContain('Frase da consulta antiga');
  });
});
