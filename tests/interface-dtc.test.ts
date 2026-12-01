import path from 'node:path';
import os from 'node:os';
import { documentoDtcSchema, perfilPermiteAcao, ROTULOS_DTC, OBSERVACAO_PADRAO_INSS, type ConteudoDtc, type TipoDtc } from '@sisdoc/contratos';
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calcularDtc } from '../apps/api/dist/calculos/calculo-dtc.js';
import { anosDoPeriodo } from '../apps/web/src/dtc/anos-dtc.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { consultaReferenciaValida } from './apoio/consulta-referencia.js';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { simular } from './visual/fixtures';
import type { ConfiguracaoVisual } from './visual/tipos';
import { respostaDoInicio, rotaDoInicio } from './apoio/inicio-simulado';

const pessoaId = '11111111-1111-4111-8111-111111111111';
const vinculoId = '22222222-2222-4222-8222-222222222222';
const documentoId = '33333333-3333-4333-8333-333333333333';
const usuarioId = '44444444-4444-4444-8444-444444444444';
const nome = 'Pessoa DTC fictícia';
const matricula = 'DTC-FICTICIA';
const csrf = 'a'.repeat(43);
/** A busca devolve só o CPF mascarado (D8). */
const cpfMascarado = `***.${cpfSintetico(920000011).slice(3, 6)}.${cpfSintetico(920000011).slice(6, 9)}-**`;

function conteudoSintetico(tipo: TipoDtc): ConteudoDtc {
  return {
    periodos: [{
      inicio: '2020-01-01', fim: '2021-12-31',
      anos: [2020, 2021].map((ano) => ({
        ano, abrangencia: 'ano_civil', faltas: 1, ts: 2, pf: 3, ip: 4, outros: 5, pb: 10, pv: 20, licencaPremio: 30,
      })),
      cargo: tipo === 'DTC_INSS' ? 'Cargo fictício' : null,
      categoria: tipo === 'DTC_INSS' ? 'efetivo' : null,
    }],
    cargos: tipo === 'DTC_COMISSIONADO' ? [{
      cargo: 'Cargo fictício', decretoNomeacao: 'Decreto fictício', publicacaoNomeacao: 'DOM fictício',
      dataEntradaExercicio: '2020-01-01', decretoExoneracao: null, publicacaoExoneracao: null, dataEncerramento: null,
    }] : [],
    inss: tipo === 'DTC_INSS' ? {
      licencas: { possui: false, descricao: null },
      documentacao: { nomeacao: true, ctps: false, folha: true, frequencia: true, outros: null },
      observacao: OBSERVACAO_PADRAO_INSS,
    } : null,
    processo: '1234/2026', confirmarInicioAjustado: false,
  };
}

type EncaminhamentoSintetico = { destinatarioId: string; destinatarioNome: string; destinatarioDisponivel: boolean; encaminhadoEm: string } | null;

function documentoSintetico(tipo: TipoDtc, conteudo: ConteudoDtc, revisao = 1, encaminhamento: EncaminhamentoSintetico = null) {
  const calculo = calcularDtc(tipo, conteudo, '2020-01-01', '2026-10-31');
  if ('erro' in calculo) throw new Error(calculo.erro);
  return documentoDtcSchema.parse({
    id: documentoId, tipo, pessoaId, vinculoId, nome: conteudo.ajustesCadastro?.nome ?? nome, matricula, numeroVinculo: 1, admissao: '2020-01-01',
    status: 'rascunho', revisao, criadoEm: '2026-10-31T12:00:00.000Z', atualizadoEm: '2026-10-31T12:00:00.000Z',
    autorNome: 'Autor fictício', conferidoPorNome: null, conferidoEm: null,
    conteudo, resultado: calculo.resultado, mascarasProcesso: ['####/####'], pendencias: [], encaminhamento,
  });
}

type PapelTeste = 'analista' | 'coordenador' | 'admin';

/** Ações por item com a matriz real e a regra de linha da API (contracts/listas-documentos.md §1-§2). */
function acoesDtc(status: 'rascunho' | 'conferido', papel: PapelTeste, autor: boolean, encaminhada = false, destinatario = false) {
  const pode = (acao: Parameters<typeof perfilPermiteAcao>[1]) => perfilPermiteAcao(papel, acao);
  if (status === 'conferido') {
    const livre = !encaminhada || destinatario;
    return { editar: false, conferir: false, devolver: pode('receber_encaminhamento') && livre, emitir: pode('emitir') && livre,
      retirarEncaminhamento: false };
  }
  if (encaminhada) {
    // Encaminhada (fatia 3): o destinatário confere, devolve ou emite; o autor só retira.
    return { editar: false, conferir: pode('conferir') && destinatario, devolver: pode('receber_encaminhamento') && destinatario && !autor,
      emitir: pode('emitir') && destinatario && !autor, retirarEncaminhamento: pode('editar_rascunho') && autor };
  }
  return { editar: pode('editar_rascunho'), conferir: pode('conferir') && (autor || papel === 'coordenador'),
    devolver: false, emitir: pode('emitir') && autor, retirarEncaminhamento: false };
}

type DevolucaoLista = { devolvidoPorNome: string; devolvidoEm: string };
type EmissaoLista = { elegivel: boolean; motivo: 'dados_mudaram' | 'modelo_sem_aprovacao' | 'encaminhamento_aberto' | 'pendencias' | null };

/**
 * Lista com os campos da fatia 5 (contracts/listas-documentos.md §1): quem devolveu e quando (sem o motivo),
 * a quem foi encaminhada, a conferência literal e a elegibilidade da emissão. `devolucoes` marca os rascunhos
 * devolvidos (aba Devolvidas); `emissoes` troca a elegibilidade padrão dos conferidos.
 */
function listaSintetica(documentos: ReturnType<typeof documentoSintetico>[], url: URL, papel: PapelTeste = 'analista', autor = true,
  extras: { devolucoes?: Map<string, DevolucaoLista>; emissoes?: Map<string, EmissaoLista> } = {}) {
  const todos = documentos.filter((item) => !url.searchParams.get('tipo') || item.tipo === url.searchParams.get('tipo'));
  const aba = url.searchParams.get('aba') ?? 'rascunhos';
  const situacao = (item: ReturnType<typeof documentoSintetico>) => item.status === 'conferido' ? 'conferidas'
    : item.encaminhamento ? 'encaminhadas' : extras.devolucoes?.has(item.id) ? 'devolvidas' : 'rascunhos';
  const itens = todos.filter((item) => situacao(item) === aba);
  return { itens: itens.map((item) => ({
    id: item.id, pessoaId: item.pessoaId, vinculoId: item.vinculoId, tipo: item.tipo, nome: item.nome, matricula: item.matricula,
    numeroVinculo: 1, autorNome: item.autorNome, situacao: situacao(item),
    revisao: item.revisao, atualizadoEm: item.atualizadoEm,
    somenteLeitura: papel === 'admin' || (situacao(item) === 'encaminhadas' && !autor), conferenciaDof: null,
    acoes: acoesDtc(item.status === 'conferido' ? 'conferido' : 'rascunho', papel, autor, Boolean(item.encaminhamento),
      item.encaminhamento?.destinatarioId === usuarioId),
    encaminhamento: item.encaminhamento
      ? { destinatarioNome: item.encaminhamento.destinatarioNome, encaminhadoEm: item.encaminhamento.encaminhadoEm } : null,
    devolucao: situacao(item) === 'devolvidas' ? extras.devolucoes?.get(item.id) ?? null : null,
    conferencia: item.status === 'conferido' && item.conferidoPorNome && item.conferidoEm
      ? { conferidoPorNome: item.conferidoPorNome, conferidoEm: item.conferidoEm, peloAutor: false } : null,
    emissao: item.status === 'conferido' ? extras.emissoes?.get(item.id) ?? { elegivel: true, motivo: null } : null,
  })), total: itens.length, totalPaginas: itens.length ? 1 : 0, pagina: 1,
  contagens: { rascunhos: todos.filter((item) => situacao(item) === 'rascunhos').length,
    encaminhadas: todos.filter((item) => situacao(item) === 'encaminhadas').length,
    devolvidas: todos.filter((item) => situacao(item) === 'devolvidas').length,
    conferidas: todos.filter((item) => situacao(item) === 'conferidas').length } };
}

