import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { afastamentoSchema, incorporacaoSchema, listaDocumentosSchema } from '../packages/contratos/dist/index.js';
import * as contratos from '../packages/contratos/dist/index.js';

describe('contratos de domínio', () => {
  it('distingue afastamentos anuais e intervalos sem aceitar formas misturadas', () => {
    expect(afastamentoSchema.safeParse({ forma: 'anual', tipo: 'licenca_ts', ano: 2024, dias: 366 }).success).toBe(
      true,
    );
    expect(
      afastamentoSchema.safeParse({
        forma: 'intervalo',
        tipo: 'falta',
        intervalo: { inicio: '2024-02-01', fim: '2024-02-29' },
      }).success,
    ).toBe(true);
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
    expect(
      incorporacaoSchema.safeParse({
        forma: 'anual',
        tipo: 'PB',
        ano: 2024,
        dias: 90,
        origem: 'Registro sintético',
      }).success,
    ).toBe(true);
    expect(
      incorporacaoSchema.safeParse({
        forma: 'intervalo',
        tipo: 'PV',
        intervalo: { inicio: '2024-01-01', fim: '2024-01-31' },
        convencao: 'exclusivo',
        origem: 'Registro sintético',
      }).success,
    ).toBe(true);
    for (const entrada of [
      { forma: 'anual', tipo: 'PB', ano: 2024, dias: -1, origem: 'Registro sintético' },
      { forma: 'anual', tipo: 'PB', ano: 2024, dias: 1, origem: ' ' },
      { forma: 'intervalo', tipo: 'PB', intervalo: { inicio: '2024-01-01', fim: '2024-01-31' }, origem: 'Teste' },
      {
        forma: 'intervalo',
        tipo: 'PV',
        intervalo: { inicio: '2024-02-01', fim: '2024-01-31' },
        convencao: 'inclusivo',
        origem: 'Teste',
      },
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
    const publicados = contratos as unknown as Record<
      string,
      { safeParse: (valor: unknown) => { success: boolean } } | undefined
    >;
    const esquema = publicados.ultimaDevolucaoDtcSchema;
    expect(esquema).toBeDefined();
    if (!esquema) return;
    const documentoId = randomUUID();
    const devolucao = {
      devolvidoPorNome: 'Coordenador fictício',
      devolvidoEm: '2026-01-02T12:00:00.000Z',
      origem: 'conferida',
      motivo: 'Ajuste fictício',
    };
    expect(esquema.safeParse({ documentoId, revisao: 2, devolucao: null }).success).toBe(true);
    expect(esquema.safeParse({ documentoId, revisao: 2, devolucao }).success).toBe(true);
    expect(
      esquema.safeParse({ documentoId, revisao: 2, devolucao: { ...devolucao, origem: 'encaminhada' } }).success,
    ).toBe(true);
    for (const invalida of [
      { ...devolucao, origem: 'outra' },
      { ...devolucao, motivo: '  ' },
      { ...devolucao, devolvidoPorNome: '' },
      { ...devolucao, cpf: 'indevido' },
      { ...devolucao, devolvidoEm: 'ontem' },
    ])
      expect(
        esquema.safeParse({ documentoId, revisao: 2, devolucao: invalida }).success,
        JSON.stringify(invalida),
      ).toBe(false);
    expect(esquema.safeParse({ documentoId, revisao: 0, devolucao: null }).success).toBe(false);
    expect(esquema.safeParse({ documentoId, revisao: 2 }).success).toBe(false);
  });

  it('exige encaminhamento, devolução sem motivo, conferência literal e elegibilidade da emissão nos itens das listas', () => {
    const acoes = { editar: false, conferir: false, devolver: false, emitir: true, retirarEncaminhamento: false };
    const item = {
      id: randomUUID(),
      pessoaId: randomUUID(),
      vinculoId: randomUUID(),
      tipo: 'DTC_IPAM',
      nome: 'Pessoa fictícia',
      matricula: 'FICTICIA',
      numeroVinculo: 1,
      autorNome: 'Autor fictício',
      situacao: 'conferidas',
      revisao: 3,
      atualizadoEm: '2026-01-02T12:00:00.000Z',
      somenteLeitura: false,
      acoes,
      encaminhamento: { destinatarioNome: 'Coordenador fictício', encaminhadoEm: '2026-01-01T12:00:00.000Z' },
      devolucao: { devolvidoPorNome: 'Coordenador fictício', devolvidoEm: '2026-01-01T13:00:00.000Z' },
      conferencia: { conferidoPorNome: 'Autor fictício', conferidoEm: '2026-01-02T11:00:00.000Z', peloAutor: true },
      emissao: { elegivel: false, motivo: 'dados_mudaram' },
    };
    const lista = (itens: unknown[]) => ({
      itens,
      contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 1 },
      pagina: 1,
      totalPaginas: 1,
      total: 1,
    });
    expect(listaDocumentosSchema.safeParse(lista([item])).success).toBe(true);
    for (const motivo of ['dados_mudaram', 'modelo_sem_aprovacao', 'encaminhamento_aberto', 'pendencias', null]) {
      expect(
        listaDocumentosSchema.safeParse(lista([{ ...item, emissao: { elegivel: motivo === null, motivo } }])).success,
        String(motivo),
      ).toBe(true);
    }
    expect(
      listaDocumentosSchema.safeParse(lista([{ ...item, emissao: { elegivel: false, motivo: 'outro' } }])).success,
    ).toBe(false);
    // Nenhum dos campos novos é opcional: ausência é null explícito.
    for (const campo of ['encaminhamento', 'devolucao', 'conferencia', 'emissao'] as const) {
      const semCampo: Record<string, unknown> = { ...item };
      delete semCampo[campo];
      expect(listaDocumentosSchema.safeParse(lista([semCampo])).success, campo).toBe(false);
      expect(listaDocumentosSchema.safeParse(lista([{ ...item, [campo]: null }])).success, campo).toBe(true);
    }
    // LGPD: a lista nunca carrega o motivo da devolução (lido sob demanda, com auditoria).
    expect(
      listaDocumentosSchema.safeParse(lista([{ ...item, devolucao: { ...item.devolucao, motivo: 'Motivo fictício' } }]))
        .success,
    ).toBe(false);
    expect(
      listaDocumentosSchema.safeParse(lista([{ ...item, conferencia: { ...item.conferencia, peloAutor: undefined } }]))
        .success,
    ).toBe(false);
    expect(
      listaDocumentosSchema.safeParse(
        lista([{ ...item, encaminhamento: { ...item.encaminhamento, destinatarioId: randomUUID() } }]),
      ).success,
    ).toBe(false);
  });
});
