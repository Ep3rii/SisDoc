import os from 'node:os';
import path from 'node:path';
import {
  atualizarUsuarioSchema,
  criarUsuarioSchema,
  perfilPermiteAcao,
  type AtualizarUsuario,
  type CriarUsuario,
  type UsuarioAdministrativo,
} from '@sisdoc/contratos';
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { descricaoPerfil } from '../apps/web/src/administracao/perfis.js';

const csrf = 'a'.repeat(43);
const usuarioInicial: UsuarioAdministrativo = {
  id: '11111111-1111-4111-8111-111111111111',
  matricula: 'FICTICIO-01',
  nome: 'Usuário fictício',
  email: null,
  papel: 'analista',
  ativo: true,
  trocaSenhaObrigatoria: true,
};

describe('administração de usuários com API fictícia', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;
  let pagina: Page;
  let usuarios: UsuarioAdministrativo[];
  let falha: boolean;
  let pedido: CriarUsuario | null;
  let erros: string[];
  let alteracoes: AtualizarUsuario[];
  let redefinicoes: string[];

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
  beforeEach(async () => {
    pagina = await navegador.newPage({ viewport: { width: 1366, height: 900 } });
    usuarios = [usuarioInicial];
    falha = false;
    pedido = null;
    erros = [];
    alteracoes = [];
    redefinicoes = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    await pagina.route('**/api/v1/**', async (rota) => {
      const req = rota.request();
      const url = new URL(req.url());
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = {
          usuario: {
            id: '22222222-2222-4222-8222-222222222222',
            matricula: 'ADMIN-FICTICIO',
            nome: 'Administrador fictício',
            papel: 'admin',
            trocaSenhaObrigatoria: false,
          },
          csrf,
        };
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = {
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
      } else if (url.pathname === '/api/v1/admin/usuarios' && req.method() === 'GET') {
        resposta = { itens: usuarios, proximoCursor: null };
      } else if (url.pathname === '/api/v1/admin/usuarios' && req.method() === 'POST') {
        expect(req.headers()['x-csrf-token']).toBe(csrf);
        pedido = criarUsuarioSchema.parse(req.postDataJSON());
        if (falha)
          return rota.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ detail: 'Já existe um usuário com essa matrícula.' }),
          });
        const { senha: _senha, ...dados } = pedido;
        const usuario: UsuarioAdministrativo = {
          ...dados,
          email: dados.email ?? null,
          id: '33333333-3333-4333-8333-333333333333',
          ativo: true,
          trocaSenhaObrigatoria: true,
        };
        usuarios.push(usuario);
        resposta = usuario;
      } else if (url.pathname === `/api/v1/admin/usuarios/${usuarioInicial.id}` && req.method() === 'PATCH') {
        const dados = atualizarUsuarioSchema.parse(req.postDataJSON());
        alteracoes.push(dados);
        usuarios = [{ ...usuarios[0], ...dados }];
        resposta = usuarios[0];
      } else if (
        url.pathname === `/api/v1/admin/usuarios/${usuarioInicial.id}/redefinir-senha` &&
        req.method() === 'POST'
      ) {
        redefinicoes.push(String((req.postDataJSON() as { senha: string }).senha));
        resposta = { redefinida: true };
      } else {
        erros.push(`${req.method()} ${url.pathname}`);
        return rota.fulfill({
          status: 404,
          contentType: 'application/json',
          body: '{"detail":"Rota fictícia ausente"}',
        });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    await pagina.goto(`${endereco}#/admin/usuarios`);
    await pagina.getByRole('heading', { name: 'Usuários cadastrados', exact: true }).waitFor();
    await pagina.getByRole('button', { name: 'Editar Usuário fictício' }).waitFor();
  });
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(erros).toEqual([]);
  });

  // Fatia 6 (T111; FR-001): a área Administração tem endereço próprio e sobrevive ao F5.
  it('mantém Usuários no F5, com título próprio e a seção marcada', async () => {
    expect(new URL(pagina.url()).hash).toBe('#/admin/usuarios');
    expect(await pagina.title()).toBe('Usuários · SisDoc');
    await pagina.reload();
    await pagina.getByRole('heading', { name: 'Usuários cadastrados', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/admin/usuarios');
    const secoes = pagina.getByRole('navigation', { name: 'Seções da Administração', exact: true });
    expect(await secoes.getByRole('button').allTextContents()).toEqual(['Usuários', 'Auditoria']);
    expect(await secoes.getByRole('button', { name: 'Usuários', exact: true }).getAttribute('aria-current')).toBe(
      'page',
    );
    // O endereço antigo continua funcionando e vira o novo.
    await pagina.goto(`${endereco}#/administracao/usuarios`);
    await expect.poll(() => new URL(pagina.url()).hash).toBe('#/admin/usuarios');
    await pagina.getByRole('heading', { name: 'Usuários cadastrados', exact: true }).waitFor();
  });

  it('mostra lista primeiro e abre formulário acessível em duas colunas até 640px', async () => {
    expect(await pagina.getByLabel('Senha inicial', { exact: true }).count()).toBe(0);
    expect(await pagina.getByRole('dialog').count()).toBe(0);
    // Fatia 4 (FR-028): a edição abre num diálogo, que fecha por Esc antes de abrir o de novo usuário.
    await pagina.getByRole('button', { name: 'Editar Usuário fictício' }).click();
    await pagina.getByRole('dialog', { name: 'Editar Usuário fictício', exact: true }).waitFor();
    await pagina.keyboard.press('Escape');
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
    await pagina.getByRole('button', { name: 'Novo usuário', exact: true }).click();
    const modal = pagina.getByRole('dialog', { name: 'Novo usuário', exact: true });
    await modal.waitFor();
    expect(await modal.getByLabel('Matrícula', { exact: true }).evaluate((el) => el === document.activeElement)).toBe(
      true,
    );
    expect(await modal.getByRole('checkbox', { name: 'Exigir troca de senha no primeiro acesso' }).isChecked()).toBe(
      true,
    );
    expect(await modal.getByRole('checkbox', { name: 'Exigir troca de senha no primeiro acesso' }).isDisabled()).toBe(
      true,
    );
    expect(await modal.locator('#regras-senha-inicial').textContent()).toContain('Entre 10 e 1024 caracteres');
    expect(await modal.locator('#regras-senha-inicial').textContent()).toContain('lista local de senhas comuns');
    expect(await modal.getByLabel('Senha inicial', { exact: true }).getAttribute('aria-describedby')).toBe(
      'regras-senha-inicial',
    );
    for (const largura of [1366, 768, 390]) {
      await pagina.setViewportSize({ width: largura, height: 900 });
      const caixa = await modal.boundingBox();
      if (!caixa) throw new Error('Modal não visível.');
      expect(caixa.width).toBeLessThanOrEqual(640);
      expect(caixa.x).toBeGreaterThanOrEqual(0);
      expect(caixa.x + caixa.width).toBeLessThanOrEqual(largura);
      const colunas = await modal
        .locator('.formulario-usuario')
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      expect(colunas).toBe(largura <= 600 ? 1 : 2);
      expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(largura);
      await pagina.screenshot({ path: path.join(os.tmpdir(), `sisdoc-usuarios-${largura}.png`), fullPage: true });
    }
    await pagina.keyboard.press('Escape');
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
    expect(
      await pagina
        .getByRole('button', { name: 'Novo usuário', exact: true })
        .evaluate((el) => el === document.activeElement),
    ).toBe(true);
  });

  async function preencher() {
    await pagina.getByRole('button', { name: 'Novo usuário', exact: true }).click();
    const modal = pagina.getByRole('dialog', { name: 'Novo usuário', exact: true });
    await modal.getByLabel('Matrícula', { exact: true }).fill('NOVO-FICTICIO');
    await modal.getByLabel('Nome', { exact: true }).fill('Novo usuário fictício');
    await modal.getByLabel('Senha inicial', { exact: true }).fill('SenhaFicticiaLonga!12345');
    return modal;
  }

  it('preserva dados em falha e exige confirmação para descartar cadastro por Escape', async () => {
    const modal = await preencher();
    falha = true;
    await modal.getByRole('button', { name: 'Criar usuário', exact: true }).click();
    await modal.getByRole('alert').getByText('Já existe um usuário com essa matrícula.').waitFor();
    expect(await modal.getByLabel('Senha inicial', { exact: true }).inputValue()).toBe('SenhaFicticiaLonga!12345');
    pagina.once('dialog', (dialogo) => void dialogo.dismiss());
    await pagina.keyboard.press('Escape');
    expect(await modal.isVisible()).toBe(true);
    expect(await modal.getByLabel('Matrícula', { exact: true }).inputValue()).toBe('NOVO-FICTICIO');
    pagina.once('dialog', (dialogo) => void dialogo.accept());
    await modal.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
    await pagina.getByRole('button', { name: 'Novo usuário', exact: true }).click();
    expect(await modal.getByLabel('Senha inicial', { exact: true }).inputValue()).toBe('');
  });

  it('cria com contrato atual, fecha modal e atualiza lista sem persistir senha no navegador', async () => {
    const modal = await preencher();
    await modal.getByLabel('Perfil', { exact: true }).selectOption('coordenador');
    await modal.getByRole('button', { name: 'Criar usuário', exact: true }).click();
    await pagina.getByRole('button', { name: 'Editar Novo usuário fictício' }).waitFor();
    expect(pedido).toEqual({
      matricula: 'NOVO-FICTICIO',
      nome: 'Novo usuário fictício',
      email: null,
      papel: 'coordenador',
      senha: 'SenhaFicticiaLonga!12345',
    });
    expect(await pagina.getByRole('dialog').count()).toBe(0);
    expect(await pagina.getByText('Há alterações não salvas.', { exact: true }).count()).toBe(0);
    expect(await pagina.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    await pagina.getByRole('button', { name: 'Novo usuário', exact: true }).click();
    expect(await modal.getByLabel('Senha inicial', { exact: true }).inputValue()).toBe('');
    await pagina.keyboard.press('Escape');
  });

  // Fatia 4 (T077; US8 cena 1; FR-028): criar, editar e redefinir senha em diálogos; descrição dos perfis tirada da matriz.
  const DESCRICOES = {
    analista:
      'Consulta servidores; prepara DOF e DTC; confere os próprios documentos; encaminha ao coordenador quando quer revisão; emite os próprios documentos.',
    coordenador: 'Também recebe encaminhamentos, confere, devolve com motivo e emite; vê as emissões de todos.',
    admin:
      'Consulta documentos; cuida de dados, usuários e auditoria; cancela e exclui emissões; não prepara, não confere e não emite.',
  } as const;

  it('descreve cada perfil com o texto tirado da matriz de permissões (data-model §3)', async () => {
    for (const [papel, texto] of Object.entries(DESCRICOES)) {
      expect(descricaoPerfil(papel as keyof typeof DESCRICOES)).toBe(texto);
    }
    // A frase acompanha a matriz: sem "emitir", o analista deixa de "emitir os próprios documentos".
    const semEmitir = (papel: keyof typeof DESCRICOES, acao: Parameters<typeof perfilPermiteAcao>[1]) =>
      acao === 'emitir' ? false : perfilPermiteAcao(papel, acao);
    expect(descricaoPerfil('analista', semEmitir)).not.toContain('emite');
    await pagina.getByRole('button', { name: 'Novo usuário', exact: true }).click();
    const modal = pagina.getByRole('dialog', { name: 'Novo usuário', exact: true });
    for (const [papel, texto] of Object.entries(DESCRICOES)) {
      await modal.getByLabel('Perfil', { exact: true }).selectOption(papel);
      const descricao = await modal.getByLabel('Perfil', { exact: true }).getAttribute('aria-describedby');
      expect(descricao).toBeTruthy();
      expect(await modal.locator(`[id="${descricao}"]`).innerText()).toBe(texto);
    }
    await pagina.keyboard.press('Escape');
  });

  it('mostra as etiquetas "Inativo" e "Troca de senha pendente" e edita em diálogo com a matrícula só para leitura', async () => {
    usuarios = [{ ...usuarioInicial, ativo: false }];
    await pagina.getByRole('button', { name: 'Atualizar lista', exact: true }).click();
    const linha = pagina.getByRole('row').filter({ hasText: 'FICTICIO-01' });
    await linha.locator('.etiqueta', { hasText: 'Inativo' }).waitFor();
    expect(await linha.locator('.etiqueta', { hasText: 'Troca de senha pendente' }).count()).toBe(1);
    const editar = pagina.getByRole('button', { name: 'Editar Usuário fictício' });
    await editar.click();
    const modal = pagina.getByRole('dialog', { name: 'Editar Usuário fictício', exact: true });
    await modal.waitFor();
    const campoMatricula = modal.getByLabel('Matrícula', { exact: true });
    expect(await campoMatricula.inputValue()).toBe('FICTICIO-01');
    expect(await campoMatricula.getAttribute('readonly')).not.toBeNull();
    expect(await modal.locator('.matricula-destaque').count()).toBe(1);
    const descricao = await modal.getByLabel('Perfil', { exact: true }).getAttribute('aria-describedby');
    expect(await modal.locator(`[id="${descricao}"]`).innerText()).toBe(DESCRICOES.analista);
    await modal.getByLabel('Nome', { exact: true }).fill('Usuário fictício alterado');
    await modal.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    await expect.poll(() => alteracoes.length).toBe(1);
    expect(alteracoes[0]).toMatchObject({ nome: 'Usuário fictício alterado', ativo: false });
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
  });

  it('pede confirmação no diálogo único para desativar e redefine a senha em diálogo próprio', async () => {
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    await pagina.getByRole('button', { name: 'Editar Usuário fictício' }).click();
    const modal = pagina.getByRole('dialog', { name: 'Editar Usuário fictício', exact: true });
    await modal.getByRole('checkbox', { name: 'Usuário ativo' }).uncheck();
    await modal.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    const confirmar = pagina.locator('dialog[data-dialogo="confirmacao"]');
    await confirmar.waitFor();
    expect(await confirmar.getAttribute('aria-labelledby')).toBeTruthy();
    expect(await pagina.getByRole('dialog', { name: 'Desativar usuário', exact: true }).count()).toBe(1);
    const resumo = await confirmar.innerText();
    for (const trecho of ['Usuário fictício', 'FICTICIO-01', 'Analista']) expect(resumo).toContain(trecho);
    await pagina.keyboard.press('Escape');
    await expect.poll(() => confirmar.count()).toBe(0);
    expect(alteracoes).toEqual([]);
    await modal.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    await confirmar.getByRole('button', { name: 'Desativar', exact: true }).click();
    await expect.poll(() => alteracoes.length).toBe(1);
    expect(alteracoes[0].ativo).toBe(false);
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
    // A lista é relida e o botão "Editar" que abriu o diálogo sai da tela: o foco vai ao título da lista (WCAG 2.4.3).
    const titulo = pagina.getByRole('heading', { name: 'Usuários cadastrados', exact: true });
    await expect.poll(() => titulo.evaluate((elemento) => elemento === document.activeElement)).toBe(true);

    await pagina.getByRole('button', { name: 'Redefinir senha de Usuário fictício', exact: true }).click();
    const senha = pagina.getByRole('dialog', { name: 'Redefinir senha de Usuário fictício', exact: true });
    await senha.waitFor();
    await senha.getByLabel('Nova senha', { exact: true }).fill('NovaSenhaFicticia!123');
    await senha.getByLabel('Confirme a nova senha', { exact: true }).fill('NovaSenhaFicticia!123');
    await senha.getByRole('button', { name: 'Redefinir senha', exact: true }).click();
    await expect.poll(() => redefinicoes).toEqual(['NovaSenhaFicticia!123']);
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
    await expect.poll(() => titulo.evaluate((elemento) => elemento === document.activeElement)).toBe(true);
    expect(nativos).toEqual([]);
  });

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

describe('campos de senha do acesso aceitam colar e informam o autocompletar correto', () => {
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

  /** Dispara colar, soltar, copiar e recortar no campo e devolve quais eventos a tela bloqueou. */
  async function bloqueios(pagina: Page, rotulo: string) {
    return pagina.getByLabel(rotulo, { exact: true }).evaluate((campo) =>
      Object.fromEntries(
        ['paste', 'drop', 'copy', 'cut'].map((tipo) => {
          const evento = new Event(tipo, { bubbles: true, cancelable: true });
          campo.dispatchEvent(evento);
          return [tipo, evento.defaultPrevented];
        }),
      ),
    );
  }

  for (const troca of [false, true]) {
    it(troca ? 'na troca obrigatória de senha' : 'no login', async () => {
      const pagina = await navegador.newPage({ viewport: { width: 1366, height: 900 } });
      const erros: string[] = [];
      pagina.on('pageerror', (erro) => erros.push(erro.message));
      await pagina.route('**/api/v1/**', async (rota) => {
        const url = new URL(rota.request().url());
        if (url.pathname === '/api/v1/auth/me' && !troca) {
          return rota.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"Sessão ausente"}' });
        }
        if (url.pathname === '/api/v1/auth/me') {
          return rota.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              usuario: {
                id: '22222222-2222-4222-8222-222222222222',
                matricula: 'FICTICIO-02',
                nome: 'Usuário fictício',
                papel: 'analista',
                trocaSenhaObrigatoria: true,
              },
              csrf,
            }),
          });
        }
        erros.push(`${rota.request().method()} ${url.pathname}`);
        return rota.fulfill({
          status: 404,
          contentType: 'application/json',
          body: '{"detail":"Rota fictícia ausente"}',
        });
      });
      try {
        await pagina.goto(endereco);
        const campos = troca
          ? ([
              ['Senha atual', 'current-password'],
              ['Nova senha', 'new-password'],
              ['Confirme a nova senha', 'new-password'],
            ] as const)
          : ([['Senha', 'current-password']] as const);
        await pagina.getByLabel(campos[0][0], { exact: true }).waitFor();
        for (const [rotulo, autocompletar] of campos) {
          expect(await pagina.getByLabel(rotulo, { exact: true }).getAttribute('autocomplete')).toBe(autocompletar);
          expect(await bloqueios(pagina, rotulo)).toEqual({ paste: false, drop: false, copy: true, cut: true });
        }
        expect(erros).toEqual([]);
      } finally {
        await pagina.close({ runBeforeUnload: false });
      }
    });
  }
});