describe('Editor DTC', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;

  beforeAll(async () => {
    servidor = await preview({
      configFile: false, root: path.join(process.cwd(), 'apps', 'web'), logLevel: 'silent',
      preview: { host: '127.0.0.1', port: 0, strictPort: true, headers: { 'Content-Security-Policy': CSP_APLICACAO } },
    });
    const porta = servidor.httpServer.address();
    if (!porta || typeof porta === 'string') throw new Error('Prévia isolada não iniciou.');
    endereco = `http://127.0.0.1:${porta.port}/`;
    navegador = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    if (navegador) await navegador.close();
    if (servidor) await new Promise<void>((resolve, reject) =>
      servidor.httpServer.close((erro) => erro ? reject(erro) : resolve()));
  });

  it('regenera anos sem zerar lançamentos e conserva anos parciais', () => {
    const anteriores = conteudoSintetico('DTC_IPAM').periodos[0].anos;
    expect(anosDoPeriodo('2020-02-01', '2022-12-31', anteriores)).toEqual([
      { ...anteriores[0], abrangencia: 'intervalo_declarado' }, anteriores[1],
      { ano: 2022, abrangencia: 'ano_civil', faltas: 0, ts: 0, pf: 0, ip: 0, outros: 0, pb: 0, pv: 0, licencaPremio: 0 },
    ]);
  });

  it('unifica a busca por Enter, infere matrícula e nome e mantém a seleção da DTC no topo', async () => {
    const pagina = await navegador.newPage();
    const erros: string[] = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    await pagina.route('**/api/v1/**', async (rota) => {
      const url = new URL(rota.request().url());
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = { usuario: { id: usuarioId, matricula: 'ANALISTA-FICTICIO', nome: 'Analista fictício',
          papel: 'analista', trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null, ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false };
      } else if (url.pathname === '/api/v1/servidores') {
        resposta = { itens: [pessoaId, '99999999-9999-4999-8999-999999999999'].map((id) => ({
          pessoaId: id, vinculoId: id === pessoaId ? vinculoId : id, nome, matricula: '15-1', cpfMascarado,
          orgao: 'Órgão fictício', numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício' })), proximoCursor: null };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = listaSintetica([], url);
      } else {
        erros.push(`${rota.request().method()} ${url.pathname}`);
        return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota inesperada"}' });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    try {
      await pagina.goto(endereco);
      const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      const topo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
      await central.waitFor();
      expect(await central.evaluate((campo) => campo === document.activeElement)).toBe(true);
      expect(await pagina.locator('select[name="tipo"]').count()).toBe(0);
      expect(await pagina.getByLabel('Filtrar lista carregada').count()).toBe(0);
      for (const [termo, tipo] of [[' 15-1 ', 'matricula'], ['123', 'matricula'], ['Pessoa fictícia', 'nome']]) {
        await central.fill(termo);
        const resposta = pagina.waitForResponse((r) => {
          const url = new URL(r.url());
          return url.pathname === '/api/v1/servidores' && url.searchParams.get('q') === termo.trim();
        });
        await central.press('Enter');
        const url = new URL((await resposta).url());
        expect(url.searchParams.get('tipo')).toBe(tipo);
        await central.waitFor();
      }
      await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
      await pagina.getByRole('button', { name: 'Nova DTC', exact: true }).waitFor();
      await pagina.getByRole('button', { name: 'Nova DTC', exact: true }).focus();
      await pagina.keyboard.press('/');
      expect(await topo.evaluate((campo) => campo === document.activeElement)).toBe(true);
      await topo.fill('Pessoa');
      await topo.press('/');
      expect(await topo.inputValue()).toBe('Pessoa/');
      await pagina.getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await pagina.getByRole('button', { name: 'DTC IPAM', exact: true }).click();
      await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).waitFor();
      expect(await pagina.getByRole('button', { name: 'Voltar à lista', exact: true }).count()).toBe(0);
      expect(await pagina.getByRole('textbox').count()).toBe(1);
      expect(await topo.evaluate((campo) => campo === document.activeElement)).toBe(true);
      const resposta = pagina.waitForResponse((r) => new URL(r.url()).searchParams.get('q') === '15-1');
      await topo.fill('15-1');
      await topo.press('Enter');
      expect(new URL((await resposta).url()).searchParams.get('tipo')).toBe('matricula');
      await pagina.getByRole('button', { name: /^Selecionar Pessoa/ }).first().waitFor();
      expect(await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).count()).toBe(1);
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      await central.waitFor();
      expect(await central.evaluate((campo) => campo === document.activeElement)).toBe(true);
      await topo.fill('Pessoa');
      const buscaInicio = pagina.waitForResponse((r) => new URL(r.url()).searchParams.get('q') === 'Pessoa');
      await topo.press('Enter');
      await buscaInicio;
      // Fatia 6: os resultados têm endereço próprio (#/servidores) e título próprio.
      await pagina.getByRole('heading', { name: 'Resultados da busca', exact: true }).waitFor();
      expect(erros).toEqual([]);
    } finally {
      await pagina.close();
    }
  });

  it('lista DTCs com a aba Encaminhadas (fatia 3), pergunta o tipo da nova DTC e avisa quando o servidor não tem vínculo', async () => {
    const pagina = await navegador.newPage();
    const erros: string[] = [];
    let semVinculo = false;
    let leiturasFicha = 0;
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    await pagina.route('**/api/v1/**', async (rota) => {
      const url = new URL(rota.request().url());
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = { usuario: { id: usuarioId, matricula: 'ANALISTA-FICTICIO', nome: 'Analista fictício',
          papel: 'analista', trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null, ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false };
      } else if (url.pathname === '/api/v1/servidores') {
        resposta = { itens: [{ pessoaId, vinculoId, nome, matricula: '15-1', cpfMascarado, orgao: 'Órgão fictício',
          numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício' }], proximoCursor: null };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/ficha`) {
        leiturasFicha += 1;
        resposta = { pessoa: { id: pessoaId, nome, cpf: cpfSintetico(920000011) },
          matriculas: semVinculo ? [{ matricula: '15', matricula2: null, vinculos: [] }] : [], dependentes: [],
          totalVinculos: 0, totalHistoricoFuncional: 0 };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/documentos`) {
        resposta = { itens: [], proximoCursor: null };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = listaSintetica([], url);
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/referencias`) {
        if (!consultaReferenciaValida(url.toString())) erros.push(`consulta de referências inválida: ${url.search}`);
        resposta = { pessoaId, vinculoId, revisaoPessoa: '1', revisaoVinculo: '1',
          cadastro: { nome, cpf: cpfSintetico(920000011), nascimento: null, nomeMae: null, nomePai: null,
            pisPasep: null, rgNumero: null, rgOrgao: null, rgExpedicao: null, tituloEleitor: null, endereco: null,
            matricula: '15-1', numeroVinculo: 1, situacao: 'ATIVO', regimeJuridico: null, cargo: null, classe: null, nivel: null,
            referencia: null, setor: null, orgaoCodigo: null, orgao: null, admissao: '2020-01-01', desligamento: null },
          pessoa: { Nome: nome }, registros: [], proximoCursor: null };
      } else {
        erros.push(`${rota.request().method()} ${url.pathname}`);
        return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota inesperada"}' });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    try {
      await pagina.goto(`${endereco}#/dtcs/rascunhos`);
      const situacoes = pagina.getByRole('navigation', { name: 'Situações de DTCs' });
      await situacoes.getByRole('button', { name: /^Rascunhos/ }).waitFor();
      // Fatia 3: a DTC tem encaminhamento ao coordenador, e a aba Encaminhadas volta (contracts/dtc-encaminhamento-e-devolucao.md §4).
      expect(await situacoes.getByRole('button', { name: /^Encaminhadas/ }).count()).toBe(1);
      expect(await pagina.getByText('O fluxo atual de DTC não possui encaminhamento', { exact: false }).count()).toBe(0);
      const pedidoEncaminhadas = pagina.waitForRequest((pedido) => {
        const destino = new URL(pedido.url());
        return destino.pathname === '/api/v1/documentos/lista' && destino.searchParams.get('grupo') === 'DTC'
          && destino.searchParams.get('aba') === 'encaminhadas';
      });
      await pagina.goto(`${endereco}#/dtcs/encaminhadas`);
      await pagina.reload();
      await pedidoEncaminhadas;
      await situacoes.getByRole('button', { name: /^Encaminhadas/ }).waitFor();
      expect(await situacoes.getByRole('button', { name: /^Encaminhadas/ }).getAttribute('aria-current')).toBe('page');
      await situacoes.getByRole('button', { name: /^Rascunhos/ }).click();
      await expect.poll(() => situacoes.getByRole('button', { name: /^Rascunhos/ }).getAttribute('aria-current')).toBe('page');
      // "Nova DTC" pergunta o tipo, em vez de herdar o tipo do filtro ("Todos os tipos" ou outro tipo).
      expect(await pagina.getByLabel('Tipo de DTC').inputValue()).toBe('');
      expect(await pagina.getByRole('button', { name: /^Nova DTC (IPAM|INSS|Comissionado)$/ }).count()).toBe(0);
      await pagina.getByLabel('Tipo de DTC').selectOption('DTC_INSS');
      await pagina.getByRole('button', { name: 'Nova DTC', exact: true }).click();
      const tipos = pagina.getByRole('group', { name: 'Tipo da nova DTC' });
      expect(await tipos.getByRole('button').allTextContents()).toEqual(['DTC IPAM', 'DTC Comissionado', 'DTC INSS']);
      await tipos.getByRole('button', { name: 'DTC Comissionado', exact: true }).click();
      await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).waitFor();
      const topo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
      await topo.fill('15-1');
      await topo.press('Enter');
      await pagina.getByRole('button', { name: /^Selecionar Pessoa/ }).click();
      const tituloEditor = pagina.getByRole('heading', { name: `DTC Comissionado — ${nome}`, exact: true });
      await tituloEditor.waitFor();
      // O servidor escolhido na busca vale para o endereço novo: a tela não relê a ficha (que, aqui, não tem o vínculo)
      // nem volta para a busca quando a resposta chega.
      await pagina.evaluate(() => new Promise((pronto) => setTimeout(pronto, 300)));
      expect(leiturasFicha).toBe(0);
      expect(await tituloEditor.isVisible()).toBe(true);
      // Servidor sem vínculo: mensagem própria na ficha, sem botões de novo documento.
      for (const valor of [false, true]) {
        semVinculo = valor;
        pagina.once('dialog', (dialogo) => void dialogo.accept());
        await pagina.getByRole('button', { name: 'Início', exact: true }).click();
        const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
        await central.fill('15-1');
        await central.press('Enter');
        await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
        await pagina.getByText('Este servidor não tem vínculo cadastrado', { exact: false }).first().waitFor();
        // A mensagem aparece uma única vez: só o aviso do topo da ficha.
        expect(await pagina.getByText('Este servidor não tem vínculo cadastrado', { exact: false }).count()).toBe(1);
        expect(await pagina.getByRole('button', { name: /^(Nova DTC|DTC Comissionado|DTC INSS)/ }).count()).toBe(0);
      }
      expect(erros).toEqual([]);
    } finally { await pagina.close({ runBeforeUnload: false }); }
  });

  it('abre a ficha em três interações, pré-seleciona DTC e mantém histórico recolhido nas três larguras', async () => {
    const pagina = await navegador.newPage();
    const erros: string[] = [];
    const leituras: string[] = [];
    let papel: 'analista' | 'admin' = 'analista';
    let paginaExtra = false;
    let ambigua = false;
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    const vinculo = {
      id: vinculoId, numeroVinculo: 1, situacao: 'ATIVO', categoria: null, regimeJuridico: 'Estatutário', tipoVinculo: null,
      cargo: 'Cargo fictício', classe: 'A', nivel: '1', referencia: 'PNS-A', setor: 'Setor fictício', orgao: 'Órgão fictício',
      unidadeExercicio: null, turno: null, jornadaSemanal: null, admissao: '2020-01-01', desligamento: null,
    };
    const segundo = { ...vinculo, id: '66666666-6666-4666-8666-666666666666', numeroVinculo: 2, admissao: '2021-01-01' };
    await pagina.route('**/api/v1/**', async (rota) => {
      const url = new URL(rota.request().url());
      leituras.push(url.pathname);
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = { usuario: { id: usuarioId, matricula: 'ANALISTA-FICTICIO', nome: 'Analista fictício',
          papel, trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null, ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false };
      } else if (url.pathname === '/api/v1/servidores') {
        const segundaPagina = url.searchParams.has('cursor');
        resposta = { itens: [{ pessoaId: segundaPagina && ambigua ? segundo.id : pessoaId, vinculoId, nome,
          matricula: '15-1', cpfMascarado, orgao: 'Órgão fictício', numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício' }],
          proximoCursor: paginaExtra && url.searchParams.has('q') && !segundaPagina ? segundo.id : null };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/ficha`) {
        resposta = { pessoa: { id: pessoaId, nome, cpf: cpfSintetico(920000011) }, matriculas: [{ matricula: '15', matricula2: null,
          vinculos: [vinculo, segundo] }], dependentes: [], totalVinculos: 2, totalHistoricoFuncional: 73 };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}`) {
        resposta = { pessoa: { id: pessoaId, nome, cpf: cpfSintetico(920000011) }, matriculas: [{ matricula: '15', matricula2: null, vinculos: [vinculo, segundo] }] };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/documentos`) {
        resposta = { itens: ['rascunho', 'emitido'].map((situacao, i) => ({
          id: i ? segundo.id : documentoId, vinculoId, matricula: '15-1', numeroVinculo: 1, tipo: 'DOF', situacao,
          atualizadoEm: '2026-10-31T12:00:00.000Z', numero: i ? 'DOF/2026/1' : null, emissaoId: i ? segundo.id : null,
          abrivel: true, falhaPdf: null,
        })), proximoCursor: null };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/historico`) {
        resposta = { itens: [], proximoCursor: null, totais: { registros: 73, proventosPagos: '0.00',
          descontosPagos: '0.00', proventosEstornados: '0.00', descontosEstornados: '0.00' } };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/referencias`) {
        if (!consultaReferenciaValida(url.toString())) erros.push(`consulta de referências inválida: ${url.search}`);
        resposta = {
          pessoaId, vinculoId, revisaoPessoa: '1', revisaoVinculo: '1',
          cadastro: {
            nome, cpf: cpfSintetico(920000011), nascimento: null, nomeMae: null, nomePai: null,
            pisPasep: null, rgNumero: null, rgOrgao: null, rgExpedicao: null, tituloEleitor: null, endereco: null,
            matricula: '15-1', numeroVinculo: 1, situacao: 'ATIVO', regimeJuridico: null, cargo: null, classe: null, nivel: null, referencia: null,
            setor: null, orgaoCodigo: null, orgao: null, admissao: '2020-01-01', desligamento: null,
          },
          pessoa: { nome }, registros: [], proximoCursor: null,
        };
      } else {
        erros.push(`${rota.request().method()} ${url.pathname}`);
        return rota.fulfill({ status: 404, body: '{"detail":"Rota inesperada"}', contentType: 'application/json' });
      }
      return rota.fulfill({ status: 200, body: JSON.stringify(resposta), contentType: 'application/json' });
    });
    try {
      for (const largura of [1366, 768, 390]) {
        await pagina.setViewportSize({ width: largura, height: 900 });
        await pagina.goto(endereco);
        const busca = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
        await busca.waitFor();
        expect(await busca.evaluate((campo) => campo === document.activeElement)).toBe(true);
        // As únicas três interações após o login: digitar, Enter e "Nova DOF" na faixa da ficha (fatia 7).
        await busca.fill('15-1');
        await busca.press('Enter');
        const calcular = pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DOF', exact: true });
        await calcular.waitFor();
        // O vínculo da busca vem escolhido na faixa; o outro vínculo da pessoa continua no seletor e na tabela do Resumo.
        const seletor = pagina.locator('.faixa-ficha').getByRole('combobox', { name: 'Vínculo', exact: true });
        expect(await seletor.inputValue()).toBe(vinculoId);
        expect(await seletor.locator('option').allInnerTexts()).toEqual(['Escolha o vínculo',
          'Matrícula 15 — vínculo 1 — Cargo fictício', 'Matrícula 15 — vínculo 2 — Cargo fictício']);
        expect(await pagina.getByText('01/01/2020', { exact: false }).count()).toBeGreaterThan(0);
        expect(await pagina.getByText('01/01/2021', { exact: false }).count()).toBeGreaterThan(0);
        await pagina.getByText('73 registro(s) funcional(is)', { exact: false }).waitFor();
        expect(await pagina.locator('body').evaluate((el) => el.scrollWidth <= window.innerWidth)).toBe(true);
        const captura = path.join(process.env.SISDOC_TEST_TEMP ?? os.tmpdir(), `sisdoc-ficha-${largura}-${process.pid}.png`);
        await pagina.screenshot({ path: captura, fullPage: true });
        process.stdout.write(`Ficha fictícia em ${largura}px: ${captura}\n`);
        await calcular.click();
        await pagina.getByRole('heading', { name: `DOF — ${nome}`, exact: true }).waitFor();
        expect(await pagina.getByLabel('Início do período', { exact: true }).inputValue()).toBe('2020-01-01');
      }
      await pagina.setViewportSize({ width: 1366, height: 900 });
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      const busca = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      await busca.fill('15-1'); await busca.press('Enter');
      await pagina.getByText('73 registro(s) funcional(is)', { exact: false }).waitFor();
      expect(leituras.filter((rota) => rota.endsWith('/historico'))).toHaveLength(0);
      // Fatia 7: os documentos ficam na aba Documentos, lida só quando aberta.
      expect(leituras.filter((rota) => rota.endsWith('/documentos'))).toHaveLength(0);
      await pagina.getByRole('tab', { name: 'Documentos', exact: true }).click();
      await pagina.getByRole('cell', { name: 'DOF/2026/1', exact: true }).waitFor();
      for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
        if (tipo !== 'DTC_IPAM') {
          await pagina.getByRole('button', { name: 'Início', exact: true }).click();
          await busca.fill('15-1'); await busca.press('Enter');
        }
        // "Nova DTC ▾" na faixa pergunta o tipo (fatia 7).
        await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
        await pagina.getByRole('button', { name: `Nova ${ROTULOS_DTC[tipo]}`, exact: true }).click();
        await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} — ${nome}`, exact: true }).waitFor();
        expect(await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).count()).toBe(0);
        expect(await pagina.getByLabel('Matrícula', { exact: true }).inputValue()).toBe('15-1');
      }
      paginaExtra = true; ambigua = true;
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      await busca.fill('15-1');
      // Resultado com mais de uma página: mostra a lista em vez de abrir uma ficha direto.
      await busca.press('Enter');
      await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
      expect(await pagina.getByRole('heading', { name: 'Ficha do servidor' }).count()).toBe(0);
      ambigua = false; paginaExtra = false;
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      await busca.fill('15-1'); await busca.press('Enter');
      await pagina.getByRole('heading', { name: 'Ficha do servidor' }).waitFor();
      await pagina.getByRole('button', { name: 'Trocar servidor', exact: true }).click();
      await busca.waitFor();
      expect(await busca.evaluate((campo) => campo === document.activeElement)).toBe(true);
      papel = 'admin';
      await pagina.reload();
      await busca.waitFor();
      expect(await busca.evaluate((campo) => campo === document.activeElement)).toBe(true);
      await busca.fill('15-1'); await busca.press('Enter');
      await pagina.getByRole('heading', { name: 'Ficha do servidor' }).waitFor();
      expect(await pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }).count()).toBe(0);
      expect(erros).toEqual([]);
    } finally { await pagina.close(); }
  });

  it.each(['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const)(
    'admin abre %s só para leitura; o analista a edita, preserva valores ao mudar datas e salva incorporações',
    async (tipo) => {
      const pagina: Page = await navegador.newPage();
      let documento = documentoSintetico(tipo, conteudoSintetico(tipo));
      // Fatia 2 (D1, FR-015a, SC-007): o admin consulta a DTC sem Editar, Conferir, Emitir nem Devolver.
      let papel: PapelTeste = 'admin';
      let enviado: Record<string, unknown> | null = null;
      const erros: string[] = [];
      pagina.on('pageerror', (erro) => erros.push(erro.message));
      await pagina.route('**/api/v1/**', async (rota) => {
        const url = new URL(rota.request().url());
        let resposta: unknown;
        if (url.pathname === '/api/v1/auth/me') {
          resposta = { usuario: { id: usuarioId, matricula: 'OPERADOR-FICTICIO', nome: 'Operador fictício',
            papel, trocaSenhaObrigatoria: false }, csrf };
        } else if (url.pathname === '/api/v1/admin/usuarios') {
          resposta = { itens: [], proximoCursor: null };
        } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
          resposta = { encaminhados: 0, retornos: 0 };
        } else if (rotaDoInicio(url.pathname)) {
          resposta = respostaDoInicio(url.pathname);
        } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
          resposta = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null, ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false };
        } else if (url.pathname === '/api/v1/servidores') {
          resposta = { itens: [{ pessoaId, vinculoId, nome, matricula, cpfMascarado,
            orgao: 'Órgão fictício', numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício' }], proximoCursor: null };
        } else if (url.pathname === `/api/v1/servidores/${pessoaId}`) {
          resposta = { pessoa: { id: pessoaId, nome, cpf: cpfSintetico(920000011) }, matriculas: [] };
        } else if (url.pathname === `/api/v1/servidores/${pessoaId}/referencias`) {
          if (!consultaReferenciaValida(url.toString())) erros.push(`consulta de referências inválida: ${url.search}`);
          resposta = {
            pessoaId, vinculoId, revisaoPessoa: '1', revisaoVinculo: '1',
            cadastro: {
              nome, cpf: cpfSintetico(920000011), nascimento: null, nomeMae: null, nomePai: null,
              pisPasep: null, rgNumero: null, rgOrgao: null, rgExpedicao: null, tituloEleitor: null, endereco: null,
              matricula, numeroVinculo: 1, situacao: 'ATIVO', regimeJuridico: null, cargo: null, classe: null, nivel: null, referencia: null,
              setor: null, orgaoCodigo: null, orgao: null, admissao: '2020-01-01', desligamento: null,
            },
            pessoa: { Nome: nome }, registros: [], proximoCursor: null,
          };
        } else if (url.pathname === '/api/v1/documentos/lista') {
          resposta = listaSintetica([documento], url, papel);
        } else if (url.pathname === `/api/v1/dtc/${documentoId}/previa`) {
          resposta = { documento, fonte: {
            documentoId, revisao: documento.revisao, provaFonte: 'b'.repeat(64), consultadoEm: '2026-10-31T12:00:00.000Z',
            nome, matricula, cpf: cpfSintetico(920000011), nascimento: null, nomeMae: null, nomePai: null,
            rg: null, rgOrgao: null, rgExpedicao: null, pisPasep: null, tituloEleitor: null, endereco: null,
            regimeJuridico: null, cargo: null, referencia: null, orgao: null, admissao: '2020-01-01',
            periodosIpam: [], numeroVinculo: 1, situacao: 'ATIVO',
          }, fonteSelecionadaAlterada: null };
        } else if (url.pathname === `/api/v1/dtc/${documentoId}` && rota.request().method() === 'PATCH') {
          enviado = rota.request().postDataJSON() as Record<string, unknown>;
          const { revisao, motivo: _motivo, ...conteudo } = enviado;
          documento = documentoSintetico(tipo, conteudo as ConteudoDtc, Number(revisao) + 1);
          resposta = documento;
        } else {
          erros.push(`${rota.request().method()} ${url.pathname}`);
          return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota inesperada"}' });
        }
        return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
      });
      try {
        await pagina.goto(endereco);
        await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
        await pagina.getByLabel('Tipo de DTC').selectOption(tipo);
        expect(await pagina.getByRole('button', { name: `Nova ${ROTULOS_DTC[tipo]}` }).count()).toBe(0);
        // Fatia 5 (T097, T104): as filas ganharam o filtro da lista carregada (antes, a lista não tinha filtro).
        await pagina.getByRole('searchbox', { name: 'Filtrar lista carregada' }).waitFor();
        expect(await pagina.locator('.exclusao-documento.zona-perigo').count()).toBe(0);
        await pagina.getByRole('button', { name: `Ações de ${nome}` }).click();
        await pagina.getByRole('button', { name: 'Excluir', exact: true }).waitFor();
        await pagina.getByRole('button', { name: `Abrir ${tipo} de ${nome}` }).click();
        const quadro = pagina.frameLocator(`iframe[title="Prévia da ${ROTULOS_DTC[tipo]}"]`);
        await quadro.locator('body').waitFor();
        expect(await quadro.locator('body').evaluate((elemento) => getComputedStyle(elemento).fontFamily))
          .toBe('Arial, sans-serif');
        expect(await quadro.locator('body').evaluate((elemento) => {
          const estilo = document.createElement('style');
          estilo.textContent = 'body{font-family:monospace!important}';
          document.head.append(estilo);
          const script = document.createElement('script');
          script.textContent = 'document.body.dataset.executou = "sim"';
          document.body.append(script);
          return { fonte: getComputedStyle(elemento).fontFamily, executou: elemento.dataset.executou ?? null };
        })).toEqual({ fonte: 'Arial, sans-serif', executou: null });
        await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} — ${nome}`, exact: true }).waitFor();
        for (const acao of ['Editar rascunho', 'Conferir', 'Emitir agora', `Emitir ${ROTULOS_DTC[tipo]}`, 'Emitir PDF', 'Devolver para rascunho']) {
          expect(await pagina.getByRole('button', { name: acao, exact: true }).count(), acao).toBe(0);
        }
        expect(await pagina.getByRole('checkbox', { name: /Conferi a prévia/ }).count()).toBe(0);
        expect(enviado).toBeNull();

        papel = 'analista';
        await pagina.reload();
        await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
        await pagina.getByLabel('Tipo de DTC').selectOption(tipo);
        await pagina.getByRole('button', { name: `Abrir ${tipo} de ${nome}` }).click();
        await quadro.locator('body').waitFor();
        await pagina.getByRole('button', { name: 'Editar rascunho' }).click();
        await pagina.getByRole('heading', { name: new RegExp(`${ROTULOS_DTC[tipo]} —`) }).waitFor();
        await pagina.getByRole('tab', { name: 'Conferência', exact: true }).click();
        expect(await pagina.getByLabel('Motivo da alteração').isVisible()).toBe(false);
        await pagina.getByRole('tab', { name: 'Identificação', exact: true }).click();
        await quadro.locator('body').waitFor();
        await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome ajustado na DTC fictícia');
        await quadro.getByText('Nome ajustado na DTC fictícia', { exact: true }).waitFor();
        await pagina.getByRole('tab', { name: 'Conferência', exact: true }).click();
        expect(await pagina.getByLabel('Motivo da alteração').isVisible()).toBe(true);
        await pagina.getByRole('tab', { name: 'Identificação', exact: true }).click();
        expect(enviado).toBeNull();
        await pagina.getByRole('tab', { name: 'Períodos', exact: true }).click();
        await pagina.getByText('1º período — datas, deduções e incorporações', { exact: true }).click();
        expect(await pagina.getByLabel('PB em 2020', { exact: true }).isVisible()).toBe(false);
        await pagina.getByText('1º período — datas, deduções e incorporações', { exact: true }).click();
        await pagina.getByLabel('PB em 2020', { exact: true }).fill('40');
        await pagina.getByLabel('PV em 2020', { exact: true }).fill('50');
        await pagina.getByLabel('Licença-prêmio em 2020', { exact: true }).fill('60');
        expect(await pagina.getByText('Prévia de edição não salva', { exact: false }).isVisible()).toBe(true);
        await pagina.getByLabel('Fim', { exact: true }).fill('2022-12-31');
        expect(await pagina.getByLabel('PB em 2020', { exact: true }).inputValue()).toBe('40');
        expect(await pagina.getByLabel('PV em 2020', { exact: true }).inputValue()).toBe('50');
        expect(await pagina.getByLabel('Licença-prêmio em 2020', { exact: true }).inputValue()).toBe('60');
        expect(await pagina.getByLabel('PB em 2021', { exact: true }).inputValue()).toBe('10');
        expect(await pagina.getByLabel('PB em 2022', { exact: true }).inputValue()).toBe('0');
        await pagina.getByRole('tab', { name: 'Identificação', exact: true }).click();
        expect(await pagina.getByLabel('Nome completo', { exact: true }).inputValue()).toBe('Nome ajustado na DTC fictícia');
        await pagina.getByRole('tab', { name: 'Conferência', exact: true }).click();
        await pagina.getByLabel('Motivo da alteração').fill('Conferência fictícia das incorporações');
        await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
        await pagina.getByRole('button', { name: 'Editar rascunho' }).waitFor();
        expect(enviado).toMatchObject({ revisao: 1, ajustesCadastro: { nome: 'Nome ajustado na DTC fictícia' }, periodos: [{ anos: [
          { ano: 2020, faltas: 1, ts: 2, pf: 3, ip: 4, outros: 5, pb: 40, pv: 50, licencaPremio: 60 },
          { ano: 2021, pb: 10, pv: 20, licencaPremio: 30 }, { ano: 2022, pb: 0, pv: 0, licencaPremio: 0 },
        ] }] });
        expect(documento.resultado.totais).toMatchObject({ pb: 50, pv: 70, licencaPremio: 90 });
        await pagina.getByRole('button', { name: 'Editar rascunho' }).click();
        const nomeSalvo = await pagina.getByLabel('Nome completo', { exact: true }).inputValue();
        expect(nomeSalvo).toBe('Nome ajustado na DTC fictícia');
        await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome temporário na DTC fictícia');
        await pagina.getByRole('tab', { name: 'Conferência', exact: true }).click();
        expect(await pagina.getByLabel('Motivo da alteração').isVisible()).toBe(true);
        await pagina.getByRole('tab', { name: 'Identificação', exact: true }).click();
        await pagina.getByLabel('Nome completo', { exact: true }).fill(nomeSalvo);
        await pagina.getByRole('tab', { name: 'Conferência', exact: true }).click();
        expect(await pagina.getByLabel('Motivo da alteração').isVisible()).toBe(false);
        await pagina.getByRole('tab', { name: 'Períodos', exact: true }).click();
        expect(await pagina.getByLabel('PB em 2020', { exact: true }).inputValue()).toBe('40');
        expect(erros).toEqual([]);
      } finally {
        await pagina.close({ runBeforeUnload: false });
      }
    },
  );

  it('emite DTCs em lote somente com fonte validada e revisão individual, preservando a chave no retry', async () => {
    const pagina = await navegador.newPage();
    const ids = [
      documentoId,
      '77777777-7777-4777-8777-777777777777',
      '88888888-8888-4888-8888-888888888888',
    ];
    const documentos = ids.map((id, indice) => ({
      ...documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM')),
      id,
      nome: `Pessoa DTC fictícia ${indice + 1}`,
      matricula: `DTC-FICTICIA-${indice + 1}`,
      status: 'conferido' as const,
      conferidoPorNome: 'Coordenador fictício',
      conferidoEm: '2026-10-31T12:00:00.000Z',
    }));
    const fontePorDocumento = new Map(ids.map((id, indice) => [id, indice === 2 ? null : false]));
    const tentativas = new Map<string, number>();
    const chamadas: Array<{ id: string; chave: string; corpo: Record<string, unknown> }> = [];
    const erros: string[] = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => { nativos.push(dialogo.message()); void dialogo.dismiss(); });
    await pagina.route('**/api/v1/**', async (rota) => {
      const requisicao = rota.request();
      const url = new URL(requisicao.url());
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = { usuario: { id: usuarioId, matricula: 'COORD-FICTICIO', nome: 'Coordenador fictício',
          papel: 'coordenador', trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null, ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false };
      } else if (url.pathname === '/api/v1/servidores') {
        resposta = { itens: [], proximoCursor: null };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = listaSintetica(documentos, url, 'coordenador');
      } else {
        const previa = /^\/api\/v1\/dtc\/([^/]+)\/previa$/.exec(url.pathname);
        const emissao = /^\/api\/v1\/dtc\/([^/]+)\/emitir$/.exec(url.pathname);
        if (previa) {
          const documento = documentos.find((item) => item.id === previa[1]);
          if (!documento) return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Documento não encontrado"}' });
          resposta = {
            documento,
            fonte: {
              documentoId: documento.id, revisao: documento.revisao, provaFonte: 'b'.repeat(64),
              consultadoEm: '2026-10-31T12:00:00.000Z', nome: documento.nome, matricula: documento.matricula,
              cpf: cpfSintetico(920000011), nascimento: null, nomeMae: null, nomePai: null, rg: null,
              rgOrgao: null, rgExpedicao: null, pisPasep: null, tituloEleitor: null, endereco: null,
              regimeJuridico: null, cargo: null, referencia: null, orgao: null, admissao: '2020-01-01',
              periodosIpam: [], numeroVinculo: 1, situacao: 'ATIVO',
            },
            fonteSelecionadaAlterada: fontePorDocumento.get(documento.id),
          };
        } else if (emissao) {
          const documento = documentos.find((item) => item.id === emissao[1]);
          if (!documento) return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Documento não encontrado"}' });
          const numeroTentativa = (tentativas.get(documento.id) ?? 0) + 1;
          tentativas.set(documento.id, numeroTentativa);
          chamadas.push({
            id: documento.id,
            chave: requisicao.headers()['idempotency-key'] ?? '',
            corpo: requisicao.postDataJSON() as Record<string, unknown>,
          });
          if (documento.id === ids[1] && numeroTentativa === 1) {
            return rota.fulfill({ status: 409, contentType: 'application/json', body: '{"detail":"Falha temporária simulada"}' });
          }
          // Segunda tentativa: recusa por modelo sem aprovação, com a mensagem técnica do serviço.
          if (documento.id === ids[1] && numeroTentativa === 2) {
            return rota.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail:
              'Emissão operacional bloqueada: regra/template provisórios ainda não aprovados. Registre a aprovação com npm run aprovar-modelo.' }) });
          }
          resposta = {
            emissaoId: '99999999-9999-4999-8999-999999999999',
            documentoId: documento.id, tipo: documento.tipo, numero: `N° ${numeroTentativa}/2026`,
            emitidoEm: '2026-10-31T12:00:00.000Z', emitidoPorNome: 'Coordenador fictício', autorNome: 'Autor fictício', conferencia: 'coordenador', conferidoPorNome: 'Conferente fictício', conferidoEm: '2026-01-02T11:00:00.000Z',
            status: 'emitido', canceladoEm: null,
            pdf: { status: 'pendente', tentativas: 0, erro: null, disponivel: false },
          };
        } else {
          erros.push(`${requisicao.method()} ${url.pathname}`);
          return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota inesperada"}' });
        }
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });

    try {
      await pagina.goto(endereco);
      await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
      await pagina.getByRole('button', { name: /^Conferidas/ }).click();
      await pagina.locator('.emissao-lote > summary').click();
      await pagina.getByRole('checkbox', { name: /Pessoa DTC fictícia 1/ }).check();
      await pagina.getByRole('checkbox', { name: /Pessoa DTC fictícia 2/ }).check();
      await pagina.getByRole('checkbox', { name: /Pessoa DTC fictícia 3/ }).check();
      await pagina.getByRole('alert').getByText(/não pôde ser validada/).waitFor();

      const grupos = pagina.locator('.emissao-lote .grupo-formulario');
      await grupos.nth(0).getByText('Revisar prévia individual').click();
      await grupos.nth(1).getByText('Revisar prévia individual').click();
      await grupos.nth(0).getByRole('checkbox', { name: /Revisei esta prévia/ }).check();
      await grupos.nth(1).getByRole('checkbox', { name: /Revisei esta prévia/ }).check();
      expect(await grupos.nth(2).getByRole('checkbox', { name: /Revisei esta prévia/ }).count()).toBe(0);
      const emitirTres = pagina.getByRole('button', { name: /Emitir 3 documento/ });
      expect(await emitirTres.isDisabled()).toBe(true);
      await pagina.getByRole('checkbox', { name: /Pessoa DTC fictícia 3/ }).uncheck();

      await pagina.getByRole('button', { name: /Emitir 2 documento/ }).click();
      // O lote confirma no diálogo único, com o resumo do que será emitido (FR-031).
      const confirmarLote = pagina.getByRole('dialog', { name: 'Emitir em lote' });
      await confirmarLote.waitFor();
      expect(await confirmarLote.innerText()).toContain('Pessoa DTC fictícia 1');
      // O resumo diz o tipo de cada DTC: a lista reúne IPAM, Comissionado e INSS (FR-031).
      expect(await confirmarLote.innerText()).toContain('DTC IPAM — Pessoa DTC fictícia 1');
      expect(await confirmarLote.innerText()).toContain('DTC IPAM — Pessoa DTC fictícia 2');
      await confirmarLote.getByRole('button', { name: 'Emitir 2 documento(s)', exact: true }).click();
      await pagina.getByRole('alert').getByText('Falha temporária simulada').waitFor();
      expect(chamadas).toHaveLength(2);
      expect(chamadas.map((chamada) => chamada.corpo)).toEqual([
        { revisao: 1, provaFonte: 'b'.repeat(64) },
        { revisao: 1, provaFonte: 'b'.repeat(64) },
      ]);
      expect(chamadas.every((chamada) => /^[A-Za-z0-9._:-]{16,200}$/.test(chamada.chave))).toBe(true);

      // A recusa por modelo sem aprovação aparece no estado unificado, sem a mensagem técnica do serviço.
      await pagina.getByRole('button', { name: /Emitir 1 documento/ }).click();
      await pagina.getByRole('dialog', { name: 'Emitir em lote' }).getByRole('button', { name: 'Emitir 1 documento(s)', exact: true }).click();
      await pagina.getByRole('alert').getByText(/Emissão indisponível: modelo aguardando aprovação/).waitFor();
      expect(await pagina.locator('.emissao-lote').innerText()).not.toMatch(/npm run|template/);
      await pagina.getByRole('button', { name: /Emitir 1 documento/ }).click();
      await pagina.getByRole('dialog', { name: 'Emitir em lote' }).getByRole('button', { name: 'Emitir 1 documento(s)', exact: true }).click();
      await pagina.getByText('N° 3/2026', { exact: false }).waitFor();
      expect(nativos).toEqual([]);
      expect(chamadas).toHaveLength(4);
      expect(chamadas[1].id).toBe(chamadas[2].id);
      expect(chamadas[1].chave).toBe(chamadas[2].chave);
      expect(chamadas[3].id).toBe(chamadas[1].id);
      expect(chamadas[3].chave).toBe(chamadas[1].chave);
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
  it('mostra Conferir e "Emitir agora" só ao autor (analista ou coordenador) no próprio rascunho, com diálogo próprio', async () => {
    const pagina = await navegador.newPage();
    const documento = documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'));
    let papel: PapelTeste = 'analista';
    let autor = true;
    const emissoes: Array<Record<string, unknown>> = [];
    const dialogosNativos: string[] = [];
    const erros: string[] = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    pagina.on('dialog', (dialogo) => { dialogosNativos.push(dialogo.message()); void dialogo.dismiss(); });
    await pagina.route('**/api/v1/**', async (rota) => {
      const requisicao = rota.request();
      const url = new URL(requisicao.url());
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = { usuario: { id: usuarioId, matricula: 'OPERADOR-FICTICIO', nome: 'Operador fictício',
          papel, trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null, ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = listaSintetica([documento], url, papel, autor);
      } else if (url.pathname === `/api/v1/dtc/${documentoId}/previa`) {
        resposta = { documento, fonte: {
          documentoId, revisao: documento.revisao, provaFonte: 'b'.repeat(64), consultadoEm: '2026-10-31T12:00:00.000Z',
          nome, matricula, cpf: cpfSintetico(920000011), nascimento: null, nomeMae: null, nomePai: null,
          rg: null, rgOrgao: null, rgExpedicao: null, pisPasep: null, tituloEleitor: null, endereco: null,
          regimeJuridico: null, cargo: null, referencia: null, orgao: null, admissao: '2020-01-01',
          periodosIpam: [], numeroVinculo: 1, situacao: 'ATIVO',
        }, fonteSelecionadaAlterada: null };
      } else if (url.pathname === `/api/v1/dtc/${documentoId}/emitir` && requisicao.method() === 'POST') {
        emissoes.push(requisicao.postDataJSON() as Record<string, unknown>);
        resposta = {
          emissaoId: '99999999-9999-4999-8999-999999999999', documentoId, tipo: 'DTC_IPAM', numero: 'N° 1/2026',
          emitidoEm: '2026-10-31T12:00:00.000Z', emitidoPorNome: 'Operador fictício', status: 'emitido', canceladoEm: null,
          pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
          autorNome: 'Operador fictício', conferencia: 'sem_conferencia', conferidoPorNome: null, conferidoEm: null,
        };
      } else {
        erros.push(`${requisicao.method()} ${url.pathname}`);
        return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota inesperada"}' });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    const abrir = async () => {
      await pagina.goto(endereco);
      await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
      await pagina.getByRole('button', { name: `Abrir DTC_IPAM de ${nome}` }).click();
      await pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} — ${nome}`, exact: true }).waitFor();
    };
    try {
      // Analista autor: confere e, com a matriz da fatia 3, emite a própria DTC (sem mudança de tela).
      await abrir();
      expect(await pagina.getByRole('button', { name: 'Conferir', exact: true }).count()).toBe(1);
      expect(await pagina.getByRole('button', { name: 'Editar rascunho', exact: true }).count()).toBe(1);
      expect(await pagina.getByRole('button', { name: 'Emitir agora', exact: true }).count()).toBe(1);
      // Analista que não é o autor: edita o rascunho compartilhado, mas não confere.
      autor = false;
      await abrir();
      expect(await pagina.getByRole('button', { name: 'Editar rascunho', exact: true }).count()).toBe(1);
      expect(await pagina.getByRole('button', { name: 'Conferir', exact: true }).count()).toBe(0);
      expect(await pagina.getByRole('button', { name: 'Emitir agora', exact: true }).count()).toBe(0);
      // Coordenador no próprio rascunho: "Emitir agora" confirmado num diálogo próprio, com o resumo.
      papel = 'coordenador';
      autor = true;
      await abrir();
      const emitirAgora = pagina.getByRole('button', { name: 'Emitir agora', exact: true });
      expect(await emitirAgora.isDisabled()).toBe(true);
      // Mesma ordem da DOF: "Conferir" (primário) antes de "Emitir agora" (secundário), também na tabulação.
      const conferir = pagina.getByRole('button', { name: 'Conferir', exact: true });
      expect(await conferir.evaluate((botao, outro) => Boolean(botao.compareDocumentPosition(outro as Node) & Node.DOCUMENT_POSITION_FOLLOWING),
        await emitirAgora.elementHandle())).toBe(true);
      await pagina.getByRole('checkbox', { name: /Conferi a prévia/ }).check();
      await emitirAgora.click();
      const dialogo = pagina.getByRole('dialog', { name: 'Emitir agora' });
      await dialogo.waitFor();
      const resumo = await dialogo.innerText();
      for (const trecho of [ROTULOS_DTC.DTC_IPAM, nome, matricula, 'vínculo 1', 'Rascunho']) expect(resumo).toContain(trecho);
      // O foco inicial nunca fica na ação irreversível (FR-031/FR-034).
      expect(await dialogo.getByRole('button', { name: 'Cancelar', exact: true }).evaluate((botao) => botao === document.activeElement)).toBe(true);
      await pagina.keyboard.press('Escape');
      await expect.poll(() => dialogo.count()).toBe(0);
      expect(emissoes).toEqual([]);
      expect(await emitirAgora.evaluate((botao) => botao === document.activeElement)).toBe(true);
      await emitirAgora.click();
      await dialogo.getByRole('button', { name: 'Emitir agora', exact: true }).click();
      await pagina.getByText('Emitida sem conferência', { exact: true }).waitFor();
      // O botão que abriu o diálogo saiu da tela: o foco vai para o título da DTC emitida, não para o body.
      const tituloEmitida = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} emitida`, exact: true });
      await expect.poll(() => tituloEmitida.evaluate((titulo) => titulo === document.activeElement)).toBe(true);
      expect(emissoes).toEqual([{ revisao: 1, provaFonte: 'b'.repeat(64), revisaoConfirmada: true }]);
      expect(dialogosNativos).toEqual([]);
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('o autor envia a DTC para conferência escolhendo o coordenador e retira o encaminhamento (fatia 3)', async () => {
    const pagina = await navegador.newPage();
    const coordenadorId = '55555555-5555-4555-8555-555555555555';
    let atual = documentoSintetico('DTC_COMISSIONADO', conteudoSintetico('DTC_COMISSIONADO'));
    const envios: Array<Record<string, unknown>> = [];
    const retiradas: Array<Record<string, unknown>> = [];
    const erros: string[] = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    await pagina.route('**/api/v1/**', async (rota) => {
      const requisicao = rota.request();
      const url = new URL(requisicao.url());
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = { usuario: { id: usuarioId, matricula: 'ANALISTA-FICTICIO', nome: 'Analista fictício',
          papel: 'analista', trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null, ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = listaSintetica([atual], url, 'analista', true);
      } else if (url.pathname === '/api/v1/documentos/coordenadores') {
        resposta = { itens: [{ id: coordenadorId, nome: 'Coordenadora Fictícia', matricula: 'COORD-FICTICIA' }], proximoCursor: null };
      } else if (url.pathname === `/api/v1/dtc/${documentoId}/previa`) {
        resposta = { documento: atual, fonte: {
          documentoId, revisao: atual.revisao, provaFonte: 'b'.repeat(64), consultadoEm: '2026-10-31T12:00:00.000Z',
          nome, matricula, cpf: cpfSintetico(920000011), nascimento: null, nomeMae: null, nomePai: null,
          rg: null, rgOrgao: null, rgExpedicao: null, pisPasep: null, tituloEleitor: null, endereco: null,
          regimeJuridico: null, cargo: null, referencia: null, orgao: null, admissao: '2020-01-01',
          periodosIpam: [], numeroVinculo: 1, situacao: 'ATIVO',
        }, fonteSelecionadaAlterada: null };
      } else if (url.pathname === `/api/v1/dtc/${documentoId}/encaminhar` && requisicao.method() === 'POST') {
        envios.push(requisicao.postDataJSON() as Record<string, unknown>);
        atual = documentoSintetico('DTC_COMISSIONADO', conteudoSintetico('DTC_COMISSIONADO'), atual.revisao + 1, {
          destinatarioId: coordenadorId, destinatarioNome: 'Coordenadora Fictícia', destinatarioDisponivel: true,
          encaminhadoEm: '2026-10-31T13:00:00.000Z',
        });
        resposta = atual;
      } else if (url.pathname === `/api/v1/dtc/${documentoId}/recolher` && requisicao.method() === 'POST') {
        retiradas.push(requisicao.postDataJSON() as Record<string, unknown>);
        atual = documentoSintetico('DTC_COMISSIONADO', conteudoSintetico('DTC_COMISSIONADO'), atual.revisao + 1);
        resposta = atual;
      } else {
        erros.push(`${requisicao.method()} ${url.pathname}`);
        return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota inesperada"}' });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    const titulo = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_COMISSIONADO} — ${nome}`, exact: true });
    try {
      await pagina.goto(endereco);
      await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
      await pagina.getByRole('button', { name: `Abrir DTC_COMISSIONADO de ${nome}` }).click();
      await titulo.waitFor();
      // "Enviar para conferência" abre a escolha do coordenador (FR-013 para a DTC; US4 cena 3).
      await pagina.getByRole('button', { name: 'Enviar para conferência', exact: true }).click();
      const enviar = pagina.getByRole('button', { name: 'Enviar para conferência', exact: true });
      await pagina.getByLabel('Coordenador destinatário').waitFor();
      expect(await enviar.isDisabled()).toBe(true);
      expect(await pagina.getByText('Selecione o coordenador destinatário.', { exact: true }).count()).toBe(1);
      await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
      await enviar.click();
      await pagina.getByText('Coordenadora Fictícia', { exact: true }).waitFor();
      expect(envios).toEqual([{ revisao: 1, destinatarioId: coordenadorId }]);
      // Encaminhada: o autor não edita, não confere nem emite; só retira o encaminhamento, com motivo.
      for (const rotulo of ['Editar rascunho', 'Conferir', 'Emitir agora', 'Enviar para conferência']) {
        expect(await pagina.getByRole('button', { name: rotulo, exact: true }).count(), rotulo).toBe(0);
      }
      await pagina.getByLabel('Motivo da retirada').fill('Ajuste fictício no cargo');
      await pagina.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).click();
      await pagina.getByRole('button', { name: 'Enviar para conferência', exact: true }).waitFor();
      expect(retiradas).toEqual([{ revisao: 2, motivo: 'Ajuste fictício no cargo' }]);
      expect(await pagina.getByRole('button', { name: 'Editar rascunho', exact: true }).count()).toBe(1);
      // Na aba Encaminhadas, a DTC encaminhada aparece ao autor com a retirada disponível.
      atual = documentoSintetico('DTC_COMISSIONADO', conteudoSintetico('DTC_COMISSIONADO'), 4, {
        destinatarioId: coordenadorId, destinatarioNome: 'Coordenadora Fictícia', destinatarioDisponivel: true,
        encaminhadoEm: '2026-10-31T13:00:00.000Z',
      });
      await pagina.goto(`${endereco}#/dtcs/encaminhadas`);
      await pagina.reload();
      await pagina.getByRole('button', { name: `Abrir DTC_COMISSIONADO de ${nome}` }).click();
      await titulo.waitFor();
      await pagina.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).waitFor();
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  // Fatia 4 (T079; FR-031, FR-033): rótulos de ROTULOS_DTC pelo glossário; emissão e descarte no diálogo único.
  it('usa os rótulos do glossário na DTC e confirma a emissão e o descarte de alterações no diálogo único', async () => {
    expect(ROTULOS_DTC).toEqual({ DTC_IPAM: 'DTC IPAM', DTC_COMISSIONADO: 'DTC Comissionado', DTC_INSS: 'DTC INSS' });
    const abrir = async (config: ConfiguracaoVisual, opcoes: Parameters<typeof simular>[2], rota: string) => {
      const pagina = await navegador.newPage({ viewport: config.viewport });
      const nativos: string[] = [];
      const erros: string[] = [];
      pagina.on('dialog', (dialogo) => { nativos.push(dialogo.message()); void dialogo.dismiss(); });
      pagina.on('pageerror', (erro) => erros.push(erro.message));
      const mock = await simular(pagina, config, opcoes);
      await pagina.goto(`${endereco}${rota}`);
      return { pagina, nativos, erros, mock };
    };
    const base = { estado: 'dados', viewport: { width: 1366, height: 768 }, zoom: 100 } as const;

    // Ficha: "Nova DTC IPAM, Comissionado ou INSS" (glossário, Ações).
    let sessao = await abrir({ ...base, perfil: 'analista' }, {}, '#/inicio');
    try {
      const campo = sessao.pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      await campo.fill('Servidor fictício');
      await campo.press('Enter');
      await sessao.pagina.getByRole('button', { name: /^Abrir ficha de / }).first().click();
      await sessao.pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await sessao.pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await sessao.pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }).waitFor();
      for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
        expect(await sessao.pagina.getByRole('button', { name: `Nova ${ROTULOS_DTC[tipo]}`, exact: true }).count(), tipo).toBe(1);
      }
      expect(sessao.mock.inesperadas).toEqual([]);
    } finally { await sessao.pagina.close({ runBeforeUnload: false }); sessao.mock.liberar(); }

    // Emissão da DTC conferida: diálogo único com o resumo, Esc fecha sem emitir.
    sessao = await abrir({ ...base, perfil: 'coordenador' }, { tipo: 'DTC_IPAM', conferida: true }, '#/dtcs/conferidas?tipo=DTC_IPAM');
    try {
      await sessao.pagina.locator('.linha-documento').first().click();
      // Mesmo padrão da DOF: o botão e a ação do diálogo dizem "Emitir DTC IPAM"; o selo da situação aparece.
      const emitir = sessao.pagina.getByRole('button', { name: 'Emitir DTC IPAM', exact: true });
      await emitir.waitFor();
      expect(await sessao.pagina.getByRole('button', { name: /Emitir PDF/ }).count()).toBe(0);
      const selo = sessao.pagina.locator('.selo-documento');
      expect(await selo.innerText()).toBe('Conferida — aguardando emissão');
      // Selo estático: sem região viva ao abrir a tela.
      expect(await selo.getAttribute('role')).toBeNull();
      // O aviso sobre a emissão oficial só fala do tipo da tela.
      const sobre = await sessao.pagina.locator('.situacao-implantacao').textContent();
      expect(sobre).not.toMatch(/Comissionado|INSS/);
      await emitir.click();
      const dialogo = sessao.pagina.locator('dialog[data-dialogo="confirmacao"]');
      await dialogo.waitFor();
      expect(await sessao.pagina.getByRole('dialog', { name: 'Emitir DTC IPAM', exact: true }).count()).toBe(1);
      expect(await dialogo.getByRole('button', { name: 'Emitir DTC IPAM', exact: true }).count()).toBe(1);
      const resumo = await dialogo.innerText();
      for (const trecho of ['DTC IPAM', 'Matrícula', 'Conferida']) expect(resumo).toContain(trecho);
      expect(await dialogo.getByRole('button', { name: 'Cancelar', exact: true }).evaluate((botao) => botao === document.activeElement)).toBe(true);
      await sessao.pagina.keyboard.press('Escape');
      await expect.poll(() => dialogo.count()).toBe(0);
      expect(await emitir.evaluate((botao) => botao === document.activeElement)).toBe(true);
      expect(sessao.nativos).toEqual([]);
      // Nenhuma emissão pedida: a fixture registraria a rota de emissão como inesperada.
      expect(sessao.mock.inesperadas).toEqual([]);
    } finally { await sessao.pagina.close({ runBeforeUnload: false }); sessao.mock.liberar(); }

    // Editor: uma grafia de siglas com legenda (T/S, P/F, I/P) e descarte confirmado no diálogo único.
    sessao = await abrir({ ...base, perfil: 'analista' }, { tipo: 'DTC_IPAM' }, '#/dtcs/rascunhos?tipo=DTC_IPAM');
    try {
      await sessao.pagina.locator('.linha-documento').first().click();
      await sessao.pagina.getByRole('button', { name: 'Editar rascunho', exact: true }).click();
      await sessao.pagina.getByRole('tab', { name: 'Períodos', exact: true }).click();
      const cabecalhos = await sessao.pagina.locator('.conteudo-aba:not([hidden]) thead th').allTextContents();
      for (const sigla of ['T/S', 'P/F', 'I/P']) expect(cabecalhos).toContain(sigla);
      // Nomes acessíveis dos campos anuais em caixa normal, iguais ao cabeçalho ("Faltas em 2021").
      expect(await sessao.pagina.locator('label').filter({ hasText: /FALTAS|OUTROS/ }).count()).toBe(0);
      expect(await sessao.pagina.locator('label').filter({ hasText: /Faltas em \d{4}/ }).count()).toBeGreaterThan(0);
      await sessao.pagina.getByRole('region', { name: 'Legenda das siglas' }).filter({ visible: true }).first().waitFor();
      await sessao.pagina.getByRole('tab', { name: 'Identificação', exact: true }).click();
      await sessao.pagina.getByLabel('Nome completo', { exact: true }).fill('Nome alterado e não salvo');
      await sessao.pagina.getByRole('button', { name: 'Cancelar', exact: true }).click();
      const descartar = sessao.pagina.getByRole('dialog', { name: 'Descartar alterações', exact: true });
      await descartar.waitFor();
      expect(await descartar.innerText()).toContain('DTC IPAM');
      await sessao.pagina.keyboard.press('Escape');
      await expect.poll(() => descartar.count()).toBe(0);
      expect(await sessao.pagina.getByLabel('Nome completo', { exact: true }).inputValue()).toBe('Nome alterado e não salvo');
      await sessao.pagina.getByRole('button', { name: 'Cancelar', exact: true }).click();
      await descartar.getByRole('button', { name: 'Descartar', exact: true }).click();
      await sessao.pagina.getByRole('button', { name: 'Editar rascunho', exact: true }).waitFor();
      // O editor saiu da tela com o botão acionado: o foco vai ao título do documento, não ao <body>.
      const tituloDtc = sessao.pagina.getByRole('heading', { name: /^DTC IPAM — / });
      await expect.poll(() => tituloDtc.evaluate((titulo) => titulo === document.activeElement)).toBe(true);
      expect(sessao.nativos).toEqual([]);
      expect(sessao.mock.inesperadas).toEqual([]);
      expect(sessao.erros).toEqual([]);
    } finally { await sessao.pagina.close({ runBeforeUnload: false }); sessao.mock.liberar(); }
  });

  // Fatia 5 (T096; US4 cena 1; FR-021): a aba Devolvidas mostra quem devolveu e quando; a DTC abre com a faixa
  // da devolução e "Ir para a etapa". O motivo só é lido ao abrir o documento, pela rota auditada.
  it('mostra "Devolvida por · em" na aba Devolvidas e abre a DTC com a faixa da devolução e "Ir para a etapa"', async () => {
    const pagina = await navegador.newPage();
    let atual = documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'), 3);
    const devolucoes = new Map([[documentoId, { devolvidoPorNome: 'Coordenador fictício', devolvidoEm: '2026-10-30T15:00:00.000Z' }]]);
    const motivo = 'Corrigir o período de 2021 <b>sem HTML</b>.';
    const leiturasMotivo: string[] = [];
    let papel: PapelTeste = 'analista';
    const erros: string[] = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    await pagina.route('**/api/v1/**', async (rota) => {
      const requisicao = rota.request();
      const url = new URL(requisicao.url());
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = { usuario: { id: usuarioId, matricula: 'OPERADOR-FICTICIO', nome: 'Operador fictício',
          papel, trocaSenhaObrigatoria: false }, csrf };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 1 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null, ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = listaSintetica([atual], url, papel, papel === 'analista', { devolucoes });
      } else if (url.pathname === `/api/v1/dtc/${documentoId}/previa`) {
        resposta = { documento: atual, fonte: {
          documentoId, revisao: atual.revisao, provaFonte: 'b'.repeat(64), consultadoEm: '2026-10-31T12:00:00.000Z',
          nome, matricula, cpf: cpfSintetico(920000011), nascimento: null, nomeMae: null, nomePai: null,
          rg: null, rgOrgao: null, rgExpedicao: null, pisPasep: null, tituloEleitor: null, endereco: null,
          regimeJuridico: null, cargo: null, referencia: null, orgao: null, admissao: '2020-01-01',
          periodosIpam: [], numeroVinculo: 1, situacao: 'ATIVO',
        }, fonteSelecionadaAlterada: null };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/referencias`) {
        // "Ir para a etapa" abre o editor, que lê os dados de referência do vínculo.
        resposta = { pessoaId, vinculoId, revisaoPessoa: '1', revisaoVinculo: '1',
          cadastro: { nome, cpf: cpfSintetico(920000011), nascimento: null, nomeMae: null, nomePai: null,
            pisPasep: null, rgNumero: null, rgOrgao: null, rgExpedicao: null, tituloEleitor: null, endereco: null,
            matricula, numeroVinculo: 1, situacao: 'ATIVO', regimeJuridico: null, cargo: null, classe: null, nivel: null,
            referencia: null, setor: null, orgaoCodigo: null, orgao: null, admissao: '2020-01-01', desligamento: null },
          pessoa: { Nome: nome }, registros: [], proximoCursor: null };
      } else if (url.pathname === `/api/v1/dtc/${documentoId}` && requisicao.method() === 'PATCH') {
        const { revisao, motivo: _motivo, ...conteudo } = requisicao.postDataJSON() as Record<string, unknown>;
        atual = documentoSintetico('DTC_IPAM', conteudo as ConteudoDtc, Number(revisao) + 1);
        resposta = atual;
      } else if (url.pathname === `/api/v1/dtc/${documentoId}/ultima-devolucao`) {
        leiturasMotivo.push(papel);
        resposta = { documentoId, revisao: atual.revisao, devolucao: {
          devolvidoPorNome: 'Coordenador fictício', devolvidoEm: '2026-10-30T15:00:00.000Z', origem: 'conferida', motivo } };
      } else {
        erros.push(`${requisicao.method()} ${url.pathname}`);
        return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota inesperada"}' });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    const titulo = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} — ${nome}`, exact: true });
    try {
      await pagina.goto(`${endereco}#/dtcs/devolvidas`);
      const abrir = pagina.getByRole('button', { name: `Abrir DTC_IPAM de ${nome}` });
      await abrir.waitFor();
      expect(await pagina.locator('thead th').allTextContents()).toContain('Devolvida por · em');
      const linha = pagina.locator('tbody tr').first();
      expect(await linha.innerText()).toContain('Coordenador fictício · 30/10/2026');
      // A lista não lê o motivo: só a abertura do documento o faz.
      expect(await linha.innerText()).not.toContain('Corrigir o período');
      expect(leiturasMotivo).toEqual([]);
      await abrir.click();
      await titulo.waitFor();
      const faixa = pagina.locator('.faixa-devolucao');
      await faixa.waitFor();
      expect((await faixa.innerText()).replace(/\s+/g, ' ')).toContain(`Devolvida por Coordenador fictício em 30/10: ${motivo}`);
      // O motivo é texto: nada de HTML interpretado.
      expect(await faixa.locator('b').count()).toBe(0);
      expect(leiturasMotivo).toEqual(['analista']);
      await faixa.getByRole('button', { name: 'Ir para a etapa', exact: true }).click();
      await pagina.getByRole('tab', { name: 'Períodos', exact: true }).waitFor();
      // Revisão da fatia 5: na edição o motivo continua à vista (já lido, sem nova leitura auditada) e sem o botão.
      expect((await faixa.innerText()).replace(/\s+/g, ' ')).toContain(`Devolvida por Coordenador fictício em 30/10: ${motivo}`);
      expect(await faixa.getByRole('button').count()).toBe(0);
      await pagina.getByRole('button', { name: 'Cancelar', exact: true }).click();
      await faixa.getByRole('button', { name: 'Ir para a etapa', exact: true }).waitFor();
      expect(leiturasMotivo).toEqual(['analista']);
      // Salva a correção: a DTC deixa de ser devolvida, a faixa sai e o motivo não é lido de novo.
      await faixa.getByRole('button', { name: 'Ir para a etapa', exact: true }).click();
      await pagina.getByRole('tab', { name: 'Identificação', exact: true }).click();
      await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome corrigido na DTC fictícia');
      await pagina.getByRole('tab', { name: 'Conferência', exact: true }).click();
      await pagina.getByLabel('Motivo da alteração').fill('Correção fictícia pedida na devolução');
      await pagina.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
      await pagina.getByRole('button', { name: 'Editar rascunho', exact: true }).waitFor();
      expect(await pagina.locator('.faixa-devolucao').count()).toBe(0);
      expect(leiturasMotivo).toEqual(['analista']);

      // Fora da aba Devolvidas (rascunho sem devolução) ou para quem não é o autor, a tela não pede o motivo.
      atual = documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'), 3);
      devolucoes.clear();
      papel = 'coordenador';
      await pagina.goto(`${endereco}#/dtcs/rascunhos`);
      await pagina.reload();
      await pagina.getByRole('button', { name: `Abrir DTC_IPAM de ${nome}` }).click();
      await titulo.waitFor();
      await pagina.locator('.painel-previa iframe').first().waitFor();
      expect(await pagina.locator('.faixa-devolucao').count()).toBe(0);
      expect(leiturasMotivo).toEqual(['analista']);
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
});
