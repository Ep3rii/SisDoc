// Fatia 6 (T108; FR-001, FR-002; contracts/rotas-web.md §2–§3; research.md R11): rotas por hash com o hash como
// fonte da verdade. `lerRota(hashRota(r))` = `r` para toda rota válida; aliases antigos chegam ao destino; nenhum
// parâmetro aceita CPF, nome, matrícula de servidor ou termo livre. Só identificadores fictícios.
import { describe, expect, it } from 'vitest';
import { podeAbrirRota } from '../apps/web/src/aplicacao/permissoes-rota.js';
import { hashRota, lerRota, type Rota } from '../apps/web/src/aplicacao/rotas.js';
import { tituloRota } from '../apps/web/src/aplicacao/titulos-rota.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';

const pessoa = '11111111-1111-4111-8111-111111111111';
const vinculo = '22222222-2222-4222-8222-222222222222';
const documento = '33333333-3333-4333-8333-333333333333';
const emissao = '44444444-4444-4444-8444-444444444444';
const cpf = cpfSintetico(920000011);
const cpfPontuado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;

/** Todas as rotas da tabela do contrato (§2), com e sem os parâmetros opcionais. */
const rotas: Rota[] = [
  { tela: 'inicio' },
  { tela: 'servidores' },
  { tela: 'servidor', pessoaId: pessoa },
  { tela: 'servidor', pessoaId: pessoa, vinculo },
  ...(['resumo', 'funcional', 'financeiro', 'dependentes', 'documentos'] as const).map((aba): Rota => ({
    tela: 'servidor',
    pessoaId: pessoa,
    vinculo,
    aba,
  })),
  ...(['rascunhos', 'encaminhadas', 'devolvidas', 'conferidas'] as const).flatMap((aba): Rota[] => [
    { tela: 'lista', grupo: 'DOF', aba },
    { tela: 'lista', grupo: 'DTC', aba },
    ...(['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const).map((tipo): Rota => ({
      tela: 'lista',
      grupo: 'DTC',
      aba,
      tipo,
    })),
  ]),
  { tela: 'nova', grupo: 'DOF' },
  { tela: 'nova', grupo: 'DOF', vinculo },
  { tela: 'nova', grupo: 'DOF', vinculo, copia: emissao },
  { tela: 'nova', grupo: 'DTC', tipo: 'DTC_INSS' },
  { tela: 'nova', grupo: 'DTC', vinculo, tipo: 'DTC_IPAM' },
  { tela: 'documento', grupo: 'DOF', id: documento },
  ...(['lancamentos', 'texto', 'concluir'] as const).map((etapa): Rota => ({
    tela: 'documento',
    grupo: 'DOF',
    id: documento,
    etapa,
  })),
  { tela: 'documento', grupo: 'DTC', id: documento },
  ...(['dados', 'periodos', 'cargos', 'documentacao', 'revisar'] as const).map((etapa): Rota => ({
    tela: 'documento',
    grupo: 'DTC',
    id: documento,
    etapa,
  })),
  { tela: 'revisao', grupo: 'DOF', id: documento },
  { tela: 'revisao', grupo: 'DTC', id: documento },
  { tela: 'lote', grupo: 'DOF' },
  { tela: 'lote', grupo: 'DTC' },
  { tela: 'emitidos', filtros: {} },
  {
    tela: 'emitidos',
    filtros: {
      escopo: 'todos',
      grupo: 'DTC',
      tipo: 'DTC_IPAM',
      situacao: 'cancelado',
      numero: 'N° 5P/2026',
      de: '2026-01-01',
      ate: '2026-12-31',
    },
  },
  { tela: 'importar' },
  { tela: 'importacoes' },
  { tela: 'atualizacao' },
  { tela: 'usuarios' },
  { tela: 'auditoria', filtros: {} },
  { tela: 'auditoria', filtros: { de: '2026-11-01', ate: '2026-11-30', acao: 'devolucao_dtc_consultada', documento } },
  { tela: 'auditoria', filtros: { documento: 'N° 12/2026' } },
  // Ações gravadas sem sublinhado (login, logout) também vão e voltam pelo endereço.
  { tela: 'auditoria', filtros: { acao: 'login' } },
  { tela: 'auditoria', filtros: { acao: 'logout' } },
];

