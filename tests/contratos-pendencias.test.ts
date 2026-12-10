import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as contratos from '../packages/contratos/dist/index.js';

import { semCampos } from './apoio/objetos.js';

// Fatia 8 (T130; contracts/pendencias.md §1-§3): pendências do Início, recentes e painel do admin.
describe('contratos das pendências, dos recentes e do painel do admin', () => {
  const contagem = (
    DOF: number,
    DTC: number,
    unicoDocumentoId: string | null = null,
    tiposDtc: string[] = DTC > 0 ? ['DTC_IPAM'] : [],
  ) => ({ DOF, DTC, unicoDocumentoId, tiposDtc });
  const modeloAprovado = { DOF: true, DTC_IPAM: false, DTC_COMISSIONADO: false, DTC_INSS: false };

  it('aceita as filas por perfil, com o documento único só quando o total do cartão é 1', () => {
    const id = randomUUID();
    const analista = {
      meusRascunhos: contagem(2, 0),
      devolvidasAMim: contagem(0, 1, id),
      encaminhadasPorMim: contagem(0, 0),
      aguardandoMinhaConferencia: null,
      prontasParaEmitir: contagem(1, 0, randomUUID()),
      prontasComDadosAlterados: contagem(0, 0),
      modeloAprovado,
    };
    expect(contratos.pendenciasSchema.safeParse(analista).success).toBe(true);
    const admin = {
      meusRascunhos: null,
      devolvidasAMim: null,
      encaminhadasPorMim: null,
      aguardandoMinhaConferencia: null,
      prontasParaEmitir: null,
      prontasComDadosAlterados: null,
      modeloAprovado,
    };
    expect(contratos.pendenciasSchema.safeParse(admin).success).toBe(true);
    expect(
      contratos.pendenciasSchema.safeParse({
        ...analista,
        meusRascunhos: contagem(0, 3, null, ['DTC_IPAM', 'DTC_INSS']),
      }).success,
    ).toBe(true);
    for (const invalido of [
      { ...analista, meusRascunhos: contagem(2, 0, id) },
      { ...analista, devolvidasAMim: contagem(0, 1) },
      { ...analista, devolvidasAMim: contagem(0, 1, 'documento') },
      { ...analista, meusRascunhos: contagem(-1, 0) },
      { ...analista, meusRascunhos: contagem(1.5, 0) },
      { ...analista, meusRascunhos: { ...contagem(0, 0), DTC_IPAM: 1 } },
      { ...analista, modeloAprovado: { DOF: true } },
      // tiposDtc: só os tipos das DTCs contadas, sem repetir, e vazio só quando não há DTC (FR-018).
      { ...analista, devolvidasAMim: contagem(0, 1, id, []) },
      { ...analista, meusRascunhos: contagem(2, 0, null, ['DTC_IPAM']) },
      { ...analista, meusRascunhos: contagem(0, 2, null, ['DTC_IPAM', 'DTC_IPAM']) },
      { ...analista, meusRascunhos: contagem(0, 1, id, ['DTC_IPAM', 'DTC_INSS']) },
      { ...analista, meusRascunhos: contagem(0, 2, null, ['DOF']) },
      { ...analista, nome: 'Pessoa fictícia' },
    ])
      expect(contratos.pendenciasSchema.safeParse(invalido).success).toBe(false);
    const semCampo = semCampos(analista, ['aguardandoMinhaConferencia']);
    expect(contratos.pendenciasSchema.safeParse(semCampo).success).toBe(false);
  });

  it('aceita até 5 recentes só por identificadores e rótulos vindos da resposta', () => {
    const pessoa = randomUUID();
    const vinculo = randomUUID();
    const documento = randomUUID();
    for (const item of [`s:${pessoa}`, `s:${pessoa}:${vinculo}`, `d:${documento}`, `t:${documento}`]) {
      expect(contratos.itemRecenteSchema.safeParse(item).success, item).toBe(true);
    }
    for (const item of [
      `d:${documento}:${vinculo}`,
      `x:${documento}`,
      's:abc',
      '123.456.789-09',
      'Pessoa fictícia',
      `s:${pessoa.toUpperCase()}`,
    ]) {
      expect(contratos.itemRecenteSchema.safeParse(item).success, item).toBe(false);
    }
    expect(contratos.consultaRecentesSchema.safeParse([`d:${documento}`]).success).toBe(true);
    expect(contratos.consultaRecentesSchema.safeParse([]).success).toBe(true);
    expect(
      contratos.consultaRecentesSchema.safeParse(Array.from({ length: 6 }, () => `d:${randomUUID()}`)).success,
    ).toBe(false);
    const resposta = {
      itens: [
        { item: `s:${pessoa}`, rotulo: 'Pessoa fictícia · matrícula 15 · vínculo 1', situacao: null },
        { item: `d:${documento}`, rotulo: 'DOF · Pessoa fictícia', situacao: 'rascunhos' },
      ],
      descartados: [`t:${randomUUID()}`],
    };
    expect(contratos.recentesSchema.safeParse(resposta).success).toBe(true);
    expect(
      contratos.recentesSchema.safeParse({ ...resposta, itens: Array.from({ length: 6 }, () => resposta.itens[0]) })
        .success,
    ).toBe(false);
    expect(
      contratos.recentesSchema.safeParse({ ...resposta, itens: [{ ...resposta.itens[0], cpf: '12345678909' }] })
        .success,
    ).toBe(false);
  });

  it('guarda no navegador só { t, id, v?, em }, sem nome, CPF ou termo de busca (FR-024)', () => {
    const id = randomUUID();
    const em = '2026-11-30T12:00:00.000Z';
    for (const item of [
      { t: 'servidor', id, em },
      { t: 'servidor', id, v: randomUUID(), em },
      { t: 'dof', id, em },
      { t: 'dtc', id, em },
    ]) {
      expect(contratos.recenteArmazenadoSchema.safeParse(item).success, JSON.stringify(item)).toBe(true);
    }
    for (const item of [
      { t: 'servidor', id, em, nome: 'Pessoa fictícia' },
      { t: 'dof', id, v: randomUUID(), em },
      { t: 'emissao', id, em },
      { t: 'dof', id: '12345678909', em },
      { t: 'dof', id, em: 'ontem' },
      { t: 'servidor', id, v: 'Pessoa fictícia', em },
    ])
      expect(contratos.recenteArmazenadoSchema.safeParse(item).success, JSON.stringify(item)).toBe(false);
  });

  it('aceita o painel do admin só com contagens, datas e situações', () => {
    const painel = {
      ultimaCarga: {
        id: randomUUID(),
        canal: 'api',
        em: '2026-11-30T12:00:00.000Z',
        situacao: 'gravada',
        ocorrencias: 3,
      },
      atualizacaoAutomatica: { configurada: true, proximaEm: '2026-11-30T15:00:00.000Z', situacao: 'em_dia' },
      usuariosBloqueados: 1,
      exclusoes: { pendentes: 2, comFalha: 1 },
    };
    expect(contratos.painelAdminSchema.safeParse(painel).success).toBe(true);
    expect(
      contratos.painelAdminSchema.safeParse({
        ...painel,
        ultimaCarga: null,
        atualizacaoAutomatica: { configurada: false, proximaEm: null, situacao: 'nao_configurada' },
      }).success,
    ).toBe(true);
    for (const invalido of [
      { ...painel, ultimaCarga: { ...painel.ultimaCarga, canal: 'planilha' } },
      { ...painel, ultimaCarga: { ...painel.ultimaCarga, usuario: 'Operador fictício' } },
      { ...painel, usuariosBloqueados: -1 },
      { ...painel, exclusoes: { pendentes: 1 } },
      { ...painel, atualizacaoAutomatica: { ...painel.atualizacaoAutomatica, proximaEm: 'amanhã' } },
      { ...painel, nomesBloqueados: ['Operador fictício'] },
    ])
      expect(contratos.painelAdminSchema.safeParse(invalido).success).toBe(false);
  });
});
