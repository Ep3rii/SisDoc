import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  afastamentoSchema,
  ajusteCampoSchema,
  buscarServidoresQuerySchema,
  cpfSchema,
  criarDocumentoSchema,
  criarRascunhoDofSchema,
  dataFuncionalSchema,
  detalheServidorSchema,
  incorporacaoSchema,
  paginaBuscaServidoresSchema,
  atualizarRascunhoDofSchema,
  emitirDofSchema,
  emitirDtcSchema,
  listaDocumentosSchema,
  situacaoEmissaoSchema,
  solicitarCalculoDofSchema,
} from '../packages/contratos/dist/index.js';
import * as contratos from '../packages/contratos/dist/index.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';

describe('contratos de domínio', () => {
  it('valida datas civis sem depender do fuso e respeita os séculos bissextos', () => {
    for (const data of ['0001-01-01', '2000-02-29', '2024-02-29', '9999-12-31']) {
      expect(dataFuncionalSchema.parse(data)).toBe(data);
    }
    for (const data of [
      '0000-01-01', '1900-02-29', '2023-02-29', '2024-04-31', '2024-13-01',
      '2024-00-01', '2024-01-00', '2024-1-01', '29/02/2024', '2024-01-01T00:00:00Z',
    ]) {
      expect(dataFuncionalSchema.safeParse(data).success).toBe(false);
    }
  });

  it('normaliza CPF sintético e rejeita formato ou dígitos inválidos', () => {
    const cpf = cpfSintetico();
    const formatado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
    expect(cpfSchema.parse(` ${formatado} `)).toBe(cpf);
    expect(cpfSchema.parse(cpf)).toBe(cpf);
    expect(cpfSchema.safeParse(`${cpf.slice(0, -1)}${(Number(cpf.at(-1)) + 1) % 10}`).success).toBe(false);
    expect(cpfSchema.safeParse('000.000.000-00').success).toBe(false);
    expect(cpfSchema.safeParse(`${cpf.slice(0, 3)}-${cpf.slice(3)}`).success).toBe(false);
  });

  it('valida consultas e paginação de servidores sem aceitar parâmetros ambíguos', () => {
    const cpf = cpfSintetico();
    expect(buscarServidoresQuerySchema.parse({ q: '  Árvore  ', tipo: 'nome' }))
      .toEqual({ q: 'Árvore', tipo: 'nome', limite: 50 });
    // Sem termo não há lista de pessoas (FR-005): a consulta é recusada com mensagem própria.
    for (const semTermo of [{}, { limite: '50' }, { cursor: randomUUID() }, { limite: '50', cursor: randomUUID() }]) {
      const recusa = buscarServidoresQuerySchema.safeParse(semTermo);
      expect(recusa.success).toBe(false);
      expect(recusa.error?.issues.map((problema) => problema.message)).toContain('Informe o termo de busca.');
    }
    expect(buscarServidoresQuerySchema.parse({ q: cpf }).q).toBe(cpf);
    expect(buscarServidoresQuerySchema.parse({ q: cpf, tipo: 'cpf', limite: '50' }).limite).toBe(50);
    expect(buscarServidoresQuerySchema.safeParse({ q: '1.000001-2', tipo: 'matricula' }).success).toBe(true);
    for (const entrada of [
      { q: 'áé', tipo: 'nome' }, { q: 'abc\u0000', tipo: 'nome' },
      { q: '00000000000', tipo: 'cpf' }, { q: 'x'.repeat(101), tipo: 'matricula' },
      { q: 'nome', tipo: 'nome', limite: '0' }, { q: 'nome', tipo: 'nome', limite: '51' },
      { q: 'nome', tipo: 'nome', cursor: 'inválido' }, { q: 'nome', tipo: 'outro' },
      { q: 'nome', tipo: 'nome', campoExtra: true }, { tipo: 'nome' }, { q: '' },
    ]) {
      expect(buscarServidoresQuerySchema.safeParse(entrada).success).toBe(false);
    }
  });

  it('exige CPF completo válido na resposta de detalhes', () => {
    const pessoa = { id: randomUUID(), nome: 'Pessoa fictícia', cpf: cpfSintetico() };
    const detalhe = { pessoa, matriculas: [] };
    expect(detalheServidorSchema.safeParse(detalhe).success).toBe(true);
    expect(detalheServidorSchema.safeParse({
      ...detalhe, pessoa: { ...pessoa, cpf: '***.***.123-**' },
    }).success).toBe(false);
    expect(detalheServidorSchema.safeParse({
      ...detalhe, pessoa: { ...pessoa, cpf: '00000000000' },
    }).success).toBe(false);
    // A busca devolve só o CPF mascarado (D8); o CPF completo fica na ficha.
    const item = {
      pessoaId: pessoa.id, vinculoId: randomUUID(), nome: pessoa.nome, cpfMascarado: '***.000.001-**',
      matricula: '0002', numeroVinculo: 1, situacao: 'ATIVO', cargo: 'CARGO FICTICIO', orgao: null,
    };
    expect(paginaBuscaServidoresSchema.safeParse({ itens: [item], proximoCursor: null }).success).toBe(true);
    for (const mascara of ['***.***.123-**', pessoa.cpf, '000.000.001-00', '***.000.001-00', '***.0000.001-**']) {
      expect(paginaBuscaServidoresSchema.safeParse({
        itens: [{ ...item, cpfMascarado: mascara }], proximoCursor: null,
      }).success).toBe(false);
    }
    const { cpfMascarado: _mascarado, ...semMascara } = item;
    expect(paginaBuscaServidoresSchema.safeParse({ itens: [{ ...semMascara, cpf: pessoa.cpf }], proximoCursor: null }).success).toBe(false);
    expect(paginaBuscaServidoresSchema.safeParse({ itens: [{ ...item, cpf: pessoa.cpf }], proximoCursor: null }).success).toBe(false);
  });

  it('exige confirmação e não permite escolher a regra ou a posse no cálculo de DOF', () => {
    const entrada = {
      pessoaId: randomUUID(), vinculoId: randomUUID(), inicio: '2024-01-01', fim: '2024-12-31',
      anos: [{
        ano: 2024, abrangencia: 'intervalo_declarado', faltas: 0, ts: 0, pf: 0,
        ip: 0, outros: 0, pb: 0, pv: 0, licencaPremio: 0,
      }],
      confirmacaoDados: true,
    };
    expect(solicitarCalculoDofSchema.safeParse(entrada).success).toBe(true);
    for (const invalida of [
      { ...entrada, confirmacaoDados: false },
      { ...entrada, posse: '2024-01-01' },
      { ...entrada, regras: {} },
      { ...entrada, fim: '2023-12-31' },
      { ...entrada, anos: [{ ...entrada.anos[0], faltas: -1 }] },
    ]) {
      expect(solicitarCalculoDofSchema.safeParse(invalida).success).toBe(false);
    }
  });

  it('valida limites, ordem e sobreposição inclusiva dos períodos', () => {
    const pessoaId = randomUUID();
    const vinculoId = randomUUID();
    const periodos = [
      { inicio: '2000-01-01', fim: '2000-12-31' },
      { inicio: '2001-01-01', fim: '2001-12-31' },
      { inicio: '2002-01-01', fim: '2002-12-31' },
      { inicio: '2003-01-01', fim: '2003-12-31' },
    ];
    const entrada = { tipo: 'DTC_INSS', pessoaId, vinculoId, periodos };
    expect(criarDocumentoSchema.safeParse(entrada).success).toBe(true);
    expect(criarDocumentoSchema.safeParse({ ...entrada, periodos: [...periodos].reverse() }).success).toBe(true);
    expect(criarDocumentoSchema.safeParse({ ...entrada, tipo: 'DOF', periodos: [periodos[0]] }).success).toBe(true);
    expect(criarDocumentoSchema.safeParse({ ...entrada, tipo: 'DOF' }).success).toBe(false);
    expect(criarDocumentoSchema.safeParse({ ...entrada, periodos: [] }).success).toBe(false);
    expect(criarDocumentoSchema.safeParse({ ...entrada, periodos: [...periodos, periodos[0]] }).success).toBe(false);
    expect(criarDocumentoSchema.safeParse({
      ...entrada, periodos: [periodos[0], { inicio: '2000-12-31', fim: '2001-12-31' }],
    }).success).toBe(false);
    expect(criarDocumentoSchema.safeParse({
      ...entrada, periodos: [{ inicio: '2000-12-31', fim: '2000-01-01' }],
    }).success).toBe(false);
    expect(criarDocumentoSchema.safeParse({ ...entrada, status: 'emitido' }).success).toBe(false);
    expect(criarDocumentoSchema.safeParse({ ...entrada, pessoaId: 'inválido' }).success).toBe(false);
  });

  it('exige justificativa não vazia para ajustes', () => {
    const ajuste = { campo: 'cargo', valorOriginal: 'anterior', valorNovo: 'novo', motivo: 'Correção justificada' };
    expect(ajusteCampoSchema.parse(ajuste)).toEqual(ajuste);
    expect(ajusteCampoSchema.safeParse({ ...ajuste, motivo: '  ' }).success).toBe(false);
    expect(ajusteCampoSchema.safeParse({ ...ajuste, campo: '' }).success).toBe(false);
    expect(ajusteCampoSchema.safeParse({ ...ajuste, valorNovo: undefined }).success).toBe(false);
    expect(ajusteCampoSchema.safeParse({ ...ajuste, outro: true }).success).toBe(false);
  });

  it('valida motivo, revisão e identidade fixa nos contratos de rascunho', () => {
    const calculo = {
      pessoaId: randomUUID(), vinculoId: randomUUID(), inicio: '2024-01-01', fim: '2024-12-31',
      anos: [{
        ano: 2024, abrangencia: 'intervalo_declarado', faltas: 0, ts: 0, pf: 0,
        ip: 0, outros: 0, pb: 0, pv: 0, licencaPremio: 0,
      }],
      confirmacaoDados: true,
    };
    const admissaoEsperada = '2024-01-01';
    expect(criarRascunhoDofSchema.parse({ calculo, admissaoEsperada, motivo: '  Conferência  ' }).motivo).toBe('Conferência');
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, motivo: ' ' }).success).toBe(false);
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, motivo: 'x'.repeat(2001) }).success).toBe(false);
    expect(criarRascunhoDofSchema.safeParse({ calculo, motivo: 'Motivo' }).success).toBe(false);
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada: 'data inválida', motivo: 'Motivo' }).success).toBe(false);
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, motivo: 'Motivo', status: 'emitido' }).success).toBe(false);
    expect(atualizarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, motivo: 'Motivo', revisao: 1 }).success).toBe(true);
    expect(atualizarRascunhoDofSchema.safeParse({
      calculo, admissaoEsperada, motivo: 'Motivo', revisao: 1, anosRemovidosConfirmados: [2023, 2024],
    }).success).toBe(true);
    expect(atualizarRascunhoDofSchema.safeParse({
      calculo, admissaoEsperada, motivo: 'Motivo', revisao: 1, anosRemovidosConfirmados: [2024, 2024],
    }).success).toBe(false);
    for (const revisao of [0, -1, 1.5, 2147483648, '1']) {
      expect(atualizarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, motivo: 'Motivo', revisao }).success).toBe(false);
    }
  });

  it('dispensa o motivo na criação da DOF e o exige, declarado, em toda alteração (fatia 2)', () => {
    const calculo = {
      pessoaId: randomUUID(), vinculoId: randomUUID(), inicio: '2024-01-01', fim: '2024-12-31',
      anos: [{
        ano: 2024, abrangencia: 'intervalo_declarado', faltas: 0, ts: 0, pf: 0,
        ip: 0, outros: 0, pb: 0, pv: 0, licencaPremio: 0,
      }],
      confirmacaoDados: true,
    };
    const admissaoEsperada = '2024-01-01';
    const blocos = [{ id: randomUUID(), codigo: 'complementares', ativo: true, texto: 'Bloco fictício' }];
    // Criação: motivo, blocos e processo opcionais (contracts/rascunho-dof-gravacao.md §1).
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada }).success).toBe(true);
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, blocos, processo: '1234/5678' }).success).toBe(true);
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, processo: null }).success).toBe(true);
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, motivo: 'Informado' }).success).toBe(true);
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, blocos: [{ ...blocos[0], codigo: 'outro' }] }).success)
      .toBe(false);
    // Alteração: o motivo é declarado no próprio schema, não herdado da criação por .extend.
    expect(atualizarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, revisao: 1 }).success).toBe(false);
    expect(atualizarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, revisao: 1, motivo: ' ' }).success).toBe(false);
    expect(atualizarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, revisao: 1, motivo: 'Motivo' }).success).toBe(true);
    expect(atualizarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, revisao: 1, motivo: 'Motivo', blocos }).success)
      .toBe(false);
  });

  it('aceita a emissão direta com prova do relatório e confirmação da revisão (DOF e DTC)', () => {
    const prova = 'a'.repeat(64);
    expect(emitirDofSchema.safeParse({ revisao: 2, provaFonte: prova }).success).toBe(true);
    expect(emitirDofSchema.safeParse({ revisao: 2, provaFonte: prova, provaRelatorio: 'b'.repeat(64), revisaoConfirmada: true }).success)
      .toBe(true);
    expect(emitirDofSchema.safeParse({ revisao: 2, provaFonte: prova, revisaoConfirmada: false }).success).toBe(false);
    expect(emitirDofSchema.safeParse({ revisao: 2, provaFonte: prova, provaRelatorio: 'curta' }).success).toBe(false);
    expect(emitirDofSchema.safeParse({ revisao: 2, provaFonte: prova, oficial: true }).success).toBe(false);
    expect(emitirDtcSchema.safeParse({ revisao: 2, provaFonte: prova }).success).toBe(true);
    expect(emitirDtcSchema.safeParse({ revisao: 2, provaFonte: prova, revisaoConfirmada: true }).success).toBe(true);
    expect(emitirDtcSchema.safeParse({ revisao: 2, provaFonte: prova, revisaoConfirmada: false }).success).toBe(false);
  });

  it('mostra a conferência literal na situação da emissão, sem o antigo houveConferencia', () => {
    const base = {
      emissaoId: randomUUID(), documentoId: randomUUID(), tipo: 'DOF', numero: 'N° 1P/2026',
      emitidoEm: '2026-01-02T12:00:00.000Z', emitidoPorNome: 'Emitente fictício', status: 'emitido', canceladoEm: null,
      pdf: { status: 'pendente', tentativas: 0, erro: null, disponivel: false },
    };
    const conferida = {
      ...base, autorNome: 'Autor fictício', conferencia: 'coordenador',
      conferidoPorNome: 'Coordenador fictício', conferidoEm: '2026-01-02T11:00:00.000Z',
    };
    expect(situacaoEmissaoSchema.safeParse(conferida).success).toBe(true);
    expect(situacaoEmissaoSchema.safeParse({ ...conferida, conferencia: 'autor' }).success).toBe(true);
    expect(situacaoEmissaoSchema.safeParse({
      ...conferida, conferencia: 'sem_conferencia', conferidoPorNome: null, conferidoEm: null,
    }).success).toBe(true);
    expect(situacaoEmissaoSchema.safeParse(base).success).toBe(false);
    for (const campo of ['autorNome', 'conferencia', 'conferidoPorNome', 'conferidoEm'] as const) {
      const semCampo: Record<string, unknown> = { ...conferida };
      delete semCampo[campo];
      expect(situacaoEmissaoSchema.safeParse(semCampo).success, campo).toBe(false);
    }
    expect(situacaoEmissaoSchema.safeParse({ ...conferida, conferencia: 'houve' }).success).toBe(false);
    expect(situacaoEmissaoSchema.safeParse({ ...conferida, houveConferencia: true }).success).toBe(false);
  });

  it('exige as flags de ação por item nas listas de documentos', () => {
    const acoes = { editar: true, conferir: true, devolver: false, emitir: false, retirarEncaminhamento: false };
    const item = {
      id: randomUUID(), pessoaId: randomUUID(), vinculoId: randomUUID(), tipo: 'DOF', nome: 'Pessoa fictícia',
      matricula: 'FICTICIA', numeroVinculo: 1, autorNome: 'Autor fictício', situacao: 'rascunhos', revisao: 1,
      atualizadoEm: '2026-01-02T12:00:00.000Z', somenteLeitura: false, conferenciaDof: null, acoes,
      encaminhamento: null, devolucao: null, conferencia: null, emissao: null,
    };
    const lista = (itens: unknown[]) => ({
      itens, contagens: { rascunhos: 1, encaminhadas: 0, devolvidas: 0, conferidas: 0 }, pagina: 1, totalPaginas: 1, total: 1,
    });
    expect(listaDocumentosSchema.safeParse(lista([item])).success).toBe(true);
    const semAcoes: Record<string, unknown> = { ...item };
    delete semAcoes.acoes;
    expect(listaDocumentosSchema.safeParse(lista([semAcoes])).success).toBe(false);
    for (const flag of Object.keys(acoes)) {
      const incompletas: Record<string, boolean> = { ...acoes };
      delete incompletas[flag];
      expect(listaDocumentosSchema.safeParse(lista([{ ...item, acoes: incompletas }])).success, flag).toBe(false);
    }
    expect(listaDocumentosSchema.safeParse(lista([{ ...item, acoes: { ...acoes, cancelar: true } }])).success).toBe(false);
  });

  it('distingue afastamentos anuais e intervalos sem aceitar formas misturadas', () => {
    expect(afastamentoSchema.safeParse({ forma: 'anual', tipo: 'licenca_ts', ano: 2024, dias: 366 }).success).toBe(true);
    expect(afastamentoSchema.safeParse({
      forma: 'intervalo', tipo: 'falta', intervalo: { inicio: '2024-02-01', fim: '2024-02-29' },
    }).success).toBe(true);
    for (const entrada of [
      { forma: 'anual', tipo: 'falta', ano: 2024, dias: -1 },
      { forma: 'anual', tipo: 'falta', ano: 2024, dias: 367 },
      { forma: 'anual', tipo: 'falta', ano: 0, dias: 1 },
      { forma: 'anual', tipo: 'falta', ano: 2024, dias: 1, intervalo: {} },
      { forma: 'intervalo', tipo: 'falta', intervalo: { inicio: '2024-02-29', fim: '2024-02-01' } },
      { forma: 'intervalo', tipo: 'desconhecido', intervalo: { inicio: '2024-01-01', fim: '2024-01-02' } },
    ]) {
      expect(afastamentoSchema.safeParse(entrada).success).toBe(false);
    }
  });

  it('exige origem e convenção explícita para incorporações por intervalo', () => {
    expect(incorporacaoSchema.safeParse({
      forma: 'anual', tipo: 'PB', ano: 2024, dias: 90, origem: 'Registro sintético',
    }).success).toBe(true);
    expect(incorporacaoSchema.safeParse({
      forma: 'intervalo', tipo: 'PV', intervalo: { inicio: '2024-01-01', fim: '2024-01-31' },
      convencao: 'exclusivo', origem: 'Registro sintético',
    }).success).toBe(true);
    for (const entrada of [
      { forma: 'anual', tipo: 'PB', ano: 2024, dias: -1, origem: 'Registro sintético' },
      { forma: 'anual', tipo: 'PB', ano: 2024, dias: 1, origem: ' ' },
      { forma: 'intervalo', tipo: 'PB', intervalo: { inicio: '2024-01-01', fim: '2024-01-31' }, origem: 'Teste' },
      { forma: 'intervalo', tipo: 'PV', intervalo: { inicio: '2024-02-01', fim: '2024-01-31' }, convencao: 'inclusivo', origem: 'Teste' },
      { forma: 'anual', tipo: 'inexistente', ano: 2024, dias: 1, origem: 'Teste' },
    ]) {
      expect(incorporacaoSchema.safeParse(entrada).success).toBe(false);
    }
  });

  // Fatia 3 (contracts/dtc-encaminhamento-e-devolucao.md §4, "Contratos"): nomes neutros, com os da DOF como alias.
  it('publica os esquemas de encaminhamento com nomes neutros e mantém os nomes da DOF como alias', () => {
    const publicados = contratos as unknown as Record<string, unknown>;
    expect(publicados.encaminharDocumentoSchema).toBeDefined();
    expect(publicados.recolherDocumentoSchema).toBeDefined();
    expect(publicados.encaminharRascunhoDofSchema).toBe(publicados.encaminharDocumentoSchema);
    expect(publicados.recolherRascunhoDofSchema).toBe(publicados.recolherDocumentoSchema);
    const encaminhar = publicados.encaminharDocumentoSchema as typeof contratos.encaminharRascunhoDofSchema;
    const recolher = publicados.recolherDocumentoSchema as typeof contratos.recolherRascunhoDofSchema;
    expect(encaminhar.safeParse({ revisao: 2, destinatarioId: randomUUID() }).success).toBe(true);
    expect(encaminhar.safeParse({ revisao: 2 }).success).toBe(false);
    expect(recolher.safeParse({ revisao: 2, motivo: 'Motivo sintético' }).success).toBe(true);
    expect(recolher.safeParse({ revisao: 2 }).success).toBe(false);
  });

  // Fatia 5 (contracts/dtc-encaminhamento-e-devolucao.md §1; contracts/listas-documentos.md §1).
  it('publica ultimaDevolucaoDtcSchema com a forma da DOF, origem e motivo legível', () => {
    const publicados = contratos as unknown as Record<string, { safeParse: (valor: unknown) => { success: boolean } } | undefined>;
    const esquema = publicados.ultimaDevolucaoDtcSchema;
    expect(esquema).toBeDefined();
    if (!esquema) return;
    const documentoId = randomUUID();
    const devolucao = { devolvidoPorNome: 'Coordenador fictício', devolvidoEm: '2026-01-02T12:00:00.000Z', origem: 'conferida',
      motivo: 'Ajuste fictício' };
    expect(esquema.safeParse({ documentoId, revisao: 2, devolucao: null }).success).toBe(true);
    expect(esquema.safeParse({ documentoId, revisao: 2, devolucao }).success).toBe(true);
    expect(esquema.safeParse({ documentoId, revisao: 2, devolucao: { ...devolucao, origem: 'encaminhada' } }).success).toBe(true);
    for (const invalida of [
      { ...devolucao, origem: 'outra' }, { ...devolucao, motivo: '  ' }, { ...devolucao, devolvidoPorNome: '' },
      { ...devolucao, cpf: 'indevido' }, { ...devolucao, devolvidoEm: 'ontem' },
    ]) expect(esquema.safeParse({ documentoId, revisao: 2, devolucao: invalida }).success, JSON.stringify(invalida)).toBe(false);
    expect(esquema.safeParse({ documentoId, revisao: 0, devolucao: null }).success).toBe(false);
    expect(esquema.safeParse({ documentoId, revisao: 2 }).success).toBe(false);
  });

  it('exige encaminhamento, devolução sem motivo, conferência literal e elegibilidade da emissão nos itens das listas', () => {
    const acoes = { editar: false, conferir: false, devolver: false, emitir: true, retirarEncaminhamento: false };
    const item = {
      id: randomUUID(), pessoaId: randomUUID(), vinculoId: randomUUID(), tipo: 'DTC_IPAM', nome: 'Pessoa fictícia',
      matricula: 'FICTICIA', numeroVinculo: 1, autorNome: 'Autor fictício', situacao: 'conferidas', revisao: 3,
      atualizadoEm: '2026-01-02T12:00:00.000Z', somenteLeitura: false, conferenciaDof: null, acoes,
      encaminhamento: { destinatarioNome: 'Coordenador fictício', encaminhadoEm: '2026-01-01T12:00:00.000Z' },
      devolucao: { devolvidoPorNome: 'Coordenador fictício', devolvidoEm: '2026-01-01T13:00:00.000Z' },
      conferencia: { conferidoPorNome: 'Autor fictício', conferidoEm: '2026-01-02T11:00:00.000Z', peloAutor: true },
      emissao: { elegivel: false, motivo: 'dados_mudaram' },
    };
    const lista = (itens: unknown[]) => ({
      itens, contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 1 }, pagina: 1, totalPaginas: 1, total: 1,
    });
    expect(listaDocumentosSchema.safeParse(lista([item])).success).toBe(true);
    for (const motivo of ['dados_mudaram', 'modelo_sem_aprovacao', 'encaminhamento_aberto', 'pendencias', null]) {
      expect(listaDocumentosSchema.safeParse(lista([{ ...item, emissao: { elegivel: motivo === null, motivo } }])).success, String(motivo))
        .toBe(true);
    }
    expect(listaDocumentosSchema.safeParse(lista([{ ...item, emissao: { elegivel: false, motivo: 'outro' } }])).success).toBe(false);
    // Nenhum dos campos novos é opcional: ausência é null explícito.
    for (const campo of ['encaminhamento', 'devolucao', 'conferencia', 'emissao', 'conferenciaDof'] as const) {
      const semCampo: Record<string, unknown> = { ...item };
      delete semCampo[campo];
      expect(listaDocumentosSchema.safeParse(lista([semCampo])).success, campo).toBe(false);
      expect(listaDocumentosSchema.safeParse(lista([{ ...item, [campo]: null }])).success, campo).toBe(true);
    }
    // LGPD: a lista nunca carrega o motivo da devolução (lido sob demanda, com auditoria).
    expect(listaDocumentosSchema.safeParse(lista([{ ...item, devolucao: { ...item.devolucao, motivo: 'Motivo fictício' } }])).success)
      .toBe(false);
    expect(listaDocumentosSchema.safeParse(lista([{ ...item, conferencia: { ...item.conferencia, peloAutor: undefined } }])).success)
      .toBe(false);
    expect(listaDocumentosSchema.safeParse(lista([{ ...item, encaminhamento: { ...item.encaminhamento, destinatarioId: randomUUID() } }]))
      .success).toBe(false);
  });

});
