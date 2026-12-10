import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as contratos from '../packages/contratos/dist/index.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';

// Fatia 9 (T140; contracts/emitidos-busca.md; contracts/auditoria.md §1-§3): busca de emissões e auditoria filtrada.
describe('contratos da busca de emissões e da auditoria filtrada (fatia 9)', () => {
  const consulta = (dados: Partial<Record<string, string>>) => contratos.consultaEmissoesSchema.safeParse(dados);
  const mensagens = (dados: Partial<Record<string, string>>) => {
    const resultado = consulta(dados);
    return resultado.success ? [] : resultado.error.issues.map((problema) => problema.message);
  };

  it('aceita o número no formato real N° nP/aaaa, com ou sem "N°", sufixo e ano, e recusa outros formatos', () => {
    for (const numero of [
      'N° 12P/2026',
      'Nº 12P/2026',
      'N°12/2026',
      '12P/2026',
      '12/2026',
      '12',
      '12P',
      'n° 3p/2025',
    ]) {
      expect(consulta({ numero }).success, numero).toBe(true);
    }
    for (const numero of ['DOF/2026/12', '12/26', 'N° /2026', '1234567890', '12X/2026', 'abc', '12P/2026/1']) {
      expect(consulta({ numero }).success, numero).toBe(false);
    }
    expect(contratos.interpretarNumeroEmissao('N° 12P/2026')).toEqual({ numero: 12, somenteDof: true, ano: 2026 });
    expect(contratos.interpretarNumeroEmissao('12/2025')).toEqual({ numero: 12, somenteDof: false, ano: 2025 });
    expect(contratos.interpretarNumeroEmissao('7')).toEqual({ numero: 7, somenteDof: false, ano: null });
    expect(contratos.interpretarNumeroEmissao('DOF/2026/7')).toBeNull();
  });

  it('segue as regras de q da busca de servidores: nome com 3 letras, CPF válido e matrícula de até 15', () => {
    const cpf = cpfSintetico();
    expect(consulta({ q: 'Ana', tipoBusca: 'nome' }).success).toBe(true);
    expect(mensagens({ q: 'An', tipoBusca: 'nome' })).toContain(
      'Informe ao menos três caracteres para buscar por nome.',
    );
    expect(consulta({ q: cpf, tipoBusca: 'cpf' }).success).toBe(true);
    expect(
      consulta({ q: `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`, tipoBusca: 'cpf' })
        .success,
    ).toBe(true);
    expect(mensagens({ q: '123.456.789-00', tipoBusca: 'cpf' })).toContain('Informe um CPF válido.');
    expect(consulta({ q: '15-1', tipoBusca: 'matricula' }).success).toBe(true);
    expect(mensagens({ q: '1234567890123456', tipoBusca: 'matricula' })).toContain(
      'Matrícula excede o limite permitido.',
    );
    expect(consulta({ q: '15-1' }).success).toBe(true);
    expect(consulta({ tipoBusca: 'nome' }).success).toBe(false);
    expect(consulta({ q: '  ' }).success).toBe(false);
    expect(consulta({ q: 'x'.repeat(201) }).success).toBe(false);
  });

  it('exige de <= ate, tipo coerente com o grupo e um filtro no escopo todos', () => {
    expect(consulta({ de: '2026-01-01', ate: '2026-01-01' }).success).toBe(true);
    expect(mensagens({ de: '2026-02-01', ate: '2026-01-31' })).toContain(
      'A data inicial deve ser anterior ou igual à final.',
    );
    expect(consulta({ de: '2026-02-30' }).success).toBe(false);
    expect(consulta({ grupo: 'DOF', tipo: 'DOF' }).success).toBe(true);
    expect(consulta({ grupo: 'DTC', tipo: 'DTC_INSS' }).success).toBe(true);
    expect(mensagens({ grupo: 'DOF', tipo: 'DTC_IPAM' })).toContain('O tipo não pertence ao grupo escolhido.');
    expect(mensagens({ grupo: 'DTC', tipo: 'DOF' })).toContain('O tipo não pertence ao grupo escolhido.');
    expect(mensagens({ grupo: 'DTC', numero: '12P/2026' })).toContain(
      'O sufixo P identifica a DOF; confira o grupo ou o tipo.',
    );
    const semFiltro = 'Informe um número, um termo ou um período para buscar em todas as emissões.';
    expect(contratos.MENSAGEM_TODAS_SEM_FILTRO).toBe(semFiltro);
    expect(mensagens({ escopo: 'todos' })).toEqual([semFiltro]);
    expect(mensagens({ escopo: 'todos', grupo: 'DOF', situacao: 'cancelado' })).toEqual([semFiltro]);
    for (const filtro of [{ numero: '1' }, { q: 'Ana' }, { de: '2026-01-01' }, { ate: '2026-01-01' }]) {
      expect(consulta({ escopo: 'todos', ...filtro }).success, JSON.stringify(filtro)).toBe(true);
    }
    expect(consulta({}).success).toBe(true);
    expect(contratos.consultaEmissoesSchema.parse({})).toMatchObject({ escopo: 'proprio', limite: 25 });
    expect(consulta({ limite: '51' }).success).toBe(false);
    expect(consulta({ cursor: 'abc' }).success).toBe(false);
    expect(consulta({ cpf: '12345678909' }).success).toBe(false);
  });

  it('pagina emissões com conferência literal, exclusão em andamento e cursor UUID', () => {
    const item = {
      emissaoId: randomUUID(),
      documentoId: randomUUID(),
      tipo: 'DOF',
      numero: 'N° 1P/2026',
      emitidoEm: '2026-11-01T12:00:00.000Z',
      emitidoPorNome: 'Emitente fictício',
      status: 'emitido',
      canceladoEm: null,
      pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
      autorNome: 'Autor fictício',
      conferencia: 'coordenador',
      conferidoPorNome: 'Conferente fictício',
      conferidoEm: '2026-11-01T11:00:00.000Z',
      nome: 'Pessoa fictícia',
      matricula: '15',
      revisao: 2,
      podeCopiar: true,
      podeCancelar: false,
      podeBaixar: true,
      podeExcluir: false,
      exclusaoEmAndamento: false,
    };
    const pagina = { itens: [item], proximoCursor: randomUUID() };
    expect(contratos.paginaEmissoesSchema.safeParse(pagina).success).toBe(true);
    expect(contratos.paginaEmissoesSchema.safeParse({ ...pagina, proximoCursor: null }).success).toBe(true);
    for (const invalido of [
      { ...pagina, proximoCursor: '10' },
      { ...pagina, itens: Array.from({ length: 51 }, () => item) },
      { ...pagina, itens: [{ ...item, conferencia: 'ninguem' }] },
      { ...pagina, itens: [{ ...item, exclusaoEmAndamento: undefined }] },
      { ...pagina, itens: [{ ...item, cpf: '12345678909' }] },
      { ...pagina, total: 1 },
    ])
      expect(contratos.paginaEmissoesSchema.safeParse(invalido).success).toBe(false);
  });

  it('estende a consulta da auditoria de forma compatível: sem filtros continua; com filtro, período de até 92 dias', () => {
    const auditoria = (dados: Partial<Record<string, string>>) => contratos.paginaAuditoriaQuerySchema.safeParse(dados);
    const exportacao = (dados: Partial<Record<string, string>>) =>
      contratos.exportacaoAuditoriaQuerySchema.safeParse(dados);
    const semPeriodo = 'Informe um período de até 92 dias ou filtre por usuário, matrícula ou documento.';
    expect(contratos.MENSAGEM_AUDITORIA_SEM_PERIODO).toBe(semPeriodo);
    expect(auditoria({}).success).toBe(true);
    expect(auditoria({ limite: '2', cursor: '15' }).success).toBe(true);
    expect(auditoria({ de: '2026-01-01', ate: '2026-04-02' }).success).toBe(true);
    const longo = auditoria({ de: '2026-01-01', ate: '2026-04-03' });
    expect(longo.success).toBe(false);
    expect(longo.error?.issues.map((problema) => problema.message)).toContain(semPeriodo);
    for (const dados of [{ acao: 'dof_emitida' }, { de: '2026-01-01' }, { ate: '2026-01-01' }]) {
      expect(auditoria(dados).success, JSON.stringify(dados)).toBe(false);
    }
    for (const dados of [
      { usuario: 'ADMIN-01' },
      { matricula: '15' },
      { documento: randomUUID() },
      { documento: 'N° 12P/2026' },
      { documento: '12/2026' },
      { usuario: 'ADMIN-01', de: '2020-01-01', ate: '2026-12-31', acao: 'login' },
    ]) {
      expect(auditoria(dados).success, JSON.stringify(dados)).toBe(true);
    }
    for (const dados of [
      { acao: 'Dof-Emitida', de: '2026-01-01', ate: '2026-01-02' },
      { documento: 'DOF/2026/12' },
      { matricula: '1234567890123456' },
      { usuario: 'x'.repeat(41) },
      { de: '2026-02-01', ate: '2026-01-01', usuario: 'A' },
      { cursor: 'abc' },
      { ip: '127.0.0.1' },
    ]) {
      expect(auditoria(dados).success, JSON.stringify(dados)).toBe(false);
    }
    // A exportação não tem cursor nem limite e, sem filtro, também exige o período.
    expect(exportacao({}).success).toBe(false);
    expect(exportacao({ de: '2026-01-01', ate: '2026-01-31' }).success).toBe(true);
    expect(exportacao({ usuario: 'ADMIN-01' }).success).toBe(true);
    expect(exportacao({ de: '2026-01-01', ate: '2026-01-31', cursor: '10' }).success).toBe(false);
  });

  it('itens da auditoria trazem frase, nome, matrícula e alvo, nunca detalhes nem ip', () => {
    const item = {
      id: '15',
      em: '2026-11-01T12:00:00.000Z',
      acao: 'dof_conferida',
      frase: 'Conferiu a DOF N° 12P/2026',
      entidade: 'documento',
      entidadeId: null,
      usuarioId: randomUUID(),
      usuarioNome: 'Operador fictício',
      usuarioMatricula: 'OP-1',
      alvo: { tipo: 'documento', rotulo: 'DOF N° 12P/2026' },
    };
    expect(contratos.paginaAuditoriaSchema.safeParse({ itens: [item], proximoCursor: null }).success).toBe(true);
    expect(
      contratos.paginaAuditoriaSchema.safeParse({
        itens: [{ ...item, alvo: null, usuarioId: null, usuarioNome: null, usuarioMatricula: null }],
        proximoCursor: '14',
      }).success,
    ).toBe(true);
    for (const invalido of [
      { ...item, detalhes: {} },
      { ...item, ip: '127.0.0.1' },
      { ...item, alvo: { tipo: 'segredo', rotulo: null } },
      { ...item, frase: undefined },
    ]) {
      expect(contratos.paginaAuditoriaSchema.safeParse({ itens: [invalido], proximoCursor: null }).success).toBe(false);
    }
  });

  it('o mapa código → frase cobre os códigos atuais e usa a reserva para código novo', () => {
    expect(Object.keys(contratos.FRASES_AUDITORIA).length).toBeGreaterThanOrEqual(100);
    expect(contratos.fraseAuditoria('dof_conferida', 'DOF N° 12P/2026')).toBe('Conferiu a DOF N° 12P/2026');
    expect(contratos.fraseAuditoria('dof_conferida', null)).toBe('Conferiu a DOF');
    expect(contratos.fraseAuditoria('login', null)).toBe('Entrou no sistema');
    expect(contratos.fraseAuditoria('codigo_inventado', null)).toBe('Ação registrada (codigo_inventado)');
    for (const [codigo, frase] of Object.entries(contratos.FRASES_AUDITORIA)) {
      expect(codigo, codigo).toMatch(/^[a-z]+(?:_[a-z]+)*$/);
      expect(contratos.fraseAuditoria(codigo, null), codigo).not.toMatch(/[{}|]/);
      expect(frase.length, codigo).toBeGreaterThan(3);
    }
  });
});
