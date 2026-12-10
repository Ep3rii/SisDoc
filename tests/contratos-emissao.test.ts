import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  criarRascunhoDofSchema,
  atualizarRascunhoDofSchema,
  emitirDofSchema,
  emitirDtcSchema,
  listaDocumentosSchema,
  situacaoEmissaoSchema,
} from '../packages/contratos/dist/index.js';
import * as contratos from '../packages/contratos/dist/index.js';

describe('contratos de domínio', () => {
  it('dispensa o motivo na criação da DOF e o exige, declarado, em toda alteração (fatia 2)', () => {
    const calculo = {
      pessoaId: randomUUID(),
      vinculoId: randomUUID(),
      inicio: '2024-01-01',
      fim: '2024-12-31',
      anos: [
        {
          ano: 2024,
          abrangencia: 'intervalo_declarado',
          faltas: 0,
          ts: 0,
          pf: 0,
          ip: 0,
          outros: 0,
          pb: 0,
          pv: 0,
          licencaPremio: 0,
        },
      ],
      confirmacaoDados: true,
    };
    const admissaoEsperada = '2024-01-01';
    const blocos = [{ id: randomUUID(), codigo: 'complementares', ativo: true, texto: 'Bloco fictício' }];
    // Criação: motivo, blocos e processo opcionais (contracts/rascunho-dof-gravacao.md §1).
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada }).success).toBe(true);
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, blocos, processo: '1234/5678' }).success).toBe(
      true,
    );
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, processo: null }).success).toBe(true);
    expect(criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, motivo: 'Informado' }).success).toBe(true);
    expect(
      criarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, blocos: [{ ...blocos[0], codigo: 'outro' }] })
        .success,
    ).toBe(false);
    // Alteração: o motivo é declarado no próprio schema, não herdado da criação por .extend.
    expect(atualizarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, revisao: 1 }).success).toBe(false);
    expect(atualizarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, revisao: 1, motivo: ' ' }).success).toBe(
      false,
    );
    expect(
      atualizarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, revisao: 1, motivo: 'Motivo' }).success,
    ).toBe(true);
    expect(
      atualizarRascunhoDofSchema.safeParse({ calculo, admissaoEsperada, revisao: 1, motivo: 'Motivo', blocos }).success,
    ).toBe(false);
  });

  it('aceita a emissão direta com prova do relatório e confirmação da revisão (DOF e DTC)', () => {
    const prova = 'a'.repeat(64);
    expect(emitirDofSchema.safeParse({ revisao: 2, provaFonte: prova }).success).toBe(true);
    expect(
      emitirDofSchema.safeParse({
        revisao: 2,
        provaFonte: prova,
        provaRelatorio: 'b'.repeat(64),
        revisaoConfirmada: true,
      }).success,
    ).toBe(true);
    expect(emitirDofSchema.safeParse({ revisao: 2, provaFonte: prova, revisaoConfirmada: false }).success).toBe(false);
    expect(emitirDofSchema.safeParse({ revisao: 2, provaFonte: prova, provaRelatorio: 'curta' }).success).toBe(false);
    expect(emitirDofSchema.safeParse({ revisao: 2, provaFonte: prova, oficial: true }).success).toBe(false);
    expect(emitirDtcSchema.safeParse({ revisao: 2, provaFonte: prova }).success).toBe(true);
    expect(emitirDtcSchema.safeParse({ revisao: 2, provaFonte: prova, revisaoConfirmada: true }).success).toBe(true);
    expect(emitirDtcSchema.safeParse({ revisao: 2, provaFonte: prova, revisaoConfirmada: false }).success).toBe(false);
  });

  it('mostra a conferência literal na situação da emissão, sem o antigo houveConferencia', () => {
    const base = {
      emissaoId: randomUUID(),
      documentoId: randomUUID(),
      tipo: 'DOF',
      numero: 'N° 1P/2026',
      emitidoEm: '2026-01-02T12:00:00.000Z',
      emitidoPorNome: 'Emitente fictício',
      status: 'emitido',
      canceladoEm: null,
      pdf: { status: 'pendente', tentativas: 0, erro: null, disponivel: false },
    };
    const conferida = {
      ...base,
      autorNome: 'Autor fictício',
      conferencia: 'coordenador',
      conferidoPorNome: 'Coordenador fictício',
      conferidoEm: '2026-01-02T11:00:00.000Z',
    };
    expect(situacaoEmissaoSchema.safeParse(conferida).success).toBe(true);
    expect(situacaoEmissaoSchema.safeParse({ ...conferida, conferencia: 'autor' }).success).toBe(true);
    expect(
      situacaoEmissaoSchema.safeParse({
        ...conferida,
        conferencia: 'sem_conferencia',
        conferidoPorNome: null,
        conferidoEm: null,
      }).success,
    ).toBe(true);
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
      id: randomUUID(),
      pessoaId: randomUUID(),
      vinculoId: randomUUID(),
      tipo: 'DOF',
      nome: 'Pessoa fictícia',
      matricula: 'FICTICIA',
      numeroVinculo: 1,
      autorNome: 'Autor fictício',
      situacao: 'rascunhos',
      revisao: 1,
      atualizadoEm: '2026-01-02T12:00:00.000Z',
      somenteLeitura: false,
      acoes,
      encaminhamento: null,
      devolucao: null,
      conferencia: null,
      emissao: null,
    };
    const lista = (itens: unknown[]) => ({
      itens,
      contagens: { rascunhos: 1, encaminhadas: 0, devolvidas: 0, conferidas: 0 },
      pagina: 1,
      totalPaginas: 1,
      total: 1,
    });
    expect(listaDocumentosSchema.safeParse(lista([item])).success).toBe(true);
    // Fatia 11 (T169; contracts/listas-documentos.md §1): o campo `conferenciaDof`, mantido por compatibilidade, saiu.
    expect(listaDocumentosSchema.safeParse(lista([{ ...item, conferenciaDof: null }])).success).toBe(false);
    const semAcoes: Record<string, unknown> = { ...item };
    delete semAcoes.acoes;
    expect(listaDocumentosSchema.safeParse(lista([semAcoes])).success).toBe(false);
    for (const flag of Object.keys(acoes)) {
      const incompletas: Record<string, boolean> = { ...acoes };
      delete incompletas[flag];
      expect(listaDocumentosSchema.safeParse(lista([{ ...item, acoes: incompletas }])).success, flag).toBe(false);
    }
    expect(listaDocumentosSchema.safeParse(lista([{ ...item, acoes: { ...acoes, cancelar: true } }])).success).toBe(
      false,
    );
  });
});

