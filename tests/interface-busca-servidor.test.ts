// Busca de servidor pela tela (spec 001): CPF digitado com ou sem pontuação vai para a API como tipo 'cpf'
// e só com os dígitos; matrícula e nome continuam inferidos. Dados exclusivamente sintéticos.
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { documentoId as documentoDtcId, previaDtc } from './visual/fixtures';
/** Aviso neutro de documento pedido pela ficha e não achado (DOCUMENTO_NAO_ACHADO no glossário da web). */
const DOCUMENTO_NAO_ACHADO = 'O documento pedido não está na primeira página desta aba ou não está mais disponível para esta sessão.';

const csrf = 'a'.repeat(43);
const pessoas = ['11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999'];
const cpf = cpfSintetico(920000011);
const cpfPontuado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
/** A API devolve só o CPF mascarado na busca (D8). */
const mascaras = [0, 1].map((indice) => {
  const completo = cpfSintetico(920000020 + indice);
  return `***.${completo.slice(3, 6)}.${completo.slice(6, 9)}-**`;
});
const situacaoSincronizacao = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null,
  ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0,
  suspensoAte: null, avisoAtraso: false };

describe('busca de servidor por CPF, matrícula e nome com API fictícia', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;
  let pagina: Page;
  let erros: string[];
  let buscas: URLSearchParams[];
  /** Fatia 6: a próxima leitura da ficha responde 401 (sessão expirada) e o login fictício devolve a mesma sessão. */
  let expirarFicha: boolean;
  let fichas: number;
  /** Quem entra pelo login fictício: o mesmo analista da sessão (padrão) ou outro usuário. */
  let outroUsuario: boolean;

  beforeAll(async () => {
    servidor = await preview({
      configFile: false, root: path.join(process.cwd(), 'apps', 'web'), logLevel: 'silent',
      preview: { host: '127.0.0.1', port: 0, strictPort: true, headers: { 'Content-Security-Policy': CSP_APLICACAO } },
    });
    const porta = servidor.httpServer.address();
    if (!porta || typeof porta === 'string') throw new Error('Prévia fictícia não iniciou.');
    endereco = `http://127.0.0.1:${porta.port}/`;
    navegador = await chromium.launch({ headless: true });
  });
  afterAll(async () => {
    if (navegador) await navegador.close();
    if (servidor) await new Promise<void>((resolve, reject) =>
      servidor.httpServer.close((erro) => erro ? reject(erro) : resolve()));
  });
  beforeEach(async () => {
    pagina = await navegador.newPage({ viewport: { width: 1366, height: 900 } });
    erros = []; buscas = []; expirarFicha = false; fichas = 0; outroUsuario = false;
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    await pagina.route('**/api/v1/**', async (rota) => {
      const req = rota.request();
      const url = new URL(req.url());
      let resposta: unknown;
      if (url.pathname === `/api/v1/servidores/${pessoas[0]}/ficha`) fichas += 1;
      if (url.pathname === `/api/v1/servidores/${pessoas[0]}/ficha` && expirarFicha) {
        expirarFicha = false;
        return rota.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"Sessão expirada."}' });
      }
      if (url.pathname === '/api/v1/auth/login' && req.method() === 'POST' && outroUsuario) {
        resposta = { usuario: { id: '55555555-5555-4555-8555-555555555555', matricula: 'OUTRO-FICTICIO',
          nome: 'Outro analista fictício', papel: 'analista', trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/auth/me' || (url.pathname === '/api/v1/auth/login' && req.method() === 'POST')) {
        resposta = { usuario: { id: '44444444-4444-4444-8444-444444444444', matricula: 'ANALISTA-FICTICIO',
          nome: 'Analista fictício', papel: 'analista', trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = situacaoSincronizacao;
      } else if (url.pathname === '/api/v1/servidores') {
        buscas.push(url.searchParams);
        // Duas pessoas: a tela fica na lista em vez de abrir a ficha direto.
        resposta = { itens: pessoas.map((id, indice) => ({
          pessoaId: id, vinculoId: id, nome: `Pessoa fictícia ${indice + 1}`, matricula: `15-${indice + 1}`,
          cpfMascarado: mascaras[indice], orgao: 'Órgão fictício', numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício',
        })), proximoCursor: null };
      } else if (url.pathname === `/api/v1/servidores/${pessoas[0]}/ficha`) {
        resposta = { pessoa: { id: pessoas[0], nome: 'Pessoa fictícia 1', cpf: cpfSintetico(920000020) },
          matriculas: [{ matricula: '15-1', matricula2: null, vinculos: [{ id: pessoas[0], numeroVinculo: 1, situacao: 'ATIVO',
            categoria: null, regimeJuridico: 'ESTATUTARIO', tipoVinculo: null, cargo: 'Cargo fictício', classe: null, nivel: null,
            referencia: 'UNICA', setor: null, orgao: 'Órgão fictício', unidadeExercicio: null, turno: null, jornadaSemanal: null,
            admissao: '2020-01-01', desligamento: null }] }], dependentes: [], totalVinculos: 1, totalHistoricoFuncional: 0 };
      } else if (url.pathname === `/api/v1/servidores/${pessoas[0]}/documentos`) {
        resposta = { itens: [], proximoCursor: null };
      } else if (url.pathname === `/api/v1/servidores/${pessoas[0]}/referencias`) {
        resposta = { pessoaId: pessoas[0], vinculoId: pessoas[0], revisaoPessoa: '1', revisaoVinculo: '1',
          cadastro: { nome: 'Pessoa fictícia 1', cpf: cpfSintetico(920000020), nascimento: null, nomeMae: null, nomePai: null,
            pisPasep: null, rgNumero: null, rgOrgao: null, rgExpedicao: null, tituloEleitor: null, endereco: null,
            matricula: '15-1', numeroVinculo: 1, situacao: 'ATIVO', regimeJuridico: null, cargo: null, classe: null, nivel: null,
            referencia: null, setor: null, orgaoCodigo: null, orgao: null, admissao: '2020-01-01', desligamento: null },
          pessoa: { Nome: 'Pessoa fictícia 1' }, registros: [], proximoCursor: null };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = { itens: [], total: 0, totalPaginas: 0, pagina: 1,
          contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 0 } };
      } else {
        erros.push(`${req.method()} ${url.pathname}`);
        return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota fictícia ausente"}' });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    await pagina.goto(endereco);
    await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).waitFor();
  });
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(erros).toEqual([]);
  });

  /** Digita o termo, pressiona Enter e devolve os parâmetros da próxima busca enviada à API. */
  async function buscar(campo: ReturnType<Page['getByRole']>, termo: string) {
    const resposta = pagina.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/servidores'
      && r.request().method() === 'GET' && new URL(r.url()).searchParams.has('q'));
    await campo.fill(termo);
    await campo.press('Enter');
    return new URL((await resposta).url()).searchParams;
  }

  it('envia CPF pontuado como tipo cpf e 11 dígitos sem tipo (CPF ou matrícula 2), só com os dígitos, sem levá-los à URL', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    for (const [termo, tipo] of [[cpfPontuado, 'cpf'], [` ${cpfPontuado} `, 'cpf'], [cpf, null]] as const) {
      const parametros = await buscar(central, termo);
      expect(parametros.get('tipo')).toBe(tipo);
      expect(parametros.get('q')).toBe(cpf);
      await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
      expect(pagina.url()).not.toContain(cpf);
      expect(pagina.url()).not.toContain(cpfPontuado);
    }
    const topo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
    const parametros = await buscar(topo, cpfPontuado);
    expect(parametros.get('tipo')).toBe('cpf');
    expect(parametros.get('q')).toBe(cpf);
  });

  it('mantém matrícula e nome e recusa CPF pontuado com dígito verificador errado sem buscar', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    for (const [termo, tipo, q] of [['15-1', 'matricula', '15-1'], ['123', 'matricula', '123'],
      ['Pessoa fictícia', 'nome', 'Pessoa fictícia'], ['12345678900', null, '12345678900']] as const) {
      const parametros = await buscar(central, termo);
      expect(parametros.get('tipo')).toBe(tipo);
      expect(parametros.get('q')).toBe(q);
    }
    const errado = `${cpfPontuado.slice(0, -1)}${(Number(cpf.at(-1)) + 1) % 10}`;
    const antes = buscas.length;
    await central.fill(errado);
    await central.press('Enter');
    await pagina.getByRole('alert').filter({ hasText: 'CPF' }).waitFor();
    expect(buscas.length).toBe(antes);
  });

  it('busca por CPF também na seleção de servidor da DTC', async () => {
    await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
    await pagina.getByRole('button', { name: 'Nova DTC', exact: true }).click();
    await pagina.getByRole('button', { name: 'DTC IPAM', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).waitFor();
    expect(await pagina.getByText(/busca do topo por nome, CPF ou matrícula/).count()).toBe(1);
    const topo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
    const parametros = await buscar(topo, cpfPontuado);
    expect(parametros.get('tipo')).toBe('cpf');
    expect(parametros.get('q')).toBe(cpf);
    await pagina.getByRole('button', { name: /^Selecionar Pessoa fictícia 1/ }).waitFor();
    expect(await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).count()).toBe(1);
  });

  it('abre o Início sem pedir pessoas à API e orienta a buscar (US1 cena 2; FR-005)', async () => {
    await pagina.waitForLoadState('networkidle');
    await pagina.getByText('Busque por nome, CPF ou matrícula', { exact: false }).first().waitFor();
    expect(buscas).toHaveLength(0);
    expect(await pagina.getByRole('heading', { name: 'Resultados', exact: true }).count()).toBe(0);
    expect(await pagina.getByRole('button', { name: 'Atualizar resultados', exact: true }).count()).toBe(0);
    expect(await pagina.getByRole('button', { name: /página de resultados/ }).count()).toBe(0);
    expect(await pagina.getByText('Vínculos em ordem de matrícula', { exact: false }).count()).toBe(0);
  });

  it('mantém o termo no campo, mostra o CPF mascarado e volta aos resultados guardados em memória (US1 cena 1)', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    const parametros = await buscar(central, 'Pessoa fictícia');
    expect(parametros.get('tipo')).toBe('nome');
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).inputValue()).toBe('Pessoa fictícia');
    for (const mascara of mascaras) await pagina.getByRole('cell', { name: mascara, exact: true }).waitFor();
    expect(await pagina.locator('main').innerText()).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    const antes = buscas.length;
    await pagina.getByRole('button', { name: /^Ver vínculos de Pessoa fictícia 1/ }).click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    await pagina.getByRole('button', { name: 'Voltar aos resultados', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(await pagina.getByRole('button', { name: /^Ver vínculos/ }).count()).toBe(2);
    expect(await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).inputValue()).toBe('Pessoa fictícia');
    expect(buscas.length).toBe(antes);
  });

  it('mostra o CPF mascarado também na seleção de servidor da DTC', async () => {
    await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
    await pagina.getByRole('button', { name: 'Nova DTC', exact: true }).click();
    await pagina.getByRole('button', { name: 'DTC IPAM', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).waitFor();
    await buscar(pagina.getByRole('textbox', { name: 'Termo de busca', exact: true }), 'Pessoa fictícia');
    for (const mascara of mascaras) await pagina.getByRole('cell', { name: mascara, exact: true }).waitFor();
  });

  // Fatia 4 (T076; FR-030; R12): estado único no lugar dos resultados e paginação única pela pilha de cursores.
  it('mostra carregando, erro com "Tentar de novo" e vazio no componente único, sem filtros nem paginação durante o estado', async () => {
    let modo: 'erro' | 'adiar' | 'vazio' = 'erro';
    let liberar: (() => void) | null = null;
    await pagina.route((url) => url.pathname === '/api/v1/servidores', async (rota) => {
      buscas.push(new URL(rota.request().url()).searchParams);
      if (modo === 'erro') return rota.fulfill({ status: 503, contentType: 'application/json',
        body: JSON.stringify({ detail: 'Serviço fictício indisponível.' }) });
      if (modo === 'adiar') await new Promise<void>((resolve) => { liberar = resolve; });
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ itens: [], proximoCursor: null }) });
    });
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    await central.fill('Pessoa inexistente');
    await central.press('Enter');
    const estado = pagina.locator('.estado-conteudo');
    const alerta = estado.getByRole('alert');
    await alerta.waitFor();
    expect(await alerta.innerText()).toContain('Serviço fictício indisponível.');
    // O botão ao lado diz o que fazer; a faixa global não é usada para a falha da lista (FR-030).
    expect(await alerta.innerText()).not.toContain('Tentar de novo');
    expect(await pagina.getByRole('alert').count()).toBe(1);
    expect(await pagina.locator('.faixa-global').count()).toBe(0);
    expect(await pagina.getByRole('button', { name: 'Atualizar resultados', exact: true }).count()).toBe(0);
    expect(await pagina.locator('.paginacao').count()).toBe(0);
    modo = 'adiar';
    await estado.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
    const carregando = pagina.locator('.estado-conteudo[role="status"]');
    await carregando.waitFor();
    expect(await carregando.innerText()).toMatch(/Buscando/);
    expect(await pagina.locator('.paginacao').count()).toBe(0);
    modo = 'vazio';
    await expect.poll(() => liberar !== null).toBe(true);
    liberar!();
    const vazio = pagina.locator('.estado-conteudo.vazio');
    await vazio.waitFor();
    expect(await vazio.innerText()).toContain('Nenhum vínculo encontrado');
    expect(await vazio.innerText()).toContain('Confira o termo');
    expect(await pagina.getByRole('alert').count()).toBe(0);
  });

  it('pagina os resultados com "‹ Anterior · 51–100 · Próxima ›" e volta pela pilha de cursores', async () => {
    const cursores = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'];
    await pagina.route((url) => url.pathname === '/api/v1/servidores', async (rota) => {
      const consulta = new URL(rota.request().url()).searchParams;
      buscas.push(consulta);
      const cursor = consulta.get('cursor');
      const indice = cursor === null ? 0 : cursores.indexOf(cursor) + 1;
      const itens = Array.from({ length: 50 }, (_, i) => {
        const id = `bbbbbbbb-0000-4000-8000-${String(indice * 100 + i + 1).padStart(12, '0')}`;
        return { pessoaId: id, vinculoId: id, nome: `Pessoa fictícia ${indice + 1}-${i + 1}`, matricula: `P${indice + 1}-${i + 1}`,
          cpfMascarado: mascaras[0], orgao: 'Órgão fictício', numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício' };
      });
      return rota.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ itens, proximoCursor: cursores[indice] ?? null }) });
    });
    const texto = async () => (await pagina.locator('.paginacao').textContent())?.replace(/\s+/g, ' ').trim();
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    await buscar(central, 'Pessoa fictícia');
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 1-1', exact: true }).waitFor();
    expect(await texto()).toBe('‹ Anterior · 1–50 · Próxima ›');
    const anterior = pagina.locator('.paginacao').getByRole('button', { name: 'Anterior', exact: true });
    const proxima = pagina.locator('.paginacao').getByRole('button', { name: 'Próxima', exact: true });
    expect(await anterior.isDisabled()).toBe(true);
    await proxima.click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 2-1', exact: true }).waitFor();
    expect(await texto()).toBe('‹ Anterior · 51–100 · Próxima ›');
    expect(buscas.at(-1)?.get('cursor')).toBe(cursores[0]);
    await proxima.click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 3-1', exact: true }).waitFor();
    expect(await texto()).toBe('‹ Anterior · 101–150 · Próxima ›');
    expect(await proxima.isDisabled()).toBe(true);
    await anterior.click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 2-1', exact: true }).waitFor();
    expect(buscas.at(-1)?.get('cursor')).toBe(cursores[0]);
    expect(await texto()).toBe('‹ Anterior · 51–100 · Próxima ›');
    await anterior.click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 1-1', exact: true }).waitFor();
    expect(buscas.at(-1)?.has('cursor')).toBe(false);
    expect(await anterior.isDisabled()).toBe(true);
    expect(await pagina.getByRole('button', { name: /página de resultados/ }).count()).toBe(0);
  });

  // Fatia 5 (T098; caso-limite "PDF que falhou"): as linhas de "Documentos deste servidor" abrem o documento;
  // a emissão abre com a situação do PDF pelo componente único.
  it('abre o documento pela linha de "Documentos deste servidor" e mostra "PDF falhou; nova tentativa automática"', async () => {
    const emitidoId = '66666666-6666-4666-8666-666666666666';
    const alheioId = '88888888-8888-4888-8888-888888888888';
    const emissaoId = '77777777-7777-4777-8777-777777777777';
    const vinculo = pessoas[0];
    const configuracao = { perfil: 'analista' as const, estado: 'dados' as const, viewport: { width: 1366, height: 900 }, zoom: 1 };
    const previa = previaDtc(configuracao, 'DTC_INSS', false, false);
    await pagina.route((url) => url.pathname === `/api/v1/servidores/${pessoas[0]}/documentos`, (rota) => rota.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ itens: [
        { id: emitidoId, vinculoId: vinculo, matricula: '15-1', numeroVinculo: 1, tipo: 'DTC_IPAM', situacao: 'emitido',
          atualizadoEm: '2026-01-02T12:00:00.000Z', numero: 'N° 5/2026', emissaoId, abrivel: true, falhaPdf: 'nova_tentativa' },
        { id: documentoDtcId, vinculoId: vinculo, matricula: '15-1', numeroVinculo: 1, tipo: 'DTC_INSS', situacao: 'rascunho',
          atualizadoEm: '2026-01-03T12:00:00.000Z', numero: null, emissaoId: null, abrivel: true, falhaPdf: null },
        // Rascunho de outro autor: a ficha o lista, mas a lista desta sessão não o mostra (abrivel = false).
        { id: alheioId, vinculoId: vinculo, matricula: '15-1', numeroVinculo: 1, tipo: 'DTC_COMISSIONADO', situacao: 'rascunho',
          atualizadoEm: '2026-01-04T12:00:00.000Z', numero: null, emissaoId: null, abrivel: false, falhaPdf: null },
      ], proximoCursor: null }) }));
    await pagina.route((url) => url.pathname === `/api/v1/emissoes/${emissaoId}`, (rota) => rota.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({
        emissaoId, documentoId: emitidoId, tipo: 'DTC_IPAM', numero: 'N° 5/2026', emitidoEm: '2026-01-02T12:00:00.000Z',
        emitidoPorNome: 'Emitente fictício', status: 'emitido', canceladoEm: null,
        pdf: { status: 'falhou', tentativas: 1, erro: 'Erro fictício.', disponivel: false },
        autorNome: 'Analista fictício', conferencia: 'sem_conferencia', conferidoPorNome: null, conferidoEm: null }) }));
    const listas: URLSearchParams[] = [];
    await pagina.route((url) => url.pathname === '/api/v1/documentos/lista', (rota) => {
      const consulta = new URL(rota.request().url()).searchParams;
      listas.push(consulta);
      const itens = consulta.get('grupo') === 'DTC' && consulta.get('aba') === 'rascunhos' ? [{
        id: documentoDtcId, pessoaId: pessoas[0], vinculoId: vinculo, tipo: 'DTC_INSS', nome: previa.documento.nome,
        matricula: previa.documento.matricula, numeroVinculo: 1, autorNome: 'Analista fictício', situacao: 'rascunhos', revisao: 1,
        atualizadoEm: '2026-01-03T12:00:00.000Z', somenteLeitura: false, conferenciaDof: null,
        acoes: { editar: true, conferir: true, devolver: false, emitir: true, retirarEncaminhamento: false },
        encaminhamento: null, devolucao: null, conferencia: null, emissao: null,
      }] : [];
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ itens, total: itens.length,
        totalPaginas: itens.length ? 1 : 0, pagina: 1, contagens: { rascunhos: itens.length, encaminhadas: 0, devolvidas: 0, conferidas: 0 } }) });
    });
    await pagina.route((url) => url.pathname === `/api/v1/dtc/${documentoDtcId}/previa`, (rota) => rota.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify(previa) }));

    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('button', { name: /^Ver vínculos de Pessoa fictícia 1/ }).click();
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
    await expect.poll(() => pagina.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''))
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
    expect(listas.some((consulta) => consulta.get('grupo') === 'DTC' && consulta.get('aba') === 'rascunhos')).toBe(true);
    expect(pagina.url()).not.toContain(pessoas[0]);
    // Voltar leva de volta à ficha (que volta a ler a ficha), Avançar reabre o documento.
    await pagina.goBack();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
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
    await pagina.route((url) => url.pathname === `/api/v1/servidores/${pessoas[0]}/documentos`, (rota) => rota.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ itens: [
        { id: conferidoId, vinculoId: pessoas[0], matricula: '15-1', numeroVinculo: 1, tipo: 'DTC_IPAM', situacao: 'conferido',
          atualizadoEm: '2026-01-02T12:00:00.000Z', numero: null, emissaoId: null, abrivel: true, falhaPdf: null },
      ], proximoCursor: null }) }));
    await pagina.route((url) => url.pathname === '/api/v1/documentos/lista', (rota) => rota.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ itens: [], total: 0, totalPaginas: 0, pagina: 1,
        contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 0 } }) }));

    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('button', { name: /^Ver vínculos de Pessoa fictícia 1/ }).click();
    await pagina.getByRole('region', { name: 'Documentos deste servidor' }).getByRole('button', { name: /^Abrir DTC IPAM/ }).click();
    const aviso = pagina.getByText(DOCUMENTO_NAO_ACHADO, { exact: true });
    await aviso.waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/dtcs/conferidas?tipo=DTC_IPAM');
    expect(await aviso.getAttribute('class')).toBe('aviso');
    expect(DOCUMENTO_NAO_ACHADO).not.toMatch(/paginação|ordenação/);
    expect(erros).toEqual([]);
  });

  // Fatia 6 (T110; US1 cenas 4 e 5; FR-001, FR-002; P1 aceita em 27/11/2026; contracts/rotas-web.md §1 e §4).
  it('mantém resultados e ficha no Voltar e no Avançar, a ficha no F5, e pede a busca de novo depois do F5 nos resultados', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    expect(await pagina.title()).toBe('Início · SisDoc');
    await buscar(central, 'Pessoa fictícia');
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
    expect(await pagina.title()).toBe('Resultados da busca · SisDoc');
    const antes = buscas.length;
    await pagina.getByRole('button', { name: /^Ver vínculos de Pessoa fictícia 1/ }).click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    expect(await pagina.title()).toBe('Ficha do servidor · SisDoc');
    // Voltar: a lista volta da memória da aba, sem nova busca, com o foco na linha de origem.
    await pagina.goBack();
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
    expect(await pagina.getByRole('button', { name: /^Ver vínculos/ }).count()).toBe(2);
    expect(buscas.length).toBe(antes);
    await expect.poll(() => pagina.evaluate(() => document.activeElement?.getAttribute('data-vinculo') ?? '')).toBe(pessoas[0]);
    // Avançar: a ficha volta.
    await pagina.goForward();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    // F5 na ficha: mesma ficha e mesmo vínculo, lidos de novo pela API.
    const lidas = fichas;
    await pagina.reload();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    expect(fichas).toBe(lidas + 1);
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    // Depois do F5 o termo não existe mais (só a memória da aba o guardava): os resultados pedem a busca de novo.
    await pagina.goBack();
    await pagina.getByText('Faça a busca de novo', { exact: false }).first().waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
    expect(buscas.length).toBe(antes);
    expect(await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).inputValue()).toBe('');
    // Nem o termo nem o CPF ficam no endereço, no título ou no armazenamento do navegador.
    const guardado = await pagina.evaluate(() => JSON.stringify([location.href, document.title, { ...localStorage },
      { ...sessionStorage }, history.state]));
    expect(guardado).not.toContain('Pessoa');
    expect(guardado).not.toMatch(/\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2}/);
  });

  it('mantém a página dos resultados no Voltar, com a pilha de cursores no history.state', async () => {
    const cursores = ['aaaaaaaa-0000-4000-8000-000000000001'];
    await pagina.route((url) => url.pathname === '/api/v1/servidores', async (rota) => {
      const consulta = new URL(rota.request().url()).searchParams;
      buscas.push(consulta);
      const indice = consulta.get('cursor') === null ? 0 : 1;
      const itens = Array.from({ length: 50 }, (_, i) => {
        const id = i === 0 && indice === 1 ? pessoas[0] : `bbbbbbbb-0000-4000-8000-${String(indice * 100 + i + 1).padStart(12, '0')}`;
        return { pessoaId: id, vinculoId: id, nome: `Pessoa fictícia ${indice + 1}-${i + 1}`, matricula: `P${indice + 1}-${i + 1}`,
          cpfMascarado: mascaras[0], orgao: 'Órgão fictício', numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício' };
      });
      return rota.fulfill({ status: 200, contentType: 'application/json',
        body: JSON.stringify({ itens, proximoCursor: cursores[indice] ?? null }) });
    });
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 1-1', exact: true }).waitFor();
    await pagina.locator('.paginacao').getByRole('button', { name: 'Próxima', exact: true }).click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 2-1', exact: true }).waitFor();
    expect(await pagina.evaluate(() => JSON.stringify(history.state))).toContain(cursores[0]);
    const antes = buscas.length;
    await pagina.getByRole('button', { name: /^Ver vínculos de Pessoa fictícia 2-1,/ }).click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    await pagina.goBack();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 2-1', exact: true }).waitFor();
    expect(await pagina.locator('.paginacao').textContent()).toContain('51–100');
    expect(buscas.length).toBe(antes);
    // O history.state só leva identificadores: nenhum nome nem termo.
    expect(await pagina.evaluate(() => JSON.stringify(history.state))).not.toMatch(/Pessoa|fict/i);
  });

  it('mostra "Sem acesso" na rota restrita, com "Voltar ao Início", sem mudar o endereço', async () => {
    await pagina.goto(`${endereco}#/admin/usuarios`);
    await pagina.getByRole('heading', { name: 'Sem acesso', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/admin/usuarios');
    expect(await pagina.title()).toBe('Sem acesso · SisDoc');
    await pagina.goto(`${endereco}#/dados/importacoes`);
    await pagina.getByRole('heading', { name: 'Sem acesso', exact: true }).waitFor();
    await pagina.getByRole('button', { name: 'Voltar ao Início', exact: true }).click();
    await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/inicio');
    // Rota desconhecida vai para o Início.
    await pagina.goto(`${endereco}#/rota-inexistente`);
    await expect.poll(() => new URL(pagina.url()).hash).toBe('#/inicio');
  });

  it('volta ao mesmo endereço depois do login por sessão expirada', async () => {
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    expirarFicha = true;
    await pagina.getByRole('button', { name: /^Ver vínculos de Pessoa fictícia 1/ }).click();
    await pagina.getByRole('button', { name: 'Entrar', exact: true }).waitFor();
    await pagina.getByText('A sessão expirou', { exact: false }).first().waitFor();
    const hash = `#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`;
    expect(new URL(pagina.url()).hash).toBe(hash);
    await pagina.getByLabel('Matrícula', { exact: true }).fill('ANALISTA-FICTICIO');
    await pagina.getByLabel('Senha', { exact: true }).fill('SenhaFicticia!123');
    await pagina.getByRole('button', { name: 'Entrar', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(hash);
    expect(await pagina.title()).toBe('Ficha do servidor · SisDoc');
  });

  // Revisão da fatia 6 (LGPD): no computador compartilhado, quem entra depois da sessão expirada de outro usuário
  // começa pelo Início; a ficha da sessão anterior não abre nem é lida pela API em nome de quem entrou.
  it('leva ao Início, sem abrir a ficha anterior, quando outro usuário entra depois da sessão expirada', async () => {
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    expirarFicha = true;
    await pagina.getByRole('button', { name: /^Ver vínculos de Pessoa fictícia 1/ }).click();
    await pagina.getByRole('button', { name: 'Entrar', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    const lidas = fichas;
    outroUsuario = true;
    await pagina.getByLabel('Matrícula', { exact: true }).fill('OUTRO-FICTICIO');
    await pagina.getByLabel('Senha', { exact: true }).fill('SenhaFicticia!123');
    await pagina.getByRole('button', { name: 'Entrar', exact: true }).click();
    await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/inicio');
    expect(await pagina.title()).toBe('Início · SisDoc');
    await pagina.waitForLoadState('networkidle');
    expect(fichas).toBe(lidas);
    expect(await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).count()).toBe(0);
    expect(await pagina.evaluate(() => JSON.stringify(history.state ?? null))).not.toContain('pessoaNova');
  });

  // Revisão da fatia 6 (glossário da auditoria, §6 "Foco"): a troca de tela dentro do cadastro (Início → Resultados →
  // Ficha) leva o foco ao título da tela nova, também pelo teclado.
  it('leva o foco ao título dos resultados na busca e ao da ficha ao abrir pelo teclado', async () => {
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    const tituloFocado = () => pagina.evaluate(() => document.activeElement?.tagName === 'H2' ? document.activeElement.textContent : '');
    await expect.poll(tituloFocado).toBe('Resultados da busca');
    // Busca nova já nos resultados, pelo campo da tela (que é remontado): o foco volta ao título.
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await expect.poll(tituloFocado).toBe('Resultados da busca');
    const abrir = pagina.getByRole('button', { name: /^Ver vínculos de Pessoa fictícia 1/ });
    await abrir.focus();
    await abrir.press('Enter');
    await expect.poll(tituloFocado).toBe('Ficha do servidor');
  });
});
