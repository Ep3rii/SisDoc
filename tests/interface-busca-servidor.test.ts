// Busca de servidor pela tela (spec 001): CPF digitado com ou sem pontuação vai para a API como tipo 'cpf'
// e só com os dígitos; matrícula e nome continuam inferidos. Dados exclusivamente sintéticos.
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { mascararCpf } from '@sisdoc/contratos';
import { preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { consultaReferenciaValida } from './apoio/consulta-referencia';
import { documentoId as documentoDtcId, previaDtc } from './visual/fixtures';
import { respostaDoInicio, rotaDoInicio } from './apoio/inicio-simulado';
/** Aviso neutro de documento pedido pela ficha e não achado (DOCUMENTO_NAO_ACHADO no glossário da web). */
const DOCUMENTO_NAO_ACHADO =
  'O documento pedido não está na primeira página desta aba ou não está mais disponível para esta sessão.';

const csrf = 'a'.repeat(43);
const pessoas = ['11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999'];
const cpf = cpfSintetico(920000011);
const cpfPontuado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
/** A API devolve só o CPF mascarado na busca (D8). */
const mascaras = [0, 1].map((indice) => {
  const completo = cpfSintetico(920000020 + indice);
  return `***.${completo.slice(3, 6)}.${completo.slice(6, 9)}-**`;
});
const situacaoSincronizacao = {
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
    buscas = [];
    expirarFicha = false;
    fichas = 0;
    outroUsuario = false;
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
        resposta = {
          usuario: {
            id: '55555555-5555-4555-8555-555555555555',
            matricula: 'OUTRO-FICTICIO',
            nome: 'Outro analista fictício',
            papel: 'analista',
            trocaSenhaObrigatoria: false,
          },
          csrf,
        };
      } else if (
        url.pathname === '/api/v1/auth/me' ||
        (url.pathname === '/api/v1/auth/login' && req.method() === 'POST')
      ) {
        resposta = {
          usuario: {
            id: '44444444-4444-4444-8444-444444444444',
            matricula: 'ANALISTA-FICTICIO',
            nome: 'Analista fictício',
            papel: 'analista',
            trocaSenhaObrigatoria: false,
          },
          csrf,
        };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = situacaoSincronizacao;
      } else if (url.pathname === '/api/v1/servidores') {
        buscas.push(url.searchParams);
        // Duas pessoas: a tela fica na lista em vez de abrir a ficha direto.
        resposta = {
          itens: pessoas.map((id, indice) => ({
            pessoaId: id,
            vinculoId: id,
            nome: `Pessoa fictícia ${indice + 1}`,
            matricula: `15-${indice + 1}`,
            cpfMascarado: mascaras[indice],
            orgao: 'Órgão fictício',
            numeroVinculo: 1,
            situacao: 'ATIVO',
            cargo: 'Cargo fictício',
          })),
          proximoCursor: null,
        };
      } else if (url.pathname === `/api/v1/servidores/${pessoas[0]}/ficha`) {
        resposta = {
          pessoa: { id: pessoas[0], nome: 'Pessoa fictícia 1', cpf: cpfSintetico(920000020) },
          matriculas: [
            {
              matricula: '15-1',
              matricula2: null,
              vinculos: [
                {
                  id: pessoas[0],
                  numeroVinculo: 1,
                  situacao: 'ATIVO',
                  categoria: null,
                  regimeJuridico: 'ESTATUTARIO',
                  tipoVinculo: null,
                  cargo: 'Cargo fictício',
                  classe: null,
                  nivel: null,
                  referencia: 'UNICA',
                  setor: null,
                  orgao: 'Órgão fictício',
                  unidadeExercicio: null,
                  turno: null,
                  jornadaSemanal: null,
                  admissao: '2020-01-01',
                  desligamento: null,
                },
              ],
            },
          ],
          dependentes: [],
          totalVinculos: 1,
          totalHistoricoFuncional: 0,
        };
      } else if (url.pathname === `/api/v1/servidores/${pessoas[0]}/documentos`) {
        resposta = { itens: [], proximoCursor: null };
      } else if (url.pathname === `/api/v1/servidores/${pessoas[0]}/referencias`) {
        resposta = {
          pessoaId: pessoas[0],
          vinculoId: pessoas[0],
          revisaoPessoa: '1',
          revisaoVinculo: '1',
          cadastro: {
            nome: 'Pessoa fictícia 1',
            cpf: cpfSintetico(920000020),
            nascimento: null,
            nomeMae: null,
            nomePai: null,
            pisPasep: null,
            rgNumero: null,
            rgOrgao: null,
            rgExpedicao: null,
            tituloEleitor: null,
            endereco: null,
            matricula: '15-1',
            numeroVinculo: 1,
            situacao: 'ATIVO',
            regimeJuridico: null,
            cargo: null,
            classe: null,
            nivel: null,
            referencia: null,
            setor: null,
            orgaoCodigo: null,
            orgao: null,
            admissao: '2020-01-01',
            desligamento: null,
          },
          pessoa: { Nome: 'Pessoa fictícia 1' },
          registros: [],
          proximoCursor: null,
        };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = {
          itens: [],
          total: 0,
          totalPaginas: 0,
          pagina: 1,
          contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 0 },
        };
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
    await pagina.goto(endereco);
    await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).waitFor();
  });
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(erros).toEqual([]);
  });

  /** Digita o termo, pressiona Enter e devolve os parâmetros da próxima busca enviada à API. */
  async function buscar(campo: ReturnType<Page['getByRole']>, termo: string) {
    const resposta = pagina.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/v1/servidores' &&
        r.request().method() === 'GET' &&
        new URL(r.url()).searchParams.has('q'),
    );
    await campo.fill(termo);
    await campo.press('Enter');
    return new URL((await resposta).url()).searchParams;
  }

  it('envia CPF pontuado como tipo cpf e 11 dígitos sem tipo (CPF ou matrícula 2), só com os dígitos, sem levá-los à URL', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    for (const [termo, tipo] of [
      [cpfPontuado, 'cpf'],
      [` ${cpfPontuado} `, 'cpf'],
      [cpf, null],
    ] as const) {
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
    for (const [termo, tipo, q] of [
      ['15-1', 'matricula', '15-1'],
      ['123', 'matricula', '123'],
      ['Pessoa fictícia', 'nome', 'Pessoa fictícia'],
      ['12345678900', null, '12345678900'],
    ] as const) {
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
    expect(await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).inputValue()).toBe(
      'Pessoa fictícia',
    );
    for (const mascara of mascaras) await pagina.getByRole('cell', { name: mascara, exact: true }).waitFor();
    expect(await pagina.locator('main').innerText()).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    const antes = buscas.length;
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    await pagina.getByRole('button', { name: 'Voltar aos resultados', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(await pagina.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(2);
    expect(await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).inputValue()).toBe(
      'Pessoa fictícia',
    );
    expect(buscas.length).toBe(antes);
  });

  // Fatia 4 (T076; FR-030; R12): estado único no lugar dos resultados e paginação única pela pilha de cursores.
  it('mostra carregando, erro com "Tentar de novo" e vazio no componente único, sem filtros nem paginação durante o estado', async () => {
    let modo: 'erro' | 'adiar' | 'vazio' = 'erro';
    let liberar: (() => void) | null = null;
    await pagina.route(
      (url) => url.pathname === '/api/v1/servidores',
      async (rota) => {
        buscas.push(new URL(rota.request().url()).searchParams);
        if (modo === 'erro')
          return rota.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ detail: 'Serviço fictício indisponível.' }),
          });
        if (modo === 'adiar')
          await new Promise<void>((resolve) => {
            liberar = resolve;
          });
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ itens: [], proximoCursor: null }),
        });
      },
    );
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
    await pagina.route(
      (url) => url.pathname === '/api/v1/servidores',
      async (rota) => {
        const consulta = new URL(rota.request().url()).searchParams;
        buscas.push(consulta);
        const cursor = consulta.get('cursor');
        const indice = cursor === null ? 0 : cursores.indexOf(cursor) + 1;
        const itens = Array.from({ length: 50 }, (_, i) => {
          const id = `bbbbbbbb-0000-4000-8000-${String(indice * 100 + i + 1).padStart(12, '0')}`;
          return {
            pessoaId: id,
            vinculoId: id,
            nome: `Pessoa fictícia ${indice + 1}-${i + 1}`,
            matricula: `P${indice + 1}-${i + 1}`,
            cpfMascarado: mascaras[0],
            orgao: 'Órgão fictício',
            numeroVinculo: 1,
            situacao: 'ATIVO',
            cargo: 'Cargo fictício',
          };
        });
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ itens, proximoCursor: cursores[indice] ?? null }),
        });
      },
    );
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
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    expect(await pagina.title()).toBe('Ficha do servidor · SisDoc');
    // Voltar: a lista volta da memória da aba, sem nova busca, com o foco na linha de origem.
    await pagina.goBack();
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
    expect(await pagina.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(2);
    expect(buscas.length).toBe(antes);
    await expect
      .poll(() => pagina.evaluate(() => document.activeElement?.getAttribute('data-vinculo') ?? ''))
      .toBe(pessoas[0]);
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
    const guardado = await pagina.evaluate(() =>
      JSON.stringify([location.href, document.title, { ...localStorage }, { ...sessionStorage }, history.state]),
    );
    expect(guardado).not.toContain('Pessoa');
    // Fatia 8: os UUIDs de "Continuar de onde parei" (sequências de dígitos) não contam como CPF.
    expect(guardado.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'UUID')).not.toMatch(
      /\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2}/,
    );
  });

  it('mantém a página dos resultados no Voltar, com a pilha de cursores no history.state', async () => {
    const cursores = ['aaaaaaaa-0000-4000-8000-000000000001'];
    await pagina.route(
      (url) => url.pathname === '/api/v1/servidores',
      async (rota) => {
        const consulta = new URL(rota.request().url()).searchParams;
        buscas.push(consulta);
        const indice = consulta.get('cursor') === null ? 0 : 1;
        const itens = Array.from({ length: 50 }, (_, i) => {
          const id =
            i === 0 && indice === 1
              ? pessoas[0]
              : `bbbbbbbb-0000-4000-8000-${String(indice * 100 + i + 1).padStart(12, '0')}`;
          return {
            pessoaId: id,
            vinculoId: id,
            nome: `Pessoa fictícia ${indice + 1}-${i + 1}`,
            matricula: `P${indice + 1}-${i + 1}`,
            cpfMascarado: mascaras[0],
            orgao: 'Órgão fictício',
            numeroVinculo: 1,
            situacao: 'ATIVO',
            cargo: 'Cargo fictício',
          };
        });
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ itens, proximoCursor: cursores[indice] ?? null }),
        });
      },
    );
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 1-1', exact: true }).waitFor();
    await pagina.locator('.paginacao').getByRole('button', { name: 'Próxima', exact: true }).click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 2-1', exact: true }).waitFor();
    expect(await pagina.evaluate(() => JSON.stringify(history.state))).toContain(cursores[0]);
    const antes = buscas.length;
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 2-1,/ }).click();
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
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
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
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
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
    const tituloFocado = () =>
      pagina.evaluate(() => (document.activeElement?.tagName === 'H2' ? document.activeElement.textContent : ''));
    await expect.poll(tituloFocado).toBe('Resultados da busca');
    // Busca nova já nos resultados, pelo campo da tela (que é remontado): o foco volta ao título.
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await expect.poll(tituloFocado).toBe('Resultados da busca');
    const abrir = pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ });
    await abrir.focus();
    await abrir.press('Enter');
    await expect.poll(tituloFocado).toBe('Ficha do servidor');
  });

  // Fatia 7 (T120; FR-006): resultados agrupados por pessoa, com o CPF mascarado e os vínculos como etiquetas.
  it('agrupa os resultados por pessoa, com o CPF mascarado e os vínculos como etiquetas que abrem a ficha no vínculo', async () => {
    const segundoVinculo = 'cccccccc-0000-4000-8000-000000000002';
    await pagina.route(
      (url) => url.pathname === '/api/v1/servidores',
      (rota) => {
        buscas.push(new URL(rota.request().url()).searchParams);
        const base = { orgao: 'Órgão fictício', situacao: 'ATIVO', cargo: 'Cargo fictício' };
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            itens: [
              {
                ...base,
                pessoaId: pessoas[0],
                vinculoId: pessoas[0],
                nome: 'Pessoa fictícia 1',
                cpfMascarado: mascaras[0],
                matricula: '15-1',
                numeroVinculo: 1,
              },
              {
                ...base,
                pessoaId: pessoas[0],
                vinculoId: segundoVinculo,
                nome: 'Pessoa fictícia 1',
                cpfMascarado: mascaras[0],
                matricula: '15-1',
                numeroVinculo: 2,
                cargo: 'Outro cargo fictício',
                situacao: 'INATIVO',
              },
              {
                ...base,
                pessoaId: pessoas[1],
                vinculoId: pessoas[1],
                nome: 'Pessoa fictícia 2',
                cpfMascarado: mascaras[1],
                matricula: '15-2',
                numeroVinculo: 1,
              },
            ],
            proximoCursor: null,
          }),
        });
      },
    );
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    const linhas = pagina.locator('.tabela tbody tr');
    // Uma linha por pessoa, com as duas etiquetas de vínculo na mesma linha.
    expect(await linhas.count()).toBe(2);
    const primeira = linhas.filter({ hasText: 'Pessoa fictícia 1' });
    expect(await primeira.getByRole('cell', { name: mascaras[0], exact: true }).count()).toBe(1);
    expect(await primeira.getByRole('button').count()).toBe(2);
    expect(await primeira.innerText()).toContain('15-1 · vínculo 2 · Outro cargo fictício · INATIVO');
    await pagina.getByText('2 pessoas nesta página', { exact: false }).waitFor();
    expect(await pagina.locator('main').innerText()).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    await primeira
      .getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1, matrícula 15-1, vínculo 2/ })
      .click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${segundoVinculo}`);
  });

  it('abre a ficha direto na busca por CPF ou matrícula de uma só pessoa, sem escolher vínculo quando ela tem mais de um (FR-006)', async () => {
    let vinculos = 1;
    await pagina.route(
      (url) => url.pathname === '/api/v1/servidores',
      (rota) => {
        buscas.push(new URL(rota.request().url()).searchParams);
        const itens = Array.from({ length: vinculos }, (_, i) => ({
          pessoaId: pessoas[0],
          vinculoId: i ? `cccccccc-0000-4000-8000-00000000000${i}` : pessoas[0],
          nome: 'Pessoa fictícia 1',
          cpfMascarado: mascaras[0],
          matricula: '15-1',
          numeroVinculo: i + 1,
          situacao: 'ATIVO',
          cargo: 'Cargo fictício',
          orgao: null,
        }));
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ itens, proximoCursor: null }),
        });
      },
    );
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    await buscar(central, '15-1');
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    // Mais de um vínculo: a ficha abre sem vínculo escolhido, e a faixa pede a escolha (auditoria, objetivo (a)).
    vinculos = 2;
    await pagina.getByRole('button', { name: 'Início', exact: true }).click();
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), cpfPontuado);
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}`);
    // Por nome, mesmo com uma só pessoa, a lista continua (FR-006 fala de CPF ou matrícula).
    await pagina.getByRole('button', { name: 'Início', exact: true }).click();
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
  });

  // Fatia 7 (T120; FR-007, FR-008, FR-009; US1 cena 3).
  it('monta a faixa fixa e as 5 abas; filtra o funcional por Férias com rótulos legíveis e agrupa o financeiro sem somatório', async () => {
    const consultas: URLSearchParams[] = [];
    const funcional = [
      {
        id: '1',
        campos: {
          tipo: 'FERIAS',
          data_inicio: '2023-01-10',
          data_fim: '2023-02-08',
          dias: '30',
          codigo_ocorrencia: null,
          portaria: '12/2023',
          aquisitivo_inicio: '2021-03-01',
          aquisitivo_fim: '2022-02-28',
          situacao: 'GOZADAS',
          terco_constitucional: 'S',
          evento_setor: null,
          evento_cargo: null,
          evento_referencia: null,
          evento_jornada_semanal: null,
          descricao: null,
          observacao: null,
        },
      },
      {
        id: '2',
        campos: {
          tipo: 'FALTA',
          data_inicio: '2023-05-02',
          data_fim: '2023-05-02',
          dias: '1',
          codigo_ocorrencia: 'F01',
          portaria: null,
          aquisitivo_inicio: null,
          aquisitivo_fim: null,
          situacao: null,
          terco_constitucional: null,
          evento_setor: null,
          evento_cargo: null,
          evento_referencia: null,
          evento_jornada_semanal: null,
          descricao: 'Falta fictícia',
          observacao: null,
        },
      },
      {
        id: '3',
        campos: {
          tipo: 'LICENCA_PREMIO',
          data_inicio: '2023-08-01',
          data_fim: '2023-10-29',
          dias: '90',
          codigo_ocorrencia: null,
          portaria: '40/2023',
          aquisitivo_inicio: null,
          aquisitivo_fim: null,
          situacao: null,
          terco_constitucional: null,
          evento_setor: null,
          evento_cargo: null,
          evento_referencia: null,
          evento_jornada_semanal: null,
          descricao: null,
          observacao: null,
        },
      },
      {
        id: '4',
        campos: {
          tipo: 'FERIAS',
          data_inicio: '2024-01-15',
          data_fim: '2024-01-29',
          dias: '15',
          codigo_ocorrencia: null,
          portaria: null,
          aquisitivo_inicio: '2022-03-01',
          aquisitivo_fim: '2023-02-28',
          situacao: 'PARCIAL',
          terco_constitucional: 'N',
          evento_setor: null,
          evento_cargo: null,
          evento_referencia: null,
          evento_jornada_semanal: null,
          descricao: null,
          observacao: null,
        },
      },
    ];
    const financeiro = ['SALARIO', 'COMISSAO', 'VANTAGEM'].map((tipo, i) => ({
      id: String(10 + i),
      campos: {
        tipo,
        data_inicio: `2024-0${i + 1}-01`,
        data_fim: null,
        referencia: 'R1',
        vigencia_tabela: null,
        codigo: `C${i}`,
        simbolo: null,
        descricao: `Rubrica fictícia ${i + 1}`,
        valor: ['1234.50', '987.00', '15000.05'][i],
        observacao: null,
      },
    }));
    await pagina.route(
      (url) => url.pathname === `/api/v1/servidores/${pessoas[0]}/referencias`,
      (rota) => {
        const url = rota.request().url();
        const consulta = new URL(url).searchParams;
        consultas.push(consulta);
        if (!consultaReferenciaValida(url))
          return rota.fulfill({
            status: 400,
            contentType: 'application/json',
            body: '{"detail":"Consulta inválida."}',
          });
        const filtro = consulta.get('tipoRegistro');
        const fonte = consulta.get('tipo') === 'historico_financeiro' ? financeiro : funcional;
        const registros = fonte.filter((registro) => !filtro || registro.campos.tipo === filtro);
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            pessoaId: pessoas[0],
            vinculoId: pessoas[0],
            revisaoPessoa: '1',
            revisaoVinculo: '1',
            cadastro: {
              nome: 'Pessoa fictícia 1',
              cpf: cpfSintetico(920000020),
              nascimento: null,
              nomeMae: null,
              nomePai: null,
              pisPasep: null,
              rgNumero: null,
              rgOrgao: null,
              rgExpedicao: null,
              tituloEleitor: null,
              endereco: null,
              matricula: '15-1',
              numeroVinculo: 1,
              situacao: 'ATIVO',
              regimeJuridico: null,
              cargo: null,
              classe: null,
              nivel: null,
              referencia: null,
              setor: null,
              orgaoCodigo: null,
              orgao: null,
              admissao: '2020-01-01',
              desligamento: null,
            },
            pessoa: { Nome: 'Pessoa fictícia 1' },
            registros,
            proximoCursor: null,
          }),
        });
      },
    );
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    // Faixa fixa: nome, CPF mascarado (D8), vínculo, Nova DOF, Nova DTC ▾ e "a partir da última emitida".
    const faixa = pagina.locator('.faixa-ficha');
    expect(await faixa.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
    expect(await faixa.innerText()).toContain(mascaras[0]);
    expect(await faixa.getByRole('combobox', { name: 'Vínculo', exact: true }).inputValue()).toBe(pessoas[0]);
    for (const nome of ['Nova DOF', 'Nova DTC', 'Nova DOF a partir da última emitida']) {
      expect(await faixa.getByRole('button', { name: nome, exact: true }).isEnabled(), nome).toBe(true);
    }
    await faixa.getByRole('button', { name: 'Nova DTC', exact: true }).click();
    const tipos = faixa.getByRole('group', { name: 'Tipo da nova DTC' });
    expect(await tipos.getByRole('button').allInnerTexts()).toEqual([
      'Nova DTC IPAM',
      'Nova DTC Comissionado',
      'Nova DTC INSS',
    ]);
    // LGPD: fora do cadastro completo (recolhido, lido só quando aberto), a ficha não mostra o CPF inteiro.
    const cpfFicha = cpfSintetico(920000020);
    expect(await pagina.locator('main').innerText()).not.toContain(cpfFicha);
    expect(await pagina.locator('main').innerText()).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    expect(consultas).toHaveLength(0);
    // Abas com papel tab/tablist, na ordem do FR-007; Resumo selecionada.
    const lista = pagina.getByRole('tablist', { name: 'Abas da ficha', exact: true });
    expect(await lista.getByRole('tab').allInnerTexts()).toEqual([
      'Resumo',
      'Histórico funcional',
      'Histórico financeiro',
      'Dependentes',
      'Documentos',
    ]);
    expect(await lista.getByRole('tab', { name: 'Resumo', exact: true }).getAttribute('aria-selected')).toBe('true');
    // Teclado: seta para a direita leva ao Histórico funcional; a aba vai ao endereço por replaceState.
    const entradas = await pagina.evaluate(() => history.length);
    await lista.getByRole('tab', { name: 'Resumo', exact: true }).focus();
    await pagina.keyboard.press('ArrowRight');
    await expect
      .poll(() => new URL(pagina.url()).hash)
      .toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}&aba=funcional`);
    expect(await pagina.evaluate(() => history.length)).toBe(entradas);
    expect(await pagina.evaluate(() => document.activeElement?.textContent)).toBe('Histórico funcional');
    const painelFuncional = pagina.getByRole('tabpanel', { name: 'Histórico funcional', exact: true });
    await painelFuncional.getByRole('cell', { name: 'Licença-prêmio', exact: true }).waitFor();
    expect(consultas.at(-1)?.get('tipo')).toBe('historico_funcional');
    expect(consultas.at(-1)?.has('tipoRegistro')).toBe(false);
    // Filtro "Férias": o código gravado vai à API (o dado não muda); a tela mostra só os registros de férias.
    await painelFuncional
      .getByRole('combobox', { name: 'Tipo de registro', exact: true })
      .selectOption({ label: 'Férias' });
    await expect.poll(() => consultas.at(-1)?.get('tipoRegistro')).toBe('FERIAS');
    await expect.poll(() => painelFuncional.locator('tbody tr').count()).toBe(2);
    const cabecalhos = await painelFuncional.getByRole('columnheader').allInnerTexts();
    expect(cabecalhos[0]).toBe('Data de início');
    for (const rotulo of ['Data de fim', 'Tipo de registro', 'Dias', 'Terço constitucional', 'Situação das férias'])
      expect(cabecalhos).toContain(rotulo);
    expect(cabecalhos).not.toContain('Código da ocorrência');
    expect(await painelFuncional.locator('tbody tr').allInnerTexts()).toEqual([
      expect.stringContaining('10/01/2023'),
      expect.stringContaining('15/01/2024'),
    ]);
    expect(await painelFuncional.getByRole('cell', { name: 'Férias', exact: true }).count()).toBe(2);
    expect(await painelFuncional.getByRole('cell', { name: 'Sim', exact: true }).count()).toBe(1);
    expect(await painelFuncional.getByRole('cell', { name: 'Gozadas', exact: true }).count()).toBe(1);
    expect(await painelFuncional.innerText()).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b|FERIAS|terco_constitucional/);
    // A tabela larga rola no próprio contêiner, com a primeira coluna fixa.
    const contêiner = painelFuncional.locator('.tabela-historico');
    expect(await contêiner.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
    expect(
      await contêiner
        .locator('tbody tr td')
        .first()
        .evaluate((el) => getComputedStyle(el).position),
    ).toBe('sticky');
    // Financeiro: grupos Salário, Comissão e Vantagem, em R$, sem somatório (FR-009).
    await lista.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
    const painelFinanceiro = pagina.getByRole('tabpanel', { name: 'Histórico financeiro', exact: true });
    for (const [grupo, valor] of [
      ['Salário', 'R$ 1.234,50'],
      ['Comissão', 'R$ 987,00'],
      ['Vantagem', 'R$ 15.000,05'],
    ] as const) {
      const secao = painelFinanceiro.getByRole('region', { name: grupo, exact: true });
      await secao.getByRole('cell', { name: valor, exact: true }).waitFor();
    }
    expect(
      consultas
        .filter((c) => c.get('tipo') === 'historico_financeiro')
        .map((c) => c.get('tipoRegistro'))
        .sort(),
    ).toEqual(['COMISSAO', 'SALARIO', 'VANTAGEM']);
    expect(await painelFinanceiro.innerText()).not.toMatch(/total|soma|subtotal/i);
    await lista.getByRole('tab', { name: 'Dependentes', exact: true }).click();
    await pagina
      .getByRole('tabpanel', { name: 'Dependentes', exact: true })
      .getByText('Nenhum dependente cadastrado.')
      .waitFor();
    await lista.getByRole('tab', { name: 'Documentos', exact: true }).click();
    await pagina.getByRole('region', { name: 'Documentos deste servidor' }).waitFor();
    // F5 mantém pessoa, vínculo e aba (US1 cena 4); o endereço só tem identificadores.
    await lista.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
    await pagina.reload();
    await pagina.getByRole('tab', { name: 'Histórico financeiro', exact: true, selected: true }).waitFor();
    await pagina
      .getByRole('tabpanel', { name: 'Histórico financeiro', exact: true })
      .getByRole('cell', { name: 'R$ 987,00', exact: true })
      .waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}&aba=financeiro`);
    expect(await pagina.title()).toBe('Ficha do servidor · SisDoc');
  });

  // Revisão da fatia 7 (princípio VII; D8): a troca de vínculo não relê, em segundo plano, históricos ocultos nem o cadastro
  // completo recolhido; o cadastro só lê o vínculo escolhido; o CPF do dependente aparece mascarado.
  it('não relê históricos ocultos nem o cadastro completo recolhido na troca de vínculo e mascara o CPF do dependente', async () => {
    const segundo = 'cccccccc-0000-4000-8000-000000000002';
    const cpfDependente = cpfSintetico(920000099);
    const cpfDependentePontuado = `${cpfDependente.slice(0, 3)}.${cpfDependente.slice(3, 6)}.${cpfDependente.slice(6, 9)}-${cpfDependente.slice(9)}`;
    const consultas: URLSearchParams[] = [];
    const vinculoFicha = (id: string, numeroVinculo: number) => ({
      id,
      numeroVinculo,
      situacao: 'ATIVO',
      categoria: null,
      regimeJuridico: 'ESTATUTARIO',
      tipoVinculo: null,
      cargo: `Cargo fictício ${numeroVinculo}`,
      classe: null,
      nivel: null,
      referencia: 'UNICA',
      setor: null,
      orgao: 'Órgão fictício',
      unidadeExercicio: null,
      turno: null,
      jornadaSemanal: null,
      admissao: '2020-01-01',
      desligamento: null,
    });
    await pagina.route(
      (url) => url.pathname === `/api/v1/servidores/${pessoas[0]}/ficha`,
      (rota) =>
        rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            pessoa: { id: pessoas[0], nome: 'Pessoa fictícia 1', cpf: cpfSintetico(920000020) },
            matriculas: [
              {
                matricula: '15-1',
                matricula2: null,
                vinculos: [vinculoFicha(pessoas[0], 1), vinculoFicha(segundo, 2)],
              },
            ],
            dependentes: [
              {
                seq: 1,
                nome: 'Dependente fictício',
                cpf: cpfDependente,
                parentesco: 'FILHO',
                dataNascimento: '2010-05-01',
              },
            ],
            totalVinculos: 2,
            totalHistoricoFuncional: 0,
          }),
        }),
    );
    await pagina.route(
      (url) => url.pathname === `/api/v1/servidores/${pessoas[0]}/referencias`,
      (rota) => {
        const url = rota.request().url();
        const consulta = new URL(url).searchParams;
        consultas.push(consulta);
        if (!consultaReferenciaValida(url))
          return rota.fulfill({
            status: 400,
            contentType: 'application/json',
            body: '{"detail":"Consulta inválida."}',
          });
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            pessoaId: pessoas[0],
            vinculoId: consulta.get('vinculoId'),
            revisaoPessoa: '1',
            revisaoVinculo: '1',
            cadastro: {
              nome: 'Pessoa fictícia 1',
              cpf: cpfSintetico(920000020),
              nascimento: null,
              nomeMae: null,
              nomePai: null,
              pisPasep: null,
              rgNumero: null,
              rgOrgao: null,
              rgExpedicao: null,
              tituloEleitor: null,
              endereco: null,
              matricula: '15-1',
              numeroVinculo: 1,
              situacao: 'ATIVO',
              regimeJuridico: null,
              cargo: null,
              classe: null,
              nivel: null,
              referencia: null,
              setor: null,
              orgaoCodigo: null,
              orgao: null,
              admissao: '2020-01-01',
              desligamento: null,
            },
            pessoa: { Nome: 'Pessoa fictícia 1' },
            registros: [],
            proximoCursor: null,
          }),
        });
      },
    );
    const tiposDo = (vinculoId: string) =>
      consultas
        .filter((c) => c.get('vinculoId') === vinculoId)
        .map((c) => c.get('tipo'))
        .sort();
    const hash = () => new URL(pagina.url()).hash;
    // Aberta sem vínculo escolhido (pessoa com dois): o cadastro completo pede a escolha, sem ler um vínculo que o operador não escolheu.
    await pagina.goto(`${endereco}#/servidor/${pessoas[0]}`);
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    const seletor = pagina.locator('.faixa-ficha').getByRole('combobox', { name: 'Vínculo', exact: true });
    expect(await seletor.inputValue()).toBe('');
    const resumo = pagina.getByRole('tabpanel', { name: 'Resumo', exact: true });
    const cadastro = resumo.locator('summary').filter({ hasText: 'Cadastro completo' });
    await cadastro.click();
    const pedeEscolha = resumo.getByText('Escolha o vínculo na faixa acima para ver o cadastro completo.', {
      exact: true,
    });
    await pedeEscolha.waitFor();
    // Recolhido, o bloco desmonta (o evento toggle chega depois do clique: espera a tela processá-lo).
    await cadastro.click();
    await expect.poll(() => pedeEscolha.count()).toBe(0);
    await seletor.selectOption(pessoas[0]);
    await expect.poll(hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    // Vínculo 1: abre os dois históricos, volta ao Resumo, abre e recolhe o cadastro completo.
    const lista = pagina.getByRole('tablist', { name: 'Abas da ficha', exact: true });
    const painelFuncional = pagina.getByRole('tabpanel', { name: 'Histórico funcional', exact: true });
    const painelFinanceiro = pagina.getByRole('tabpanel', { name: 'Histórico financeiro', exact: true });
    await lista.getByRole('tab', { name: 'Histórico funcional', exact: true }).click();
    await painelFuncional.getByText('Nenhum registro de histórico funcional neste vínculo.', { exact: true }).waitFor();
    await lista.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
    for (const grupo of ['salário', 'comissão', 'vantagem']) {
      await painelFinanceiro.getByText(`Nenhum registro de ${grupo} neste vínculo.`, { exact: true }).waitFor();
    }
    await lista.getByRole('tab', { name: 'Resumo', exact: true }).click();
    await cadastro.click();
    await resumo.locator('.dados-servidor').waitFor();
    await cadastro.click();
    await expect.poll(() => resumo.locator('.dados-servidor').count()).toBe(0);
    expect(tiposDo(pessoas[0])).toEqual([
      'dependentes',
      'historico_financeiro',
      'historico_financeiro',
      'historico_financeiro',
      'historico_funcional',
    ]);
    expect(consultas).toHaveLength(5);
    // Troca para o vínculo 2 no Resumo: nenhuma consulta de referências (abas ocultas e cadastro recolhido não releem).
    await seletor.selectOption(segundo);
    await expect.poll(hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${segundo}`);
    // Dependentes (sem leitura): CPF do dependente parcialmente mascarado (D8), nunca completo.
    await lista.getByRole('tab', { name: 'Dependentes', exact: true }).click();
    const painelDependentes = pagina.getByRole('tabpanel', { name: 'Dependentes', exact: true });
    await painelDependentes.getByRole('cell', { name: 'Dependente fictício', exact: true }).waitFor();
    expect(await painelDependentes.getByRole('cell', { name: mascararCpf(cpfDependente), exact: true }).count()).toBe(
      1,
    );
    const textoDependentes = await painelDependentes.innerText();
    expect(textoDependentes).not.toContain(cpfDependente);
    expect(textoDependentes).not.toContain(cpfDependentePontuado);
    // Documentos lê a própria lista: a resposta dela chega depois de qualquer leitura disparada pela troca de vínculo.
    const documentos = pagina.waitForResponse(
      (r) => new URL(r.url()).pathname === `/api/v1/servidores/${pessoas[0]}/documentos`,
    );
    await lista.getByRole('tab', { name: 'Documentos', exact: true }).click();
    await documentos;
    expect(tiposDo(segundo)).toEqual([]);
    expect(consultas).toHaveLength(5);
    // Cada histórico só lê o vínculo novo quando volta a ser exibido; o cadastro, quando é aberto de novo.
    await lista.getByRole('tab', { name: 'Histórico funcional', exact: true }).click();
    await expect.poll(() => tiposDo(segundo)).toEqual(['historico_funcional']);
    await painelFuncional.getByText('Nenhum registro de histórico funcional neste vínculo.', { exact: true }).waitFor();
    await lista.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
    await expect
      .poll(() => tiposDo(segundo))
      .toEqual(['historico_financeiro', 'historico_financeiro', 'historico_financeiro', 'historico_funcional']);
    await lista.getByRole('tab', { name: 'Resumo', exact: true }).click();
    await cadastro.click();
    await resumo.locator('.dados-servidor').waitFor();
    expect(tiposDo(segundo)).toEqual([
      'dependentes',
      'historico_financeiro',
      'historico_financeiro',
      'historico_financeiro',
      'historico_funcional',
    ]);
    expect(consultas).toHaveLength(10);
  });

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

  // Fatia 7 (T124a; plan.md:456): trilha mínima derivada da rota, com o último nível em aria-current.
  it('mostra a trilha "Servidores › Ficha do servidor" na ficha aberta por endereço, com o nível de cima acionável', async () => {
    await pagina.goto(`${endereco}#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}&aba=dependentes`);
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    await pagina.getByRole('tab', { name: 'Dependentes', exact: true, selected: true }).waitFor();
    const trilha = pagina.getByRole('navigation', { name: 'Trilha', exact: true });
    expect((await trilha.innerText()).replace(/\s+/g, ' ').trim()).toBe('Servidores › Ficha do servidor');
    expect(await trilha.locator('[aria-current="page"]').innerText()).toBe('Ficha do servidor');
    await trilha.getByRole('button', { name: 'Servidores', exact: true }).click();
    await pagina.getByText('Faça a busca de novo', { exact: false }).first().waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
  });
});
