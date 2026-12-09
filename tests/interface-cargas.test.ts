// Importação › Importações realizadas (spec 001; spec 002 FR-030, FR-031, FR-033): quando a lista falha, a
// tela mostra o alerta com "Tentar de novo", que repete a requisição; os textos seguem o glossário
// ("importação", "atualização automática", "não gravada", "para conferir"); gravar e desfazer a importação
// e "Atualizar agora" confirmam no diálogo único, com os totais no resumo. API inteiramente fictícia.
import path from 'node:path';
import { ROTULOS_COLUNAS_CARGA } from '@sisdoc/contratos';
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';

const csrf = 'a'.repeat(43);
const cargaId = '33333333-3333-4333-8333-333333333333';
const situacaoConfigurada = {
  configurada: true,
  intervaloMinutos: 60,
  horarios: null,
  emAndamento: false,
  ultimoSucessoEm: '2026-11-28T11:00:00.000Z',
  ultimaTentativaEm: '2026-11-28T11:00:00.000Z',
  proximoPrevistoEm: '2026-11-28T12:00:00.000Z',
  ultimoResultado: 'sem mudanças',
  ultimaCargaId: null,
  falhasConsecutivas: 0,
  suspensoAte: null,
  avisoAtraso: false,
};
const relatorio = {
  canal: 'arquivo',
  modo: 'incremental',
  hashPacote: 'f'.repeat(64),
  contagens: { pessoa: { linhas: 10, incluir: 3, alterar: 2, inalteradas: 3, rejeitadas: 1, divergentes: 1 } },
  ocorrencias: [
    { tabela: 'pessoa', posicao: 4, tipo: 'rejeitada', motivo: 'CPF inválido na linha fictícia.' },
    { tabela: 'pessoa', posicao: 7, tipo: 'divergente', motivo: 'Nome diferente do cadastro na linha fictícia.' },
  ],
  ocorrenciasOmitidas: 0,
  podeGravar: true,
};
const cargaGravada = {
  id: cargaId,
  canal: 'arquivo',
  modo: 'completa',
  situacao: 'gravada',
  usuario: 'Administrador fictício',
  iniciadaEm: '2026-11-28T10:00:00.000Z',
  concluidaEm: '2026-11-28T10:01:00.000Z',
  desfeitaEm: null,
  contagens: { pessoa: { linhas: 10, incluir: 3, alterar: 2, inalteradas: 5, rejeitadas: 0, divergentes: 0 } },
  podeDesfazer: true,
};

