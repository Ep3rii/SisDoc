import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { cpfSintetico } from './apoio/dados-sinteticos.js';

let browser: Browser;
let servidor: http.Server;
let origem: string;
const pessoaId = randomUUID();
const vinculoId = randomUUID();
const situacao = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null, ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false };

beforeAll(async () => {
  const dist = path.resolve('apps', 'web', 'dist');
  servidor = http.createServer(async (req, res) => {
    const destino = path.resolve(dist, `.${new URL(req.url ?? '/', 'http://localhost').pathname === '/'
      ? `${path.sep}index.html` : new URL(req.url ?? '/', 'http://localhost').pathname.replace(/\//g, path.sep)}`);
    if (!destino.startsWith(`${dist}${path.sep}`)) { res.writeHead(403).end(); return; }
    try {
      const arquivo = await readFile(destino);
      res.setHeader('Content-Type', destino.endsWith('.js') ? 'text/javascript' : destino.endsWith('.css') ? 'text/css' : 'text/html');
      res.end(arquivo);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise<void>((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Servidor de interface indisponível.');
  origem = `http://127.0.0.1:${endereco.port}`;
  browser = await chromium.launch({ headless: true });
});
afterAll(async () => {
  if (browser) await browser.close();
  if (servidor) await new Promise<void>((resolve, reject) => servidor.close((erro) => erro ? reject(erro) : resolve()));
});

/**
 * As seções administrativas ficam dentro de "Dados" (importação e atualização automática) e de "Administração"
 * (usuários e auditoria), não no menu lateral (fatia 6, FR-003).
 */
async function abrirAdministracao(page: Page, secao: string) {
  const area = ['Importar planilhas', 'Atualização automática'].includes(secao) ? 'Dados' : 'Administração';
  await page.getByRole('navigation', { name: 'Navegação' }).getByRole('button', { name: area, exact: true }).click();
  await page.getByRole('navigation', { name: area === 'Dados' ? 'Seções de Dados' : 'Seções da Administração' })
    .getByRole('button', { name: new RegExp(`^${secao}`) }).click();
}

it.each(['Usuários', 'Auditoria', 'Documentos emitidos'] as const)('padroniza filtro e atualização em %s sem gravar dados', async (menu) => {
  const page = await browser.newPage();
  let leituras = 0;
  let escritas = 0;
  let marcador = '';
  const endpoint = menu === 'Usuários' ? 'admin/usuarios' : menu === 'Auditoria' ? 'admin/auditoria' : 'historico';
  try {
    await simular(page, 'admin');
    await page.route(`**/api/v1/${endpoint}**`, async (rota) => {
      if (rota.request().method() !== 'GET') escritas += 1;
      leituras += 1;
      const itens = ['ALVO', 'OUTRO'].map((nome) => {
        const id = randomUUID();
        const exibido = `${nome} (${leituras})`;
        if (nome === 'ALVO') marcador = exibido;
        if (menu === 'Usuários') return { id, matricula: nome, nome: exibido, papel: 'analista',
          trocaSenhaObrigatoria: false, email: null, ativo: true };
        if (menu === 'Auditoria') return { id, usuarioId: null, usuarioNome: null, usuarioMatricula: null, acao: exibido,
          entidade: 'documento', entidadeId: null, em: '2026-11-01T12:00:00.000Z' };
        return { emissaoId: id, documentoId: randomUUID(), tipo: 'DOF', numero: nome, emitidoEm: '2026-11-01T12:00:00.000Z',
          emitidoPorNome: 'Operador fictício', autorNome: 'Autor fictício', conferencia: 'coordenador', conferidoPorNome: 'Conferente fictício', conferidoEm: '2026-01-02T11:00:00.000Z', status: 'emitido', canceladoEm: null,
          pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
          nome: exibido, matricula: nome, revisao: 1, podeCopiar: false, podeBaixar: true, podeCancelar: true, podeExcluir: true };
      });
      const query = new URL(rota.request().url()).searchParams;
      await rota.fulfill({ contentType: 'application/json', body: JSON.stringify(menu === 'Documentos emitidos'
        ? { grupo: query.get('tipo'), escopo: query.get('escopo'), itens }
        : { itens, proximoCursor: null }) });
    });
    await page.goto(origem);
    if (menu === 'Documentos emitidos') await page.getByRole('button', { name: 'Documentos emitidos', exact: true }).click();
    else await abrirAdministracao(page, menu);
    await page.locator('tbody tr').first().waitFor();
    expect(await page.locator('tbody tr').count()).toBe(2);
    await page.getByRole('searchbox', { name: 'Filtrar lista carregada' }).fill('alvo');
    expect(await page.locator('tbody tr').count()).toBe(1);
    const anteriores = leituras;
    const respostaAtualizada = page.waitForResponse((resposta) => resposta.url().includes(`/api/v1/${endpoint}`));
    await page.getByRole('button', { name: 'Atualizar lista', exact: true }).click();
    await respostaAtualizada;
    await page.getByRole('cell', { name: marcador, exact: true }).waitFor();
    expect(leituras).toBeGreaterThan(anteriores);
    expect(await page.getByRole('searchbox', { name: 'Filtrar lista carregada' }).inputValue()).toBe('alvo');
    if (menu === 'Documentos emitidos') {
      expect(await page.getByRole('button', { name: /^Baixar PDF/ }).locator('..').getAttribute('class')).toBe('acoes');
      expect(await page.getByRole('button', { name: /^Cancelar emissão/ }).locator('..').getAttribute('class')).toBe('zona-perigo');
      await page.locator('.exclusao-documento summary').click();
      await page.getByLabel('Motivo da exclusão', { exact: true }).fill('Motivo fictício pendente');
      page.once('dialog', (dialog) => void dialog.dismiss());
      await page.getByRole('searchbox', { name: 'Filtrar lista carregada' }).fill('inexistente');
      expect(await page.getByRole('searchbox', { name: 'Filtrar lista carregada' }).inputValue()).toBe('alvo');
      expect(await page.locator('.exclusao-documento textarea').inputValue()).toBe('Motivo fictício pendente');
      await page.locator('.exclusao-documento textarea').fill('');
      await page.getByRole('button', { name: /^Cancelar emissão/ }).click();
      expect(await page.getByRole('button', { name: 'Cancelar emissão', exact: true }).isDisabled()).toBe(true);
      await page.getByRole('button', { name: 'Voltar a Documentos emitidos', exact: true }).click();
    }
    await page.getByRole('button', { name: 'Limpar filtro', exact: true }).click();
    expect(await page.locator('tbody tr').count()).toBe(2);
    expect(escritas).toBe(0);
  } finally { await page.close(); }
});

async function simular(page: Page, papel: 'admin' | 'analista') {
  await page.route('**/api/v1/**', async (rota) => {
    const url = new URL(rota.request().url());
    const endpoint = url.pathname.replace('/api/v1/', '');
    let dados: unknown;
    if (endpoint === 'auth/me') dados = { usuario: { id: randomUUID(), matricula: 'FICTICIO', nome: 'Operador fictício', papel,
      trocaSenhaObrigatoria: false }, csrf: 'A'.repeat(43) };
    else if (endpoint === 'sincronizacao/situacao') dados = situacao;
    else if (endpoint === 'admin/cargas') dados = { itens: [], proximoCursor: null };
    else if (endpoint === 'servidores') dados = { itens: [{ pessoaId, vinculoId, nome: 'Pessoa fictícia', cpfMascarado: '***.000.001-**', matricula: 'F1',
      numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício', orgao: 'Setor fictício' }], proximoCursor: null };
    else if (endpoint === `servidores/${pessoaId}/documentos`) dados = { itens: [], proximoCursor: null };
    else if (endpoint === `servidores/${pessoaId}` || endpoint === `servidores/${pessoaId}/ficha`) dados = { pessoa: { id: pessoaId, nome: 'Pessoa fictícia', cpf: cpfSintetico() },
      matriculas: [{ matricula: 'F1', matricula2: null, vinculos: [{ id: vinculoId, numeroVinculo: 1, situacao: 'ATIVO', categoria: null,
        regimeJuridico: 'ESTATUTARIO', tipoVinculo: null, cargo: 'Cargo fictício', classe: null, nivel: null, referencia: 'A-1', setor: null,
        orgao: null, unidadeExercicio: null, turno: null, jornadaSemanal: null, admissao: '2000-01-01', desligamento: null }] }],
        ...(endpoint.endsWith('/ficha') ? { dependentes: [], totalVinculos: 1, totalHistoricoFuncional: 0 } : {}) };
    else if (endpoint === `servidores/${pessoaId}/referencias`) dados = {
      pessoaId, vinculoId, revisaoPessoa: '1', revisaoVinculo: '1',
      cadastro: {
        nome: 'Pessoa fictícia', cpf: '52998224725', nascimento: null, nomeMae: null, nomePai: null,
        pisPasep: null, rgNumero: null, rgOrgao: null, rgExpedicao: null, tituloEleitor: null, endereco: null,
        matricula: 'F1', numeroVinculo: 1, situacao: 'ATIVO', regimeJuridico: null, cargo: null, classe: null, nivel: null, referencia: null,
        setor: null, orgaoCodigo: null, orgao: null, admissao: null, desligamento: null,
      },
      pessoa: { Nome: 'Pessoa fictícia', CPF: 'CPF fictício completo', RG: 'RG fictício' },
      registros: [{ id: '1', campos: { tipo: url.searchParams.get('tipo'), descricao: 'Referência fictícia' } }], proximoCursor: null };
    else {
      await rota.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: `Mock ausente: ${endpoint}` }) });
      return;
    }
    await rota.fulfill({ contentType: 'application/json', body: JSON.stringify(dados) });
  });
}

it('mantém as abas da importação utilizáveis em 375 px sem overflow da página', async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  try {
    await simular(page, 'admin');
    await page.goto(origem);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await abrirAdministracao(page, 'Importar planilhas');
    for (const titulo of ['Importar', 'Importações realizadas']) {
      await page.getByRole('tab', { name: titulo, exact: true }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const caixa = await page.getByRole('tab', { name: titulo, exact: true }).boundingBox();
      expect(caixa?.height).toBeGreaterThanOrEqual(44);
    }
  } finally { await page.close(); }
});

it('separa sincronização da importação, sem exportação nem Legado', async () => {
  const page = await browser.newPage();
  try {
    await simular(page, 'admin');
    await page.goto(origem);
    await page.locator('aside nav button').first().waitFor();
    expect(await page.locator('aside nav .titulo-menu').allTextContents())
      .toEqual(['Início', 'Servidores', 'DOFs', 'DTCs', 'Documentos emitidos', 'Dados', 'Administração']);
    await page.getByRole('button', { name: 'Administração', exact: true }).click();
    const secoes = page.getByRole('navigation', { name: 'Seções da Administração' }).getByRole('button');
    await secoes.first().waitFor();
    expect(await secoes.allTextContents()).toEqual(['Usuários', 'Auditoria']);
    await page.getByRole('button', { name: 'Dados', exact: true }).click();
    const dados = page.getByRole('navigation', { name: 'Seções de Dados' }).getByRole('button');
    await dados.first().waitFor();
    expect(await dados.allTextContents()).toEqual(['Importar planilhas', 'Atualização automática']);
    await abrirAdministracao(page, 'Importar planilhas');
    await page.getByRole('heading', { name: 'Importar planilhas', exact: true }).waitFor();
    expect(await page.getByRole('tab').allTextContents()).toEqual(['Importar', 'Importações realizadas']);
    expect(await page.getByText(/Legado|Exportação/).count()).toBe(0);
  } finally { await page.close(); }
});

it('valida e grava um pacote ZIP com a validação do mesmo arquivo', async () => {
  const page = await browser.newPage();
  const hash = 'b'.repeat(64);
  const pedidos: URLSearchParams[] = [];
  const buffer = Buffer.from('PK\u0003\u0004pacote-ficticio');
  const relatorio = (gravar: boolean) => ({
    canal: 'arquivo', modo: 'incremental', hashPacote: hash, podeGravar: true, ocorrenciasOmitidas: 0,
    contagens: { pessoa: { linhas: 2, incluir: 1, alterar: 0, inalteradas: 0, rejeitadas: 1, divergentes: 0 } },
    ocorrencias: [{ tabela: 'pessoa', posicao: 3, tipo: 'rejeitada', motivo: 'cpf: Informe um CPF com dígitos verificadores válidos.' }],
    cargaId: gravar ? randomUUID() : null,
  });
  try {
    await simular(page, 'admin');
    await page.route('**/api/v1/admin/cargas?**', async (rota) => {
      if (rota.request().method() === 'GET') {
        await rota.fulfill({ contentType: 'application/json', body: JSON.stringify({ itens: [], proximoCursor: null }) });
        return;
      }
      const consulta = new URL(rota.request().url()).searchParams;
      pedidos.push(consulta);
      expect(rota.request().postDataBuffer()).toEqual(buffer);
      expect(rota.request().headers()['x-csrf-token']).toBe('A'.repeat(43));
      await rota.fulfill({ contentType: 'application/json', body: JSON.stringify(relatorio(consulta.get('modo') === 'gravar')) });
    });
    await page.goto(origem);
    await abrirAdministracao(page, 'Importar planilhas');
    await page.getByLabel('Arquivo CSV, XLSX ou ZIP', { exact: true }).setInputFiles({ name: 'pacote.zip', mimeType: 'application/zip', buffer });
    expect(await page.getByLabel(/^Planilha do arquivo/).count()).toBe(0);
    expect(await page.getByRole('button', { name: 'Gravar importação', exact: true }).isDisabled()).toBe(true);
    await page.getByRole('button', { name: 'Conferir arquivo', exact: true }).click();
    await page.getByRole('heading', { name: 'Conferência concluída — nada foi gravado' }).waitFor();
    await page.getByRole('cell', { name: 'cpf: Informe um CPF com dígitos verificadores válidos.' }).waitFor();
    await page.getByRole('button', { name: 'Gravar importação', exact: true }).click();
    await page.getByRole('dialog', { name: 'Gravar importação' }).getByRole('button', { name: 'Gravar importação', exact: true }).click();
    await page.getByRole('heading', { name: 'Importação gravada' }).waitFor();
    expect(pedidos.map((p) => [p.get('modo'), p.get('modoCarga'), p.get('validacao'), p.get('tabela')]))
      .toEqual([['validar', 'incremental', null, null], ['gravar', 'incremental', hash, null]]);
    expect(await page.getByRole('button', { name: 'Gravar importação', exact: true }).isDisabled()).toBe(true);
  } finally { await page.close(); }
});

it('envia um XLSX de uma tabela com a aba escolhida e a carga completa', async () => {
  const page = await browser.newPage();
  const pedidos: URLSearchParams[] = [];
  try {
    await simular(page, 'admin');
    const { escreverXlsx } = await import('../apps/api/dist/importacao/planilhas.js');
    const buffer = escreverXlsx([['cpf', 'nome', 'data_nascimento'], [cpfSintetico(), 'PESSOA FICTICIA', '1980-01-01']]);
    await page.route('**/api/v1/admin/cargas/abas', (rota) => rota.fulfill({ contentType: 'application/json', body: JSON.stringify(['Dados fictícios', 'Outra']) }));
    await page.route('**/api/v1/admin/cargas?**', async (rota) => {
      if (rota.request().method() === 'GET') { await rota.fulfill({ contentType: 'application/json', body: JSON.stringify({ itens: [], proximoCursor: null }) }); return; }
      pedidos.push(new URL(rota.request().url()).searchParams);
      await rota.fulfill({ contentType: 'application/json', body: JSON.stringify({
        canal: 'arquivo', modo: 'completa', hashPacote: 'c'.repeat(64), podeGravar: false, ocorrenciasOmitidas: 0, ocorrencias: [],
        contagens: { pessoa: { linhas: 1, incluir: 0, alterar: 0, inalteradas: 1, rejeitadas: 0, divergentes: 0 } }, cargaId: null,
      }) });
    });
    await page.goto(origem);
    await abrirAdministracao(page, 'Importar planilhas');
    await page.getByLabel('Arquivo CSV, XLSX ou ZIP', { exact: true }).setInputFiles({ name: 'pessoas.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
    await page.getByLabel(/^Planilha do arquivo/).selectOption('pessoa');
    await page.getByRole('button', { name: 'Consultar abas do arquivo' }).click();
    await page.getByLabel('Aba a importar').selectOption('Outra');
    await page.getByLabel(/^Conferir ausências/).check();
    await page.getByRole('button', { name: 'Conferir arquivo', exact: true }).click();
    await page.getByText('Nada a incluir ou alterar: o cadastro já está igual a este arquivo.').waitFor();
    expect(await page.getByRole('button', { name: 'Gravar importação', exact: true }).isDisabled()).toBe(true);
    expect([...pedidos[0].entries()]).toEqual([['modo', 'validar'], ['modoCarga', 'completa'], ['tabela', 'pessoa'], ['aba', 'Outra']]);
  } finally { await page.close(); }
});

it('lista as cargas e desfaz uma carga mediante confirmação', async () => {
  const page = await browser.newPage();
  const cargaId = randomUUID();
  let desfeita = false;
  try {
    await simular(page, 'admin');
    await page.route('**/api/v1/admin/cargas?**', (rota) => rota.fulfill({ contentType: 'application/json', body: JSON.stringify({
      itens: [{ id: cargaId, canal: 'arquivo', modo: 'incremental', situacao: desfeita ? 'desfeita' : 'gravada', usuario: 'Operador fictício',
        iniciadaEm: '2026-11-25T12:00:00.000Z', concluidaEm: '2026-11-25T12:00:01.000Z', desfeitaEm: desfeita ? '2026-11-25T13:00:00.000Z' : null,
        contagens: {}, podeDesfazer: !desfeita }], proximoCursor: null,
    }) }));
    await page.route(`**/api/v1/admin/cargas/${cargaId}/ocorrencias`, (rota) => rota.fulfill({ contentType: 'application/json', body: JSON.stringify([
      { tabela: 'vinculo', posicao: 4, tipo: 'rejeitada', motivo: 'A matrícula do vínculo não existe ou foi rejeitada.' }]) }));
    await page.route(`**/api/v1/admin/cargas/${cargaId}/desfazer`, async (rota) => {
      expect(rota.request().method()).toBe('POST');
      desfeita = true;
      await rota.fulfill({ contentType: 'application/json', body: JSON.stringify({ cargaId, removidos: 3, restaurados: 0 }) });
    });
    await page.goto(origem);
    await abrirAdministracao(page, 'Importar planilhas');
    await page.getByRole('tab', { name: 'Importações realizadas', exact: true }).click();
    await page.getByRole('cell', { name: 'Gravada', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Ocorrências', exact: true }).click();
    await page.getByRole('cell', { name: 'A matrícula do vínculo não existe ou foi rejeitada.' }).waitFor();
    await page.getByRole('button', { name: 'Desfazer', exact: true }).click();
    await page.getByRole('dialog', { name: 'Desfazer importação' }).getByRole('button', { name: 'Desfazer importação', exact: true }).click();
    await page.getByRole('cell', { name: /^Desfeita em/ }).waitFor();
    expect(desfeita).toBe(true);
    expect(await page.getByRole('button', { name: 'Desfazer', exact: true }).count()).toBe(0);
  } finally { await page.close(); }
});

it('permite ao Cadastro consultar os dados completos e alternar as referências', async () => {
  const page = await browser.newPage();
  try {
    await simular(page, 'analista');
    await page.goto(origem);
    await page.getByRole('textbox', { name: 'Termo de busca' }).fill('Pessoa');
    await page.locator('.cabecalho').getByRole('button', { name: 'Buscar', exact: true }).click();
    await page.getByRole('button', { name: /^Abrir ficha de / }).click();
    // Fatia 7: um só vínculo já vem escolhido na faixa; o cadastro completo fica no Resumo, recolhido, e só é lido aberto.
    expect(await page.locator('.faixa-ficha').getByRole('combobox', { name: 'Vínculo', exact: true }).inputValue()).toBe(vinculoId);
    expect(await page.getByText('CPF fictício completo', { exact: true }).count()).toBe(0);
    await page.locator('summary').filter({ hasText: 'Cadastro completo' }).click();
    await page.getByText('CPF fictício completo', { exact: true }).waitFor();
    // Os históricos são abas da ficha (antes, um select "Consultar").
    await page.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
    await page.getByRole('region', { name: 'Salário', exact: true }).getByText('Referência fictícia', { exact: true }).waitFor();
    expect(await page.getByRole('button', { name: /Editar cadastro|Corrigir cadastro/ }).count()).toBe(0);
    expect(await page.getByRole('button', { name: /^Sincronização/ }).count()).toBe(0);
  } finally { await page.close(); }
});

it('não lista vínculos sem termo e pagina os resultados da busca de 50 em 50 com CPF mascarado', async () => {
  const page = await browser.newPage();
  const consultas: URLSearchParams[] = [];
  const mascara = (indice: number) => `***.${String(indice).padStart(3, '0')}.000-**`;
  // Uma pessoa por linha (fatia 7: os resultados são agrupados por pessoa).
  const itens = Array.from({ length: 52 }, (_, indice) => ({
    pessoaId: randomUUID(), vinculoId: randomUUID(), nome: `Pessoa fictícia ${indice}`, cpfMascarado: mascara(indice),
    matricula: indice === 2 ? '002' : String(indice), numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício', orgao: null,
  }));
  try {
    await simular(page, 'analista');
    await page.route('**/api/v1/servidores?**', async (rota) => {
      const query = new URL(rota.request().url()).searchParams;
      consultas.push(query);
      // A API recusa consulta sem termo (FR-005): 400 sem itens.
      if (!query.has('q')) {
        await rota.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ detail: 'Informe o termo de busca.' }) });
        return;
      }
      expect(query.get('limite')).toBe('50');
      expect(query.get('q')).toBe('Pessoa');
      expect(query.get('tipo')).toBe('nome');
      const segunda = query.has('cursor');
      if (segunda) expect(query.get('cursor')).toBe(itens[49].vinculoId);
      await rota.fulfill({ contentType: 'application/json', body: JSON.stringify({
        itens: segunda ? itens.slice(50) : itens.slice(0, 50),
        proximoCursor: segunda ? null : itens[49].vinculoId,
      }) });
    });
    await page.goto(origem);
    const central = page.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    await central.waitFor();
    await page.getByText('Busque por nome, CPF ou matrícula', { exact: false }).first().waitFor();
    expect(consultas).toHaveLength(0);
    expect(await page.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(0);
    await central.fill('Pessoa');
    await central.press('Enter');
    await page.getByRole('button', { name: /^Abrir ficha de / }).first().waitFor();
    expect(await page.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(50);
    expect(await page.getByRole('searchbox', { name: 'Filtrar lista carregada' }).count()).toBe(0);
    expect(await page.locator('tbody tr').nth(2).locator('td').nth(2).innerText()).toContain('002 · vínculo 1');
    expect(await page.locator('tbody tr').first().locator('td').nth(1).innerText()).toBe(itens[0].cpfMascarado);
    await page.locator('.paginacao').getByRole('button', { name: 'Próxima', exact: true }).click();
    await page.getByText('Pessoa fictícia 50', { exact: true }).waitFor();
    expect(await page.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(2);
    expect(await page.locator('.paginacao').getByRole('button', { name: 'Próxima', exact: true }).isDisabled()).toBe(true);
    await page.locator('.paginacao').getByRole('button', { name: 'Anterior', exact: true }).click();
    await page.getByText('Pessoa fictícia 0', { exact: true }).waitFor();
    expect(await page.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(50);
    expect(consultas.every((query) => query.has('q'))).toBe(true);
  } finally { await page.close(); }
});
