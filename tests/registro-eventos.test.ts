import { HttpException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RegistroEventos, type CamposEvento } from '../apps/api/dist/infraestrutura/registro-eventos.js';
import { FiltroProblemas } from '../apps/api/dist/problemas.js';

function capturar(): { erro: string[]; padrao: string[] } {
  const erro: string[] = [];
  const padrao: string[] = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((linha: string | Uint8Array) => {
    erro.push(String(linha));
    return true;
  });
  vi.spyOn(process.stdout, 'write').mockImplementation((linha: string | Uint8Array) => {
    padrao.push(String(linha));
    return true;
  });
  return { erro, padrao };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('registro de eventos estruturado (Q13)', () => {
  it('escreve uma linha JSON com envelope fixo e os campos nomeados', () => {
    const saida = capturar();
    new RegistroEventos().paraContexto('PDF').aviso('pdf_emissao_falhou', {
      emissaoId: 'emissao-ficticia',
      tentativa: 2,
      repetivel: true,
      anterior: null,
      diagnostico: ['Error 23505'],
    });
    expect(saida.padrao).toEqual([]);
    expect(saida.erro).toHaveLength(1);
    const [linha] = saida.erro;
    expect(linha.endsWith('\n')).toBe(true);
    expect(linha.trimEnd()).not.toContain('\n');
    const evento = JSON.parse(linha);
    expect(Object.keys(evento).slice(0, 4)).toEqual(['em', 'nivel', 'contexto', 'evento']);
    expect(new Date(evento.em).toISOString()).toBe(evento.em);
    expect(evento).toMatchObject({
      nivel: 'aviso',
      contexto: 'PDF',
      evento: 'pdf_emissao_falhou',
      emissaoId: 'emissao-ficticia',
      tentativa: 2,
      repetivel: true,
      anterior: null,
      diagnostico: ['Error 23505'],
    });
  });

  it('manda erro e aviso para o stderr e informação para o stdout', () => {
    const saida = capturar();
    const registro = new RegistroEventos().paraContexto('Pull');
    registro.erro('pull_agenda_falhou');
    registro.aviso('pull_falhou', { modo: 'incremental' });
    registro.informacao('pull_concluido');
    expect(saida.erro.map((linha) => JSON.parse(linha).nivel)).toEqual(['erro', 'aviso']);
    expect(saida.padrao.map((linha) => JSON.parse(linha))).toEqual([
      expect.objectContaining({ nivel: 'informacao', contexto: 'Pull', evento: 'pull_concluido' }),
    ]);
  });

  it('não deixa um Error, um objeto ou o envelope vazarem por campos que contornam o tipo', () => {
    const saida = capturar();
    const erro = new Error('Pessoa Ficticia 12345678909');
    const campos = {
      erro,
      linha: { cpf: '12345678909' },
      lista: ['ok', erro],
      nivel: 'informacao',
      evento: 'outro',
      infinito: Number.POSITIVE_INFINITY,
    } as unknown as CamposEvento;
    new RegistroEventos().paraContexto('HTTP').erro('falha_interna', campos);
    const [linha] = saida.erro;
    expect(linha).not.toContain('12345678909');
    expect(linha).not.toContain('Pessoa Ficticia');
    expect(JSON.parse(linha)).toEqual({
      em: expect.any(String),
      nivel: 'erro',
      contexto: 'HTTP',
      evento: 'falha_interna',
      erro: '[omitido]',
      linha: '[omitido]',
      lista: '[omitido]',
      infinito: null,
    });
  });

  it('o filtro HTTP registra a falha interna só com status e diagnóstico', () => {
    const saida = capturar();
    const resposta = { headersSent: true, destroy: vi.fn() };
    const contexto = { switchToHttp: () => ({ getResponse: () => resposta }) };
    const filtro = new FiltroProblemas(new RegistroEventos());
    const falha = Object.assign(new Error('Key (cpf)=(12345678909) already exists.'), { code: '23505' });
    filtro.catch(falha, contexto as never);
    filtro.catch(new HttpException('Conflito fictício', 409), contexto as never);
    expect(saida.erro).toHaveLength(1);
    expect(saida.erro[0]).not.toContain('12345678909');
    expect(JSON.parse(saida.erro[0])).toEqual({
      em: expect.any(String),
      nivel: 'erro',
      contexto: 'HTTP',
      evento: 'falha_interna',
      status: 500,
      diagnostico: ['Error 23505'],
    });
  });
});