describe('importações realizadas, importação de arquivo e atualização automática', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;
  let pagina: Page;
  let erros: string[];
  let nativos: string[];
  let falhar: boolean;
  let consultas: number;
  let cargas: unknown[];
  let envios: string[];
  let desfeitas: number;
  let atualizacoes: unknown[];
  let situacao: Record<string, unknown>;
  let recusaAtualizacao: string | null;
  let semConexaoEnvio: boolean;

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
    erros = [];
    nativos = [];
    falhar = true;
    consultas = 0;
    cargas = [];
    envios = [];
    desfeitas = 0;
    atualizacoes = [];
    situacao = situacaoConfigurada;
    recusaAtualizacao = null;
    semConexaoEnvio = false;
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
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
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = situacao;
      } else if (url.pathname === '/api/v1/admin/cargas' && req.method() === 'GET') {
        consultas += 1;
        if (falhar)
          return rota.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ detail: 'Serviço fictício indisponível.' }),
          });
        resposta = { itens: cargas, proximoCursor: null };
      } else if (url.pathname === '/api/v1/admin/cargas' && req.method() === 'POST') {
        // Rede fora: a requisição não chega ao SisDoc (faixa global de sistema fora do ar).
        if (semConexaoEnvio) return rota.abort('internetdisconnected');
        envios.push(url.searchParams.get('modo') ?? '');
        resposta = { ...relatorio, cargaId: url.searchParams.get('modo') === 'gravar' ? cargaId : null };
      } else if (url.pathname === `/api/v1/admin/cargas/${cargaId}/desfazer` && req.method() === 'POST') {
        desfeitas += 1;
        resposta = { desfeita: true };
      } else if (url.pathname === '/api/v1/admin/sincronizacoes' && req.method() === 'POST') {
        if (recusaAtualizacao)
          return rota.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ detail: recusaAtualizacao }),
          });
        atualizacoes.push(req.postDataJSON());
        resposta = { ...situacaoConfigurada, emAndamento: true };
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
  });
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(erros).toEqual([]);
    expect(nativos).toEqual([]);
  });

  /** Fatia 6 (T111; FR-001): as importações realizadas têm endereço próprio, que já abre a aba. */
  async function abrirRealizadas() {
    await pagina.goto(`${endereco}#/dados/importacoes`);
    await pagina.getByRole('tab', { name: 'Importações realizadas', exact: true, selected: true }).waitFor();
  }

  async function conferirArquivo() {
    await pagina.goto(`${endereco}#/dados/importar`);
    const painel = pagina.getByRole('tabpanel').filter({ visible: true });
    await painel
      .getByLabel('Arquivo CSV, XLSX ou ZIP')
      .setInputFiles({ name: 'pessoa.csv', mimeType: 'text/csv', buffer: Buffer.from('cpf;nome\n') });
    await painel.getByLabel(/^Planilha do arquivo/).selectOption('pessoa');
    await painel.getByRole('button', { name: 'Conferir arquivo', exact: true }).click();
    await painel.getByRole('heading', { name: 'Conferência concluída — nada foi gravado', exact: true }).waitFor();
    return painel;
  }

  it('mostra alerta e o botão Tentar de novo quando a lista falha, e repete a requisição ao clicar', async () => {
    await abrirRealizadas();
    const painel = pagina.getByRole('tabpanel').filter({ visible: true });
    await painel.getByRole('alert').filter({ hasText: 'Não foi possível carregar as importações' }).waitFor();
    // Uma falha, um alerta: o painel mostra a falha e o alerta global não é usado.
    expect(await pagina.getByRole('alert').count()).toBe(1);
    const tentar = painel.getByRole('button', { name: 'Tentar de novo', exact: true });
    await tentar.waitFor();
    expect(await tentar.isEnabled()).toBe(true);
    // O botão ao lado já diz o que fazer: o alerta não repete a instrução.
    expect(await painel.getByRole('alert').innerText()).not.toContain('Tentar de novo');
    // Tela só do administrador: o alerta não manda o administrador contatar o administrador.
    expect(await painel.getByRole('alert').innerText()).not.toContain('contate o administrador');
    expect(await painel.getByRole('alert').innerText()).toContain('consulte o registro do serviço ou o suporte de TI');
    const antes = consultas;
    await tentar.click();
    await painel.getByRole('alert').filter({ hasText: 'Não foi possível carregar as importações' }).waitFor();
    await expect.poll(() => consultas).toBeGreaterThan(antes);
    await painel.getByRole('button', { name: 'Tentar de novo', exact: true }).waitFor();
    const depois = consultas;
    falhar = false;
    await painel.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
    await painel.getByText('Nenhuma importação registrada.', { exact: false }).waitFor();
    expect(consultas).toBe(depois + 1);
    expect(await painel.getByRole('alert').count()).toBe(0);
    expect(await pagina.getByRole('alert').count()).toBe(0);
    expect(await painel.getByRole('button', { name: 'Atualizar lista', exact: true }).count()).toBe(1);
  });

  it('usa o glossário na importação: arquivo, planilha, conferir, não gravada, para conferir e conferir ausências', async () => {
    // Os rótulos das colunas continuam os do dicionário, revisados pelo glossário (sem termos de sistema).
    // "Vigência da tabela" é a tabela de vencimentos (termo do domínio), não a "tabela" de dados do glossário.
    const termosDeSistema = /\b(pacote|carga|pull|sincroniza)/i;
    for (const colunas of Object.values(ROTULOS_COLUNAS_CARGA)) {
      for (const rotulo of Object.values(colunas)) expect(rotulo).not.toMatch(termosDeSistema);
    }
    falhar = false;
    await pagina.goto(`${endereco}#/dados/importar`);
    await pagina.getByRole('heading', { name: 'Importar planilhas', exact: true }).waitFor();
    expect(await pagina.getByRole('tab').allTextContents()).toEqual(['Importar', 'Importações realizadas']);
    const inicial = pagina.getByRole('tabpanel').filter({ visible: true });
    expect(await inicial.getByRole('checkbox', { name: /^Conferir ausências/ }).count()).toBe(1);
    expect(await inicial.getByRole('button', { name: 'Gravar importação', exact: true }).isDisabled()).toBe(true);
    const painel = await conferirArquivo();
    const cabecalhos = await painel
      .locator('.relatorio-importacao table')
      .first()
      .locator('thead th')
      .allTextContents();
    expect(cabecalhos).toEqual([
      'Planilha',
      'Linhas',
      'Incluir',
      'Alterar',
      'Inalteradas',
      'Não gravadas',
      'Para conferir',
    ]);
    const ocorrencias = await painel.locator('.relatorio-importacao').innerText();
    expect(ocorrencias).toContain('Não gravada');
    expect(ocorrencias).toContain('Para conferir');
    expect(ocorrencias).not.toMatch(/Rejeitada|Divergente/);
    expect(await pagina.locator('main').innerText()).not.toMatch(/\bpacote\b|\bcarga\b/i);
  });

  it('confirma gravar e desfazer a importação no diálogo único, com os totais no resumo', async () => {
    falhar = false;
    const painel = await conferirArquivo();
    const gravar = painel.getByRole('button', { name: 'Gravar importação', exact: true });
    await expect.poll(() => gravar.isEnabled()).toBe(true);
    await gravar.click();
    const dialogo = pagina.getByRole('dialog', { name: 'Gravar importação', exact: true });
    await dialogo.waitFor();
    expect(await dialogo.getAttribute('data-dialogo')).toBe('confirmacao');
    const resumo = (await dialogo.innerText()).replace(/\s+/g, ' ');
    for (const trecho of ['pessoa.csv', 'Incluir 3', 'Alterar 2', 'Não gravadas 1', 'Para conferir 1'])
      expect(resumo).toContain(trecho);
    await pagina.keyboard.press('Escape');
    await expect.poll(() => dialogo.count()).toBe(0);
    expect(envios).toEqual(['validar']);
    // Rede fora ao gravar: a faixa global de sistema fora do ar aparece (FR-030).
    semConexaoEnvio = true;
    await gravar.click();
    await dialogo.getByRole('button', { name: 'Gravar importação', exact: true }).click();
    const faixa = pagina.locator('.faixa-global');
    await faixa.filter({ hasText: 'Sem conexão com o SisDoc' }).waitFor();
    // Para o administrador, a faixa indica o registro do serviço e a TI, não "contate o administrador".
    expect(await faixa.innerText()).toContain('consulte o registro do serviço ou o suporte de TI');
    semConexaoEnvio = false;
    // A lista de importações realizadas é relida depois de gravar: a fixture já devolve a importação gravada.
    cargas = [cargaGravada];
    await gravar.click();
    await dialogo.getByRole('button', { name: 'Gravar importação', exact: true }).click();
    await expect.poll(() => envios).toEqual(['validar', 'gravar']);
    await pagina.getByText('Importação gravada.', { exact: false }).waitFor();
    // A gravação deu certo: a faixa de sistema fora do ar some com o sucesso.
    await expect.poll(() => faixa.count()).toBe(0);

    cargas = [cargaGravada];
    await pagina.getByRole('tab', { name: 'Importações realizadas', exact: true }).click();
    const linha = pagina.getByRole('row').filter({ hasText: 'Administrador fictício' });
    await linha.waitFor();
    expect(await linha.innerText()).toContain('Arquivo');
    expect(await linha.innerText()).toContain('Conferir ausências');
    await linha.getByRole('button', { name: /^Desfazer/ }).click();
    const desfazer = pagina.getByRole('dialog', { name: 'Desfazer importação', exact: true });
    await desfazer.waitFor();
    const textoDesfazer = (await desfazer.innerText()).replace(/\s+/g, ' ');
    for (const trecho of ['Administrador fictício', 'Incluídos 3', 'Alterados 2'])
      expect(textoDesfazer).toContain(trecho);
    await desfazer.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect.poll(() => desfazer.count()).toBe(0);
    expect(desfeitas).toBe(0);
    await linha.getByRole('button', { name: /^Desfazer/ }).click();
    await desfazer.getByRole('button', { name: 'Desfazer importação', exact: true }).click();
    await expect.poll(() => desfeitas).toBe(1);
    // A lista é relida e o botão "Desfazer" acionado sai da tela: o foco vai à lista, não ao <body>.
    const lista = pagina.getByRole('region', { name: 'Importações realizadas', exact: true });
    await expect.poll(() => lista.evaluate((elemento) => elemento === document.activeElement)).toBe(true);
  });

  // Fatia 6 (T111; FR-001; contracts/rotas-web.md §1): a área Dados sobrevive ao F5; a aba troca por replaceState.
  it('mantém Importações realizadas no F5 e troca a aba da importação sem nova entrada no histórico', async () => {
    falhar = false;
    cargas = [cargaGravada];
    await abrirRealizadas();
    expect(await pagina.title()).toBe('Importações realizadas · SisDoc');
    await pagina.getByRole('row').filter({ hasText: 'Administrador fictício' }).waitFor();
    await pagina.reload();
    await pagina.getByRole('tab', { name: 'Importações realizadas', exact: true, selected: true }).waitFor();
    await pagina.getByRole('row').filter({ hasText: 'Administrador fictício' }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/dados/importacoes');
    const entradas = await pagina.evaluate(() => history.length);
    await pagina.getByRole('tab', { name: 'Importar', exact: true }).click();
    await expect.poll(() => new URL(pagina.url()).hash).toBe('#/dados/importar');
    expect(await pagina.evaluate(() => history.length)).toBe(entradas);
    expect(await pagina.title()).toBe('Importar planilhas · SisDoc');
    // A seção Dados mostra as áreas do administrador, com a atual marcada.
    const secoes = pagina.getByRole('navigation', { name: 'Seções de Dados', exact: true });
    expect(await secoes.getByRole('button').allTextContents()).toEqual([
      'Importar planilhas',
      'Atualização automática',
    ]);
    expect(
      await secoes.getByRole('button', { name: 'Importar planilhas', exact: true }).getAttribute('aria-current'),
    ).toBe('page');
    // Trocar de seção leva o foco ao título da seção aberta, não ao da área ("Dados").
    await secoes.getByRole('button', { name: 'Atualização automática', exact: true }).click();
    await expect
      .poll(() =>
        pagina.evaluate(() => (document.activeElement?.tagName === 'H2' ? document.activeElement.textContent : '')),
      )
      .toBe('Atualização automática');
    await pagina.goto(`${endereco}#/dados/atualizacao`);
    await pagina.reload();
    await pagina.getByRole('heading', { name: 'Atualização automática', exact: true }).waitFor();
    expect(await pagina.title()).toBe('Atualização automática · SisDoc');
  });

  it('nomeia modo e ausência pelo canal: a atualização automática não tem arquivo', async () => {
    falhar = false;
    const cargaApi = {
      ...cargaGravada,
      id: '44444444-4444-4444-8444-444444444444',
      canal: 'api',
      modo: 'incremental',
      usuario: 'Atualização fictícia',
      podeDesfazer: false,
    };
    const cargaApiCompleta = {
      ...cargaApi,
      id: '55555555-5555-4555-8555-555555555555',
      modo: 'completa',
      usuario: 'Completa fictícia',
    };
    cargas = [cargaGravada, cargaApi, cargaApiCompleta];
    await pagina.route(`**/api/v1/admin/cargas/${cargaApiCompleta.id}/ocorrencias`, (rota) =>
      rota.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          { tabela: 'pessoa', posicao: null, tipo: 'removida', motivo: 'Registro fictício ausente.' },
        ]),
      }),
    );
    await abrirRealizadas();
    const linhaApi = pagina.getByRole('row').filter({ hasText: 'Atualização fictícia' });
    await linhaApi.waitFor();
    expect(await linhaApi.innerText()).toContain('Atualização automática');
    expect(await linhaApi.innerText()).toContain('Só as alterações');
    expect(await linhaApi.innerText()).not.toContain('arquivo');
    const linhaCompleta = pagina.getByRole('row').filter({ hasText: 'Completa fictícia' });
    await linhaCompleta.getByRole('button', { name: 'Ocorrências', exact: true }).click();
    const ocorrencia = pagina.getByRole('row').filter({ hasText: 'Registro fictício ausente.' });
    await ocorrencia.waitFor();
    expect(await ocorrencia.innerText()).toContain('Ausente na origem (conferir ausências)');
    expect(await ocorrencia.innerText()).not.toContain('arquivo');
  });

  it('chama o pull de "atualização automática" e confirma "Atualizar agora" no diálogo único', async () => {
    falhar = false;
    await pagina.goto(`${endereco}#/dados/atualizacao`);
    await pagina.getByRole('heading', { name: 'Atualização automática', exact: true }).waitFor();
    expect(await pagina.locator('main').innerText()).not.toMatch(/\bpull\b|sincroniza/i);
    const atualizar = pagina.getByRole('button', { name: 'Atualizar agora', exact: true });
    await atualizar.click();
    const dialogo = pagina.getByRole('dialog', { name: 'Atualizar agora', exact: true });
    await dialogo.waitFor();
    expect(await dialogo.innerText()).toContain('Última atualização concluída');
    await pagina.keyboard.press('Escape');
    await expect.poll(() => dialogo.count()).toBe(0);
    expect(atualizacoes).toEqual([]);
    expect(await atualizar.evaluate((botao) => botao === document.activeElement)).toBe(true);
    await atualizar.click();
    await dialogo.getByRole('button', { name: 'Atualizar agora', exact: true }).click();
    await expect.poll(() => atualizacoes).toEqual([{ tipo: 'incremental' }]);
  });

  it('traduz os textos da API pelo glossário e explica os botões bloqueados durante a atualização em andamento', async () => {
    falhar = false;
    situacao = {
      ...situacaoConfigurada,
      ultimoResultado: 'Pull incremental: 3 itens lidos, 1 inclusões, 0 alterações, 0 ocorrências para conferência.',
    };
    recusaAtualizacao = 'Já existe um pull em andamento; aguarde a conclusão.';
    await pagina.goto(`${endereco}#/dados/atualizacao`);
    await pagina.getByRole('heading', { name: 'Atualização automática', exact: true }).waitFor();
    await pagina.getByText('Atualização só das alterações: 3 itens lidos', { exact: false }).waitFor();
    expect(await pagina.locator('main').innerText()).not.toMatch(/\bpull\b|API externa/i);
    const completa = pagina.getByRole('button', { name: 'Atualizar e conferir ausências', exact: true });
    await completa.click();
    const dialogo = pagina.getByRole('dialog', { name: 'Atualizar e conferir ausências', exact: true });
    await dialogo.waitFor();
    expect(await dialogo.innerText()).toContain('Atualização só das alterações');
    expect(await dialogo.innerText()).not.toMatch(/\bpull\b/i);
    await dialogo.getByRole('button', { name: 'Atualizar e conferir ausências', exact: true }).click();
    await pagina.getByText('Já existe uma atualização em andamento', { exact: false }).waitFor();
    expect(await pagina.locator('body').innerText()).not.toMatch(/\bpull\b/i);

    // Atualização em andamento: os botões ficam bloqueados com o motivo ao lado (FR-032).
    situacao = { ...situacaoConfigurada, emAndamento: true };
    await pagina.getByRole('button', { name: 'Recarregar situação', exact: true }).click();
    const agora = pagina.getByRole('button', { name: 'Atualizar agora', exact: true });
    await expect.poll(() => agora.isDisabled()).toBe(true);
    for (const botao of [agora, completa]) {
      const descricao = await botao.getAttribute('aria-describedby');
      expect(descricao).toBe('motivo-atualizar');
      expect(await pagina.locator(`[id="${descricao}"]`).innerText()).toBe(
        'Há uma atualização em andamento; aguarde e recarregue a situação.',
      );
    }
  });
});