describe('contratos da gravação única da DOF (fatia 10)', () => {
  const calculo = {
    pessoaId: randomUUID(),
    vinculoId: randomUUID(),
    inicio: '2024-01-01',
    fim: '2024-12-31',
    anos: [
      {
        ano: 2024,
        abrangencia: 'intervalo_declarado',
        faltas: 0,
        ts: 0,
        pf: 0,
        ip: 0,
        outros: 0,
        pb: 0,
        pv: 0,
        licencaPremio: 0,
      },
    ],
    confirmacaoDados: true,
  };
  const admissaoEsperada = '2024-01-01';
  const blocos = [{ id: randomUUID(), codigo: 'complementares', ativo: true, texto: 'Bloco fictício' }];
  const base = { revisao: 2, motivo: 'Motivo único da gravação' };

  it('exige revisão, motivo e ao menos uma seção; cálculo e admissão juntos; remoção do processo confirmada', () => {
    const esquema = contratos.salvarRascunhoDofSchema;
    for (const valido of [
      { ...base, calculo, admissaoEsperada },
      { ...base, blocos },
      { ...base, processo: '1234/5678' },
      { ...base, processo: null, confirmarRemocaoProcesso: true },
      { ...base, calculo, admissaoEsperada, anosRemovidosConfirmados: [2023], blocos, processo: '1234/5678' },
    ])
      expect(esquema.safeParse(valido).success, JSON.stringify(Object.keys(valido))).toBe(true);
    for (const invalido of [
      base,
      { revisao: 2, blocos },
      { ...base, motivo: '   ', blocos },
      { ...base, revisao: 0, blocos },
      { ...base, calculo },
      { ...base, admissaoEsperada },
      { ...base, processo: null },
      { ...base, processo: '1234/5678', confirmarRemocaoProcesso: true },
      { ...base, confirmarRemocaoProcesso: true },
      { ...base, blocos, status: 'emitido' },
      { ...base, calculo, admissaoEsperada, anosRemovidosConfirmados: [2023, 2023] },
    ])
      expect(esquema.safeParse(invalido).success, JSON.stringify(invalido)).toBe(false);
    // Mensagens legíveis para o 400 (contracts/rascunho-dof-gravacao.md §2).
    const mensagens = (dados: unknown) => {
      const resultado = esquema.safeParse(dados);
      return resultado.success ? [] : resultado.error.issues.map((issue) => issue.message);
    };
    expect(mensagens(base)).toContain('Informe ao menos uma seção para salvar.');
    expect(mensagens({ ...base, calculo })).toContain('O cálculo e a admissão esperada vão juntos.');
    expect(mensagens({ ...base, processo: null })).toContain('A remoção do processo exige confirmação explícita.');
    expect(mensagens({ revisao: 2, blocos })).toContain('Informe o motivo dos lançamentos.');
  });

  it('a resposta traz só documento, revisão, data e as seções alteradas', () => {
    const esquema = contratos.resultadoSalvarRascunhoDofSchema;
    const resposta = {
      documentoId: randomUUID(),
      revisao: 3,
      salvoEm: '2026-12-03T12:00:00.000Z',
      secoesAlteradas: ['calculo', 'blocos'],
    };
    expect(esquema.safeParse(resposta).success).toBe(true);
    expect(esquema.safeParse({ ...resposta, secoesAlteradas: [] }).success).toBe(false);
    expect(esquema.safeParse({ ...resposta, secoesAlteradas: ['motivo'] }).success).toBe(false);
    expect(esquema.safeParse({ ...resposta, secoesAlteradas: ['blocos', 'blocos'] }).success).toBe(false);
    expect(esquema.safeParse({ ...resposta, motivo: 'indevido' }).success).toBe(false);
    expect(esquema.safeParse({ ...resposta, revisao: 0 }).success).toBe(false);
  });
});