describe('rotas da web (contracts/rotas-web.md)', () => {
  it('ida e volta: lerRota(hashRota(r)) = r para todas as rotas do contrato', () => {
    for (const rota of rotas) {
      const hash = hashRota(rota);
      expect(hash.startsWith('#/')).toBe(true);
      expect(lerRota(hash), hash).toEqual(rota);
      // O hash já é a forma canônica: ler e escrever de novo não muda nada.
      expect(hashRota(lerRota(hash))).toBe(hash);
    }
  });

  it('escreve os caminhos da tabela do contrato', () => {
    expect(hashRota({ tela: 'inicio' })).toBe('#/inicio');
    expect(hashRota({ tela: 'servidores' })).toBe('#/servidores');
    expect(hashRota({ tela: 'servidor', pessoaId: pessoa, vinculo, aba: 'funcional' })).toBe(
      `#/servidor/${pessoa}?vinculo=${vinculo}&aba=funcional`,
    );
    expect(hashRota({ tela: 'lista', grupo: 'DOF', aba: 'encaminhadas' })).toBe('#/dofs/encaminhadas');
    expect(hashRota({ tela: 'lista', grupo: 'DTC', aba: 'rascunhos', tipo: 'DTC_INSS' })).toBe(
      '#/dtcs/rascunhos?tipo=DTC_INSS',
    );
    expect(hashRota({ tela: 'nova', grupo: 'DOF', vinculo })).toBe(`#/dofs/nova?vinculo=${vinculo}`);
    expect(hashRota({ tela: 'nova', grupo: 'DTC', vinculo, tipo: 'DTC_IPAM' })).toBe(
      `#/dtcs/nova?vinculo=${vinculo}&tipo=DTC_IPAM`,
    );
    expect(hashRota({ tela: 'documento', grupo: 'DOF', id: documento, etapa: 'texto' })).toBe(
      `#/dofs/${documento}?etapa=texto`,
    );
    expect(hashRota({ tela: 'revisao', grupo: 'DTC', id: documento })).toBe(`#/dtcs/${documento}/revisao`);
    expect(hashRota({ tela: 'lote', grupo: 'DOF' })).toBe('#/dofs/lote');
    expect(hashRota({ tela: 'emitidos', filtros: {} })).toBe('#/emitidos');
    expect(hashRota({ tela: 'importar' })).toBe('#/dados/importar');
    expect(hashRota({ tela: 'importacoes' })).toBe('#/dados/importacoes');
    expect(hashRota({ tela: 'atualizacao' })).toBe('#/dados/atualizacao');
    expect(hashRota({ tela: 'usuarios' })).toBe('#/admin/usuarios');
    expect(hashRota({ tela: 'auditoria', filtros: {} })).toBe('#/admin/auditoria');
  });

  it('leva os aliases antigos (§3) ao destino', () => {
    const aliases: Array<[string, Rota]> = [
      ['#/rascunhos', { tela: 'lista', grupo: 'DOF', aba: 'rascunhos' }],
      ['#/dofs-conferidas', { tela: 'lista', grupo: 'DOF', aba: 'conferidas' }],
      ['#/conferidos', { tela: 'lista', grupo: 'DOF', aba: 'conferidas' }],
      ['#/encaminhados', { tela: 'lista', grupo: 'DOF', aba: 'encaminhadas' }],
      ['#/todos-os-encaminhados', { tela: 'lista', grupo: 'DOF', aba: 'encaminhadas' }],
      ['#/todos-encaminhados', { tela: 'lista', grupo: 'DOF', aba: 'encaminhadas' }],
      ['#/encaminhados-a-mim', { tela: 'lista', grupo: 'DOF', aba: 'encaminhadas' }],
      ['#/retornos', { tela: 'lista', grupo: 'DOF', aba: 'devolvidas' }],
      ['#/retornos-para-ajustes', { tela: 'lista', grupo: 'DOF', aba: 'devolvidas' }],
      ['#/dtc_ipam', { tela: 'lista', grupo: 'DTC', aba: 'rascunhos', tipo: 'DTC_IPAM' }],
      ['#/dtc_comissionado', { tela: 'lista', grupo: 'DTC', aba: 'rascunhos', tipo: 'DTC_COMISSIONADO' }],
      ['#/dtc_inss', { tela: 'lista', grupo: 'DTC', aba: 'rascunhos', tipo: 'DTC_INSS' }],
      ['#/historico', { tela: 'emitidos', filtros: {} }],
      ['#/administracao/usuarios', { tela: 'usuarios' }],
      ['#/administracao/auditoria', { tela: 'auditoria', filtros: {} }],
      ['#/administracao/importacao', { tela: 'importar' }],
      ['#/administracao/sincronizacao', { tela: 'atualizacao' }],
      ['#/busca', { tela: 'inicio' }],
      ['#/', { tela: 'inicio' }],
      ['', { tela: 'inicio' }],
      // Caminho antigo sem hash (a API redireciona; a web também entende).
      ['#/dofs', { tela: 'lista', grupo: 'DOF', aba: 'rascunhos' }],
      ['#/dtcs', { tela: 'lista', grupo: 'DTC', aba: 'rascunhos' }],
    ];
    for (const [entrada, destino] of aliases) expect(lerRota(entrada), entrada).toEqual(destino);
  });

  it('interpreta #/dofs/X e #/dtcs/X na ordem: UUID, /revisao, lote, nova, aba (inválida → rascunhos)', () => {
    for (const [prefixo, grupo] of [
      ['dofs', 'DOF'],
      ['dtcs', 'DTC'],
    ] as const) {
      expect(lerRota(`#/${prefixo}/${documento}`)).toEqual({ tela: 'documento', grupo, id: documento });
      expect(lerRota(`#/${prefixo}/${documento}/revisao`)).toEqual({ tela: 'revisao', grupo, id: documento });
      expect(lerRota(`#/${prefixo}/${documento}/outra`)).toEqual({ tela: 'documento', grupo, id: documento });
      expect(lerRota(`#/${prefixo}/lote`)).toEqual({ tela: 'lote', grupo });
      expect(lerRota(`#/${prefixo}/nova`)).toEqual({ tela: 'nova', grupo });
      expect(lerRota(`#/${prefixo}/devolvidas`)).toEqual({ tela: 'lista', grupo, aba: 'devolvidas' });
      expect(lerRota(`#/${prefixo}/inexistente`)).toEqual({ tela: 'lista', grupo, aba: 'rascunhos' });
    }
    // Etapa de outro grupo não vale: a DOF não tem "periodos" e a DTC não tem "texto".
    expect(lerRota(`#/dofs/${documento}?etapa=periodos`)).toEqual({ tela: 'documento', grupo: 'DOF', id: documento });
    expect(lerRota(`#/dtcs/${documento}?etapa=texto`)).toEqual({ tela: 'documento', grupo: 'DTC', id: documento });
    // A DOF não tem tipo; a DTC não tem cópia.
    expect(lerRota('#/dofs/rascunhos?tipo=DTC_IPAM')).toEqual({ tela: 'lista', grupo: 'DOF', aba: 'rascunhos' });
    expect(lerRota(`#/dtcs/nova?copia=${emissao}&tipo=DTC_IPAM`)).toEqual({
      tela: 'nova',
      grupo: 'DTC',
      tipo: 'DTC_IPAM',
    });
  });

  it('usa minúsculas só no caminho e preserva os parâmetros como vieram', () => {
    expect(lerRota(`#/DOFS/${documento.toUpperCase()}`)).toEqual({ tela: 'documento', grupo: 'DOF', id: documento });
    expect(lerRota('#/DTCs/Conferidas?tipo=DTC_INSS')).toEqual({
      tela: 'lista',
      grupo: 'DTC',
      aba: 'conferidas',
      tipo: 'DTC_INSS',
    });
    // O parâmetro não é convertido: "dtc_inss" não é um tipo válido.
    expect(lerRota('#/dtcs/conferidas?tipo=dtc_inss')).toEqual({ tela: 'lista', grupo: 'DTC', aba: 'conferidas' });
  });

  it('manda a rota desconhecida para #/inicio', () => {
    for (const hash of [
      '#/inexistente',
      '#/servidor',
      '#/servidor/nao-e-uuid',
      '#/dados',
      '#/dados/outra',
      '#/admin',
      '#/admin/outra',
      '#/x/y/z',
      '#/inicio/x',
    ])
      expect(lerRota(hash), hash).toEqual({ tela: 'inicio' });
    // O alias antigo da Administração sem seção conhecida continua levando a Usuários, como antes.
    expect(lerRota('#/administracao')).toEqual({ tela: 'usuarios' });
  });

  it('não aceita CPF, nome, matrícula nem termo livre em nenhum parâmetro (FR-002)', () => {
    const tentativas = [
      `#/servidor/${cpf}`,
      `#/servidor/${cpfPontuado}`,
      `#/servidores?q=${cpf}`,
      '#/servidores?q=Maria%20da%20Silva',
      '#/servidores?termo=Maria',
      `#/servidor/${pessoa}?vinculo=${cpf}&aba=Maria`,
      `#/servidor/${pessoa}?cpf=${cpfPontuado}&nome=Maria`,
      `#/dofs/nova?vinculo=${cpfPontuado}&copia=Maria`,
      `#/dtcs/nova?vinculo=15-1&tipo=Maria`,
      `#/dofs/${documento}?etapa=${cpf}`,
      '#/dtcs/rascunhos?tipo=Maria&q=Maria',
      `#/emitidos?numero=${cpf}&q=Maria&usuario=Maria&matricula=15-1&escopo=Maria&grupo=x&tipo=y&situacao=z&de=ontem&ate=${cpf}`,
      `#/admin/auditoria?documento=${cpf}&acao=Maria%20da%20Silva&usuario=Maria&matricula=15-1&de=1/1/2026`,
      `#/admin/auditoria?documento=Maria`,
    ];
    for (const entrada of tentativas) {
      const hash = hashRota(lerRota(entrada));
      expect(hash, entrada).not.toContain(cpf);
      expect(hash, entrada).not.toContain(cpf.slice(0, 9));
      expect(decodeURIComponent(hash), entrada).not.toMatch(/Maria|15-1|cpf|nome|termo|usuario|matricula|[?&]q=/i);
    }
  });

  it('dá a cada tela um título "{tela} · SisDoc" sem dado pessoal', () => {
    const titulos = new Map<string, string>([
      ['#/inicio', 'Início · SisDoc'],
      ['#/servidores', 'Resultados da busca · SisDoc'],
      [`#/servidor/${pessoa}?vinculo=${vinculo}`, 'Ficha do servidor · SisDoc'],
      ['#/dofs/encaminhadas', 'DOFs · Encaminhadas · SisDoc'],
      ['#/dtcs/conferidas?tipo=DTC_IPAM', 'DTCs · Conferidas · SisDoc'],
      ['#/dofs/nova', 'Nova DOF · SisDoc'],
      ['#/dtcs/nova?tipo=DTC_IPAM', 'Nova DTC · SisDoc'],
      [`#/dofs/${documento}`, 'DOF em rascunho · SisDoc'],
      [`#/dtcs/${documento}?etapa=periodos`, 'DTC em rascunho · SisDoc'],
      [`#/dofs/${documento}/revisao`, 'Revisão de DOF · SisDoc'],
      [`#/dtcs/${documento}/revisao`, 'Revisão de DTC · SisDoc'],
      ['#/dofs/lote', 'Emissão em fila · SisDoc'],
      ['#/emitidos', 'Documentos emitidos · SisDoc'],
      ['#/dados/importar', 'Importar planilhas · SisDoc'],
      ['#/dados/importacoes', 'Importações realizadas · SisDoc'],
      ['#/dados/atualizacao', 'Atualização automática · SisDoc'],
      ['#/admin/usuarios', 'Usuários · SisDoc'],
      ['#/admin/auditoria', 'Auditoria · SisDoc'],
    ]);
    for (const [hash, titulo] of titulos) expect(tituloRota(lerRota(hash)), hash).toBe(titulo);
    for (const rota of rotas) expect(tituloRota(rota)).toMatch(/^[^\d]+ · SisDoc$/);
  });

  it('restringe Dados, Administração, nova DTC e fila de emissão pela matriz de permissões', () => {
    const restritas: Rota[] = [
      { tela: 'importar' },
      { tela: 'importacoes' },
      { tela: 'atualizacao' },
      { tela: 'usuarios' },
      { tela: 'auditoria', filtros: {} },
    ];
    for (const rota of restritas) {
      expect(podeAbrirRota('admin', rota)).toBe(true);
      expect(podeAbrirRota('analista', rota)).toBe(false);
      expect(podeAbrirRota('coordenador', rota)).toBe(false);
    }
    expect(podeAbrirRota('analista', { tela: 'nova', grupo: 'DTC', tipo: 'DTC_IPAM' })).toBe(true);
    expect(podeAbrirRota('admin', { tela: 'nova', grupo: 'DTC', tipo: 'DTC_IPAM' })).toBe(false);
    expect(podeAbrirRota('admin', { tela: 'lote', grupo: 'DOF' })).toBe(false);
    expect(podeAbrirRota('coordenador', { tela: 'lote', grupo: 'DOF' })).toBe(true);
    // O admin consulta (só leitura) fichas, listas e documentos.
    for (const rota of [
      { tela: 'servidor', pessoaId: pessoa },
      { tela: 'lista', grupo: 'DOF', aba: 'rascunhos' },
      { tela: 'documento', grupo: 'DTC', id: documento },
      { tela: 'revisao', grupo: 'DOF', id: documento },
      { tela: 'emitidos', filtros: {} },
    ] satisfies Rota[])
      expect(podeAbrirRota('admin', rota)).toBe(true);
  });
});
