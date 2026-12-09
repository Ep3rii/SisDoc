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
import path from 'node:path';
import { chromium, type Browser, type Locator, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { calcularPreviaDof } from '@sisdoc/calculo';
import {
  criarRascunhoDofSchema,
  documentoDtcSchema,
  mascararCpf,
  type ConteudoDtc,
  type DocumentoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import { calcularDtc } from '../apps/api/dist/calculos/calculo-dtc.js';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { consultaReferenciaValida } from './apoio/consulta-referencia';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { respostaDoInicio, rotaDoInicio } from './apoio/inicio-simulado';
import { coordenadorId, docId, documento, simularRevisao } from './apoio/revisao-simulada';

const csrf = 'a'.repeat(43);
const documentoNovo = '77777777-7777-4777-8777-777777777777';
const coordenador = '88888888-8888-4888-8888-888888888888';
const pessoas = ['11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999'];
const vinculos = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'];
const cpf = cpfSintetico(930000011);
const cpfPontuado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
const situacao = {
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
const TIPOS = ['FERIAS', 'FALTA', 'LICENCA_PREMIO', 'LICENCA_SAUDE', 'ABONO', 'PROGRESSAO', 'EVENTO'];

/** 20 registros funcionais fictícios em ordem de data de início (como a API devolve), com descrição e portaria. */
const funcional = Array.from({ length: 20 }, (_, i) => {
  const tipo = TIPOS[i % TIPOS.length];
  const mes = String((i % 12) + 1).padStart(2, '0');
  const ano = 2010 + Math.floor(i / 2);
  return {
    id: String(i + 1),
    campos: {
      tipo,
      data_inicio: `${ano}-${mes}-01`,
      data_fim: `${ano}-${mes}-10`,
      dias: '10',
      codigo_ocorrencia: tipo === 'FALTA' ? 'F01' : null,
      portaria: `${i + 1}/${ano}`,
      aquisitivo_inicio: tipo === 'FERIAS' ? `${ano - 1}-01-01` : null,
      aquisitivo_fim: tipo === 'FERIAS' ? `${ano - 1}-12-31` : null,
      situacao: tipo === 'FERIAS' ? 'GOZADAS' : null,
      terco_constitucional: tipo === 'FERIAS' ? 'S' : null,
      evento_setor: tipo === 'EVENTO' ? 'Setor fictício' : null,
      evento_cargo: tipo === 'EVENTO' ? 'Cargo fictício' : null,
      evento_referencia: null,
      evento_jornada_semanal: null,
      descricao: `Registro funcional fictício número ${i + 1}`,
      observacao: null,
    },
  };
});
/** 230 emissões fictícias do analista, da mais recente (230) à mais antiga (1): a buscada é a primeira emitida. */
const emissoesFicticias = Array.from({ length: 230 }, (_, i) => {
  const n = 230 - i;
  return {
    emissaoId: `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, '0')}`,
    documentoId: `dddddddd-dddd-4ddd-8ddd-${String(n).padStart(12, '0')}`,
    tipo: 'DOF',
    numero: `N° ${n}P/2025`,
    emitidoEm: '2025-06-01T12:00:00.000Z',
    emitidoPorNome: 'Analista fictício',
    status: 'emitido',
    canceladoEm: null,
    pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
    autorNome: 'Analista fictício',
    conferencia: 'sem_conferencia',
    conferidoPorNome: null,
    conferidoEm: null,
    nome: `Servidora emitida ${n}`,
    matricula: `MT${n}`,
    revisao: 2,
    podeCopiar: true,
    podeCancelar: false,
    podeBaixar: true,
    podeExcluir: false,
    exclusaoEmAndamento: false,
  };
});

const financeiro = ['SALARIO', 'COMISSAO', 'VANTAGEM'].flatMap((tipo, g) =>
  Array.from({ length: 3 }, (_, i) => ({
    id: String(100 + g * 10 + i),
    campos: {
      tipo,
      data_inicio: `202${i}-01-01`,
      data_fim: null,
      referencia: 'R1',
      vigencia_tabela: null,
      codigo: `C${g}${i}`,
      simbolo: null,
      descricao: `Rubrica fictícia ${g}-${i}`,
      valor: `${1000 + g * 100 + i}.25`,
      observacao: null,
    },
  })),
);

describe('cliques por objetivo com API fictícia', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;
  let pagina: Page;
  let erros: string[];
  let gravacoes: string[];
  let acoes: number;
  let motivos: number;
  let trocasDeAba: number;
  let criado: Record<string, unknown> | null;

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
    pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    erros = [];
    gravacoes = [];
    acoes = 0;
    motivos = 0;
    trocasDeAba = 0;
    criado = null;
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    await pagina.route('**/api/v1/**', async (rota) => {
      const req = rota.request();
      const url = new URL(req.url());
      const caminho = url.pathname.replace('/api/v1/', '');
      if (req.method() !== 'GET') gravacoes.push(`${req.method()} ${caminho}`);
      let resposta: unknown;
      if (caminho === 'auth/me') {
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
      } else if (caminho === 'notificacoes/declaracoes') resposta = { encaminhados: 0, retornos: 0 };
      else if (rotaDoInicio(`/api/v1/${caminho}`)) resposta = respostaDoInicio(`/api/v1/${caminho}`);
      else if (caminho === 'sincronizacao/situacao') resposta = situacao;
      else if (caminho === 'servidores') {
        // Por CPF, uma só pessoa (a ficha abre direto); por nome, duas pessoas (homônimos).
        const porCpf = url.searchParams.get('tipo') === 'cpf';
        const quem = porCpf ? [0] : [0, 1];
        resposta = {
          itens: quem.map((i) => ({
            pessoaId: pessoas[i],
            vinculoId: vinculos[i],
            nome: `Servidora fictícia ${i + 1}`,
            cpfMascarado: mascararCpf(i ? cpfSintetico(930000029) : cpf),
            matricula: `15-${i + 1}`,
            numeroVinculo: 1,
            situacao: 'ATIVO',
            cargo: 'Cargo fictício',
            orgao: 'Órgão fictício',
          })),
          proximoCursor: null,
        };
      } else if (caminho === `servidores/${pessoas[0]}/ficha`) {
        resposta = {
          pessoa: { id: pessoas[0], nome: 'Servidora fictícia 1', cpf },
          matriculas: [
            {
              matricula: '15-1',
              matricula2: null,
              vinculos: [
                {
                  id: vinculos[0],
                  numeroVinculo: 1,
                  situacao: 'ATIVO',
                  categoria: null,
                  regimeJuridico: 'ESTATUTARIO',
                  tipoVinculo: null,
                  cargo: 'Cargo fictício',
                  classe: null,
                  nivel: null,
                  referencia: 'UNICA',
                  setor: 'Setor fictício',
                  orgao: 'Órgão fictício',
                  unidadeExercicio: null,
                  turno: null,
                  jornadaSemanal: 40,
                  admissao: '2005-03-01',
                  desligamento: null,
                },
              ],
            },
          ],
          dependentes: [],
          totalVinculos: 1,
          totalHistoricoFuncional: 20,
        };
      } else if (caminho === `servidores/${pessoas[0]}/documentos`) resposta = { itens: [], proximoCursor: null };
      else if (caminho === `servidores/${pessoas[0]}/referencias`) {
        if (!consultaReferenciaValida(url.toString())) {
          erros.push(`consulta inválida: ${url.search}`);
          return rota.fulfill({
            status: 400,
            contentType: 'application/json',
            body: '{"detail":"Consulta inválida."}',
          });
        }
        const filtro = url.searchParams.get('tipoRegistro');
        const fonte = url.searchParams.get('tipo') === 'historico_financeiro' ? financeiro : funcional;
        resposta = {
          pessoaId: pessoas[0],
          vinculoId: vinculos[0],
          revisaoPessoa: '1',
          revisaoVinculo: '1',
          cadastro: {
            nome: 'Servidora fictícia 1',
            cpf,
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
            admissao: '2005-03-01',
            desligamento: null,
          },
          pessoa: { Nome: 'Servidora fictícia 1' },
          registros: fonte.filter((r) => !filtro || r.campos.tipo === filtro),
          proximoCursor: null,
        };
      } else if (caminho === 'emissoes') {
        // Busca no servidor (fatia 9): número ou matrícula; sem filtro, as 25 mais recentes (a antiga não aparece).
        const numero = url.searchParams.get('numero');
        const termo = url.searchParams.get('q');
        const achadas = emissoesFicticias.filter(
          (item) => (!numero || item.numero === numero) && (!termo || item.matricula === termo),
        );
        resposta = { itens: achadas.slice(0, 25), proximoCursor: achadas.length > 25 ? achadas[24].emissaoId : null };
      } else if (/^emissoes\/[^/]+\/pdf$/.test(caminho)) {
        return rota.fulfill({
          status: 200,
          contentType: 'application/pdf',
          body: Buffer.from('%PDF-1.4 ficticio'),
          headers: { 'Content-Disposition': 'attachment; filename="DOF_Servidora_emitida_1.pdf"' },
        });
      } else if (caminho === 'documentos' && req.method() === 'POST') {
        const dados = criarRascunhoDofSchema.parse(req.postDataJSON());
        if ('motivo' in dados) motivos += 1;
        const calculado = calcularPreviaDof(dados.calculo, '2005-03-01', '2026-01-01');
        if (!calculado.resultado) throw new Error('Cálculo fictício inválido.');
        const agora = new Date().toISOString();
        criado = {
          id: documentoNovo,
          pessoaId: pessoas[0],
          vinculoId: vinculos[0],
          nome: 'Servidora fictícia 1',
          matricula: '15-1',
          revisao: 1,
          atualizadoEm: agora,
          criadoEm: agora,
          status: 'rascunho',
          admissao: '2005-03-01',
          entrada: dados.calculo,
          resultado: calculado.resultado,
          inicioAjustadoConfirmado: false,
          blocos: dados.blocos ?? [],
          processo: dados.processo ?? null,
          mascarasProcesso: ['####/####'],
          encaminhamento: null,
        };
        return rota.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(criado) });
      } else if (caminho === 'documentos/coordenadores') {
        resposta = {
          itens: [{ id: coordenador, nome: 'Coordenadora fictícia', matricula: 'COORD-1' }],
          proximoCursor: null,
        };
      } else if (caminho === `documentos/${documentoNovo}/ultima-devolucao`) {
        resposta = { documentoId: documentoNovo, revisao: 1, devolucao: null };
      } else if (caminho === `documentos/${documentoNovo}/encaminhar` && criado) {
        criado = {
          ...criado,
          revisao: 2,
          encaminhamento: {
            destinatarioId: coordenador,
            destinatarioNome: 'Coordenadora fictícia',
            destinatarioDisponivel: true,
            encaminhadoEm: new Date().toISOString(),
          },
        };
        return rota.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(criado) });
      } else if (caminho === 'documentos/lista') {
        resposta = {
          itens: [],
          total: 0,
          totalPaginas: 0,
          pagina: 1,
          contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 0 },
        };
      } else {
        erros.push(`${req.method()} ${caminho}`);
        return rota.fulfill({
          status: 404,
          contentType: 'application/json',
          body: '{"detail":"Rota fictícia ausente"}',
        });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    // "Uma tela qualquer depois do login": a lista de DOFs.
    await pagina.goto(`${endereco}#/dofs/rascunhos`);
    await pagina.locator('#lista-documentos-titulo').waitFor();
  });
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(erros).toEqual([]);
  });

  const clicar = async (alvo: Locator) => {
    acoes += 1;
    await alvo.click();
  };
  const teclar = async (alvo: Locator, tecla: string) => {
    acoes += 1;
    await alvo.press(tecla);
  };
  const trocarAba = async (nome: string) => {
    trocasDeAba += 1;
    await clicar(
      pagina.getByRole('tablist', { name: 'Abas da ficha', exact: true }).getByRole('tab', { name: nome, exact: true }),
    );
  };

  /** Lê o histórico funcional e o financeiro da ficha aberta e confere o SC-003 a 1366x768. */
  async function lerHistoricos() {
    await trocarAba('Histórico funcional');
    const painel = pagina.getByRole('tabpanel', { name: 'Histórico funcional', exact: true });
    await expect.poll(() => painel.locator('tbody tr').count()).toBe(20);
    // SC-003: do topo da página ao fim do 20º registro cabe em até 2 telas de rolagem (2 × 768 px).
    const medida = await painel
      .locator('tbody tr')
      .nth(19)
      .evaluate((linha) => ({
        fim: linha.getBoundingClientRect().bottom + window.scrollY,
        tela: window.innerHeight,
      }));
    expect(medida.tela).toBe(768);
    expect(medida.fim, `fim do 20º registro em ${medida.fim}px`).toBeLessThanOrEqual(2 * medida.tela);
    // Sem rolagem horizontal da página: a tabela larga rola no próprio contêiner.
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await trocarAba('Histórico financeiro');
    const financeiroPainel = pagina.getByRole('tabpanel', { name: 'Histórico financeiro', exact: true });
    for (const grupo of ['Salário', 'Comissão', 'Vantagem']) {
      await financeiroPainel.getByRole('region', { name: grupo, exact: true }).locator('tbody tr').nth(2).waitFor();
    }
  }

  it('objetivo (a) por nome: busca, etiqueta do vínculo e os dois históricos em até 4 cliques (SC-003 a 1366x768)', async () => {
    const campo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
    await campo.fill('Servidora fictícia');
    await teclar(campo, 'Enter');
    await clicar(pagina.getByRole('button', { name: /^Abrir ficha de Servidora fictícia 1,/ }));
    await pagina.getByRole('heading', { name: 'Servidora fictícia 1', exact: true }).waitFor();
    await lerHistoricos();
    expect({ acoes, motivos, gravacoes, trocasDeAba }).toEqual({ acoes: 4, motivos: 0, gravacoes: [], trocasDeAba: 2 });
  });

  it.each([
    ['número', 'Número', 'N° 1P/2025'],
    ['matrícula', 'Nome, CPF ou matrícula', 'MT1'],
  ])(
    'objetivo (i) por %s: acha e baixa a primeira de 230 emissões em até 3 cliques (SC-004)',
    async (_, campoNome, valor) => {
      await clicar(
        pagina
          .getByRole('navigation', { name: 'Navegação', exact: true })
          .getByRole('button', { name: 'Documentos emitidos', exact: true }),
      );
      await pagina.getByRole('heading', { name: 'Documentos emitidos', exact: true }).waitFor();
      // A mais antiga não está entre as 25 mais recentes: sem a busca no servidor, ela não seria achada.
      await pagina.getByRole('button', { name: 'Baixar PDF da emissão N° 230P/2025', exact: true }).waitFor();
      expect(await pagina.getByRole('button', { name: 'Baixar PDF da emissão N° 1P/2025', exact: true }).count()).toBe(
        0,
      );
      const campo = pagina.getByLabel(campoNome, { exact: true });
      await campo.fill(valor);
      await teclar(campo, 'Enter');
      const baixar = pagina.getByRole('button', { name: 'Baixar PDF da emissão N° 1P/2025', exact: true });
      await baixar.waitFor();
      const download = pagina.waitForEvent('download');
      await clicar(baixar);
      expect((await download).suggestedFilename()).toBe('DOF_Servidora_emitida_1.pdf');
      expect({ acoes, motivos, gravacoes, trocasDeAba }).toEqual({
        acoes: 3,
        motivos: 0,
        gravacoes: [],
        trocasDeAba: 0,
      });
      expect(pagina.url()).not.toContain('MT1');
    },
  );

  it('objetivo (b): prepara e encaminha uma DOF a partir da ficha em até 8 cliques, sem motivo e com uma gravação (SC-001)', async () => {
    await pagina.goto(`${endereco}#/servidor/${pessoas[0]}?vinculo=${vinculos[0]}`);
    await pagina.getByRole('heading', { name: 'Servidora fictícia 1', exact: true }).waitFor();
    await clicar(pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DOF', exact: true }));
    // Lançamentos: o Início já vem da admissão; o operador digita o fim e os dias (digitar não é clique).
    expect(await pagina.getByLabel('Início do período').inputValue()).toBe('2005-03-01');
    await pagina.getByLabel('Fim do período').fill('2005-12-31');
    await pagina.getByLabel('Faltas em 2005').fill('2');
    await clicar(pagina.getByRole('checkbox', { name: 'Tratar estes 7 campos vazios como zero' }));
    await clicar(pagina.getByRole('button', { name: 'Próximo: Texto e processo', exact: true }));
    await pagina.getByLabel('Número do processo').fill('1234/2026');
    await clicar(pagina.getByRole('button', { name: 'Próximo: Concluir', exact: true }));
    // Concluir: "Enviar para conferência" já vem escolhido; o coordenador é escolhido uma vez.
    const coordenadores = pagina.getByLabel('Coordenador destinatário');
    await coordenadores.waitFor();
    acoes += 1;
    await coordenadores.selectOption(coordenador);
    await clicar(pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Salvar e encaminhar', exact: true }));
    await pagina.getByText('DOF encaminhada a Coordenadora fictícia para conferência.', { exact: false }).waitFor();
    expect(acoes).toBeLessThanOrEqual(8);
    expect({ acoes, motivos, gravacoes, trocasDeAba }).toEqual({
      acoes: 7,
      motivos: 0,
      gravacoes: ['POST documentos', `POST documentos/${documentoNovo}/encaminhar`],
      trocasDeAba: 0,
    });
    expect(criado).toMatchObject({ processo: '1234/2026', revisao: 2 });
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoNovo}?etapa=concluir`);
  });

  it('objetivo (a) por CPF de uma só pessoa: a ficha abre direto e os históricos ficam a 3 cliques', async () => {
    const campo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
    await campo.fill(cpfPontuado);
    await teclar(campo, 'Enter');
    await pagina.getByRole('heading', { name: 'Servidora fictícia 1', exact: true }).waitFor();
    await lerHistoricos();
    expect({ acoes, motivos, gravacoes, trocasDeAba }).toEqual({ acoes: 3, motivos: 0, gravacoes: [], trocasDeAba: 2 });
    expect(pagina.url()).not.toContain(cpf);
  });
});

// Fatia 11 (T166): objetivo (c) — conferir ou devolver uma DOF encaminhada em até 3 cliques a partir do Início; emitir uma
// fila de 10 em até 15 cliques, com 10 autorizações registradas (10 `POST .../emitir`, cada uma com a sua chave) (SC-002).
describe('objetivo (c): revisão e fila de emissão a partir do Início (SC-002)', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;
  let pagina: Page;
  let acoes: number;
  let gravacoes: string[];
  let erros: string[];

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

// Fatia 12 (T173): objetivo (d) — preparar uma DTC a partir da ficha em 4 a 6 cliques, 1 tela e 1 confirmação; objetivo
// (e) — corrigir uma DTC devolvida em cerca de 4 cliques, com o motivo da devolução visível (quickstart roteiro 9; SC-008).
describe('objetivos (d) e (e): DTC em tela única a partir da ficha e do Início', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;
  let pagina: Page;
  let acoes: number;
  let motivos: number;
  let gravacoes: string[];
  let erros: string[];
  let nativos: string[];
  const dtcId = '12121212-1212-4212-8212-121212121212';
  const motivoDevolucao = 'Rever as faltas de 2021 no período fictício.';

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

  /** DTC fictícia (IPAM, salvo outro tipo; um período de 2021), no formato de `documentoDtcSchema`. */
  function dtcFicticia(conteudo: ConteudoDtc, revisao: number, tipo: TipoDtc = 'DTC_IPAM'): DocumentoDtc {
    const calculo = calcularDtc(tipo, conteudo, '2005-03-01', '2026-01-01');
    if ('erro' in calculo) throw new Error(calculo.erro);
    return documentoDtcSchema.parse({
      id: dtcId,
      tipo,
      pessoaId: pessoas[0],
      vinculoId: vinculos[0],
      nome: 'Servidora fictícia 1',
      matricula: '15-1',
      numeroVinculo: 1,
      admissao: '2005-03-01',
      status: 'rascunho',
      revisao,
      criadoEm: '2026-01-01T12:00:00.000Z',
      atualizadoEm: '2026-01-01T12:00:00.000Z',
      autorNome: 'Analista fictício',
      conferidoPorNome: null,
      conferidoEm: null,
      conteudo,
      resultado: calculo.resultado,
      mascarasProcesso: ['####/####'],
      pendencias: [],
      encaminhamento: null,
    });
  }
  const conteudoDevolvido: ConteudoDtc = {
    periodos: [
      {
        inicio: '2021-01-01',
        fim: '2021-12-31',
        cargo: null,
        categoria: null,
        anos: [
          {
            ano: 2021,
            abrangencia: 'ano_civil',
            faltas: 2,
            ts: 0,
            pf: 0,
            ip: 0,
            outros: 0,
            pb: 0,
            pv: 0,
            licencaPremio: 0,
          },
        ],
      },
    ],
    cargos: [],
    inss: null,
    processo: null,
    confirmarInicioAjustado: false,
  };

  async function preparar(opcoes: { devolvida?: DocumentoDtc } = {}) {
    pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    acoes = 0;
    motivos = 0;
    gravacoes = [];
    erros = [];
    nativos = [];
    let atual = opcoes.devolvida ?? null;
    let devolvida = Boolean(opcoes.devolvida);
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    await pagina.route('**/api/v1/**', async (rota) => {
      const req = rota.request();
      const url = new URL(req.url());
      const caminho = url.pathname.replace('/api/v1/', '');
      const corpo = req.method() === 'GET' ? {} : ((req.postDataJSON() ?? {}) as Record<string, unknown>);
      if (req.method() !== 'GET') gravacoes.push(`${req.method()} ${caminho}`);
      if (typeof corpo.motivo === 'string' && req.method() === 'PATCH') motivos += 1;
      const ok = (resposta: unknown, status = 200) =>
        rota.fulfill({ status, contentType: 'application/json', body: JSON.stringify(resposta) });
      const zero = { DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] };
      if (caminho === 'auth/me') {
        return ok({
          usuario: {
            id: '44444444-4444-4444-8444-444444444444',
            matricula: 'ANALISTA-FICTICIO',
            nome: 'Analista fictício',
            papel: 'analista',
            trocaSenhaObrigatoria: false,
          },
          csrf,
        });
      }
      if (caminho === 'notificacoes/declaracoes') return ok({ encaminhados: 0, retornos: devolvida ? 1 : 0 });
      if (caminho === 'pendencias') {
        return ok({
          meusRascunhos: zero,
          devolvidasAMim:
            devolvida && atual ? { DOF: 0, DTC: 1, unicoDocumentoId: atual.id, tiposDtc: ['DTC_IPAM'] } : zero,
          encaminhadasPorMim: zero,
          aguardandoMinhaConferencia: null,
          prontasParaEmitir: zero,
          prontasComDadosAlterados: zero,
          modeloAprovado: { DOF: true, DTC_IPAM: true, DTC_COMISSIONADO: true, DTC_INSS: true },
        });
      }
      if (rotaDoInicio(`/api/v1/${caminho}`)) return ok(respostaDoInicio(`/api/v1/${caminho}`));
      if (caminho === 'sincronizacao/situacao') return ok(situacao);
      if (caminho === `servidores/${pessoas[0]}/ficha`) {
        return ok({
          pessoa: { id: pessoas[0], nome: 'Servidora fictícia 1', cpf },
          matriculas: [
            {
              matricula: '15-1',
              matricula2: null,
              vinculos: [
                {
                  id: vinculos[0],
                  numeroVinculo: 1,
                  situacao: 'ATIVO',
                  categoria: null,
                  regimeJuridico: 'ESTATUTARIO',
                  tipoVinculo: null,
                  cargo: 'Cargo fictício',
                  classe: null,
                  nivel: null,
                  referencia: 'UNICA',
                  setor: 'Setor fictício',
                  orgao: 'Órgão fictício',
                  unidadeExercicio: null,
                  turno: null,
                  jornadaSemanal: 40,
                  admissao: '2005-03-01',
                  desligamento: null,
                },
              ],
            },
          ],
          dependentes: [],
          totalVinculos: 1,
          totalHistoricoFuncional: 0,
        });
      }
      if (caminho === `servidores/${pessoas[0]}/referencias`) {
        if (!consultaReferenciaValida(url.toString())) erros.push(`consulta inválida: ${url.search}`);
        return ok({
          pessoaId: pessoas[0],
          vinculoId: vinculos[0],
          revisaoPessoa: '1',
          revisaoVinculo: '1',
          cadastro: {
            nome: 'Servidora fictícia 1',
            cpf,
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
            admissao: '2005-03-01',
            desligamento: null,
          },
          pessoa: { Nome: 'Servidora fictícia 1' },
          registros: [],
          proximoCursor: null,
        });
      }
      if (caminho === 'documentos/coordenadores') {
        return ok({
          itens: [{ id: coordenador, nome: 'Coordenadora fictícia', matricula: 'COORD-1' }],
          proximoCursor: null,
        });
      }
      if (caminho === 'documentos/lista') {
        const aba = url.searchParams.get('aba');
        const itens =
          atual && url.searchParams.get('grupo') === 'DTC' && aba === (devolvida ? 'devolvidas' : 'rascunhos')
            ? [
                {
                  id: atual.id,
                  pessoaId: atual.pessoaId,
                  vinculoId: atual.vinculoId,
                  tipo: atual.tipo,
                  nome: atual.nome,
                  matricula: atual.matricula,
                  numeroVinculo: 1,
                  autorNome: atual.autorNome,
                  situacao: aba,
                  revisao: atual.revisao,
                  atualizadoEm: atual.atualizadoEm,
                  somenteLeitura: false,
                  acoes: { editar: true, conferir: true, devolver: false, emitir: true, retirarEncaminhamento: false },
                  encaminhamento: null,
                  devolucao: devolvida
                    ? { devolvidoPorNome: 'Coordenadora fictícia', devolvidoEm: '2026-01-02T12:00:00.000Z' }
                    : null,
                  conferencia: null,
                  emissao: null,
                },
              ]
            : [];
        return ok({
          itens,
          total: itens.length,
          totalPaginas: itens.length ? 1 : 0,
          pagina: 1,
          contagens: {
            rascunhos: devolvida ? 0 : itens.length,
            encaminhadas: 0,
            devolvidas: devolvida ? itens.length : 0,
            conferidas: 0,
          },
        });
      }
      if (caminho === 'dtc' && req.method() === 'POST') {
        const { tipo, pessoaId: _p, vinculoId: _v, confirmacaoDados: _c, ...conteudo } = corpo;
        atual = dtcFicticia(conteudo as ConteudoDtc, 1, tipo as TipoDtc);
        return ok(atual, 201);
      }
      if (atual && caminho === `dtc/${atual.id}` && req.method() === 'PATCH') {
        const { revisao, motivo: _m, ...conteudo } = corpo;
        atual = dtcFicticia(conteudo as ConteudoDtc, Number(revisao) + 1, atual.tipo);
        devolvida = false;
        return ok(atual);
      }
      if (atual && caminho === `dtc/${atual.id}/previa`) {
        return ok({
          documento: atual,
          fonte: {
            documentoId: atual.id,
            revisao: atual.revisao,
            provaFonte: 'c'.repeat(64),
            consultadoEm: '2026-01-01T12:00:00.000Z',
            nome: atual.nome,
            matricula: '15-1',
            cpf,
            nascimento: null,
            nomeMae: null,
            nomePai: null,
            rg: null,
            rgOrgao: null,
            rgExpedicao: null,
            pisPasep: null,
            tituloEleitor: null,
            endereco: null,
            regimeJuridico: null,
            cargo: null,
            referencia: null,
            orgao: null,
            admissao: '2005-03-01',
            periodosIpam: [],
            numeroVinculo: 1,
            situacao: 'ATIVO',
          },
          fonteSelecionadaAlterada: null,
        });
      }
      if (atual && caminho === `dtc/${atual.id}/ultima-devolucao`) {
        return ok({
          documentoId: atual.id,
          revisao: atual.revisao,
          devolucao: {
            devolvidoPorNome: 'Coordenadora fictícia',
            devolvidoEm: '2026-01-02T12:00:00.000Z',
            origem: 'encaminhada',
            motivo: motivoDevolucao,
          },
        });
      }
      if (atual && caminho === `dtc/${atual.id}/conferir`)
        return ok({ documentoId: atual.id, revisao: atual.revisao + 1, status: 'conferido' });
      erros.push(`${req.method()} ${caminho}`);
      return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota fictícia ausente"}' });
    });
  }
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(erros).toEqual([]);
    expect(nativos).toEqual([]);
  });
  const clicar = async (alvo: Locator) => {
    acoes += 1;
    await alvo.click();
  };

  it('objetivo (d): prepara e confere uma DTC IPAM a partir da ficha em até 6 cliques, numa tela, sem motivo e com uma confirmação', async () => {
    await preparar();
    await pagina.goto(`${endereco}#/servidor/${pessoas[0]}?vinculo=${vinculos[0]}`);
    await pagina.getByRole('heading', { name: 'Servidora fictícia 1', exact: true }).waitFor();
    await clicar(pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }));
    // Etapa Dados: o tipo e o vínculo já definidos; o operador só confere.
    await pagina.getByRole('heading', { name: 'DTC IPAM — Servidora fictícia 1', exact: true }).waitFor();
    await clicar(pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }));
    // Períodos: o operador digita as datas e os dias (digitar não é clique).
    await pagina.getByLabel('Início do 1º período', { exact: true }).fill('2021-01-01');
    await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2021-12-31');
    await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('2');
    await clicar(pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }));
    // Uma tela: as etapas não trocam de tela; o endereço continua o da DTC nova até a gravação.
    expect(new URL(pagina.url()).hash).toBe(`#/dtcs/nova?vinculo=${vinculos[0]}&tipo=DTC_IPAM`);
    // Revisar: a única confirmação é "Conferi a prévia com os documentos"; uma gravação e a conferência no mesmo gesto.
    await pagina.locator('.painel-previa iframe').waitFor();
    await clicar(pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Salvar e conferir', exact: true }));
    await pagina.getByText('DTC IPAM conferida. Ela segue para emissão em Conferidas.', { exact: false }).waitFor();
    expect(acoes).toBeGreaterThanOrEqual(4);
    expect(acoes).toBeLessThanOrEqual(6);
    expect({ acoes, motivos, gravacoes }).toEqual({
      acoes: 6,
      motivos: 0,
      gravacoes: ['POST dtc', `POST dtc/${dtcId}/conferir`],
    });
  });

  // A DTC Comissionado da US4 cena 2 tem uma etapa a mais (Cargos, obrigatória pela FR-020): o caminho mínimo tem 7 cliques,
  // um acima da meta (d) da auditoria (4 a 6). O responsável aceitou a meta de até 7 cliques para a Comissionado em 04/12/2026;
  // um clique a mais ou a menos neste caminho faz o teste falhar.
  it('objetivo (d), DTC Comissionado: prepara e confere a partir da ficha em 7 cliques, numa tela, sem motivo e com uma confirmação', async () => {
    await preparar();
    await pagina.goto(`${endereco}#/servidor/${pessoas[0]}?vinculo=${vinculos[0]}`);
    await pagina.getByRole('heading', { name: 'Servidora fictícia 1', exact: true }).waitFor();
    await clicar(pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Nova DTC Comissionado', exact: true }));
    await pagina.getByRole('heading', { name: 'DTC Comissionado — Servidora fictícia 1', exact: true }).waitFor();
    await clicar(pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }));
    await pagina.getByLabel('Início do 1º período', { exact: true }).fill('2021-01-01');
    await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2021-12-31');
    await clicar(pagina.getByRole('button', { name: 'Próximo: Cargos', exact: true }));
    await pagina.getByLabel('Cargo em comissão', { exact: true }).fill('Cargo em comissão fictício');
    await pagina.getByLabel('Decreto de nomeação', { exact: true }).fill('Decreto fictício 1/2021');
    await pagina.getByLabel('Publicação da nomeação', { exact: true }).fill('DOM fictício');
    await pagina.getByLabel('Entrada em exercício', { exact: true }).fill('2021-01-01');
    await clicar(pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }));
    expect(new URL(pagina.url()).hash).toBe(`#/dtcs/nova?vinculo=${vinculos[0]}&tipo=DTC_COMISSIONADO`);
    await pagina.locator('.painel-previa iframe').waitFor();
    await clicar(pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Salvar e conferir', exact: true }));
    await pagina
      .getByText('DTC Comissionado conferida. Ela segue para emissão em Conferidas.', { exact: false })
      .waitFor();
    expect({ acoes, motivos, gravacoes }).toEqual({
      acoes: 7,
      motivos: 0,
      gravacoes: ['POST dtc', `POST dtc/${dtcId}/conferir`],
    });
  });

  it('objetivo (e): corrige a DTC devolvida a partir do Início em até 4 cliques, com o motivo visível antes de editar (SC-008)', async () => {
    await preparar({ devolvida: dtcFicticia(conteudoDevolvido, 3) });
    await pagina.goto(`${endereco}#/inicio`);
    const cartao = pagina
      .getByRole('region', { name: 'Minhas pendências', exact: true })
      .getByRole('button', { name: 'Devolvidas a mim (1): abrir a DTC', exact: true });
    await clicar(cartao);
    const faixa = pagina.locator('.faixa-devolucao');
    await faixa.waitFor();
    // O motivo aparece antes de qualquer edição, com quem devolveu.
    expect((await faixa.innerText()).replace(/\s+/g, ' ')).toContain(
      `Devolvida por Coordenadora fictícia em 02/01: ${motivoDevolucao}`,
    );
    await clicar(faixa.getByRole('button', { name: 'Ir para a etapa', exact: true }));
    await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('0');
    await pagina.getByLabel('Motivo da alteração').fill('Faltas corrigidas conforme a devolução.');
    await clicar(pagina.getByRole('button', { name: 'Salvar alterações', exact: true }));
    await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
    expect(acoes).toBeLessThanOrEqual(4);
    expect({ acoes, motivos, gravacoes }).toEqual({ acoes: 3, motivos: 1, gravacoes: [`PATCH dtc/${dtcId}`] });
  });
});
