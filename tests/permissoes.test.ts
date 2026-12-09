import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import * as contratos from '../packages/contratos/dist/index.js';
import * as api from '../apps/api/dist/seguranca/permissoes.js';

// O @sisdoc/contratos resolvido a partir da API compilada: o mesmo módulo que ela carrega em execução.
const contratosDaApi = createRequire(new URL('../apps/api/dist/seguranca/permissoes.js', import.meta.url))(
  '@sisdoc/contratos',
) as unknown;

type Papel = 'analista' | 'coordenador' | 'admin';
type MatrizContratos = {
  ACOES: readonly string[];
  matrizPermissoes: Record<string, readonly Papel[]>;
  papeisPermitidos: (acao: string) => readonly Papel[];
  perfilPermiteAcao: (papel: Papel, acao: string) => boolean;
};
// Leitura dinâmica: antes da fatia 2 a matriz não existe em @sisdoc/contratos e o teste falha pela ausência.
const matriz = contratos as unknown as Partial<MatrizContratos>;
const reexportado = api as unknown as Partial<MatrizContratos>;
const papeis: Papel[] = ['analista', 'coordenador', 'admin'];

/**
 * Coluna "depois" de specs/002-telas-operador/data-model.md §3, com os valores da fatia 3
 * (contracts/permissoes-e-emissao.md §1): o admin só consulta documentos; o analista confere
 * e emite o próprio documento (regra de linha, no serviço; emissão pelo analista com B1).
 */
const esperado: Record<string, Papel[]> = {
  consultar_pessoa: ['analista', 'coordenador', 'admin'],
  calcular: ['analista', 'coordenador', 'admin'],
  consultar_documentos: ['analista', 'coordenador', 'admin'],
  administrar_documentos: ['admin'],
  criar_rascunho: ['analista', 'coordenador'],
  editar_rascunho: ['analista', 'coordenador'],
  receber_encaminhamento: ['coordenador'],
  conferir: ['analista', 'coordenador'],
  emitir: ['analista', 'coordenador'],
  cancelar_rascunho: ['analista', 'coordenador'],
  cancelar_emitido: ['admin'],
  consultar_emissoes: ['analista', 'coordenador', 'admin'],
  historico_terceiros: ['coordenador', 'admin'],
  pesquisa_avancada: ['coordenador', 'admin'],
  gerenciar_blocos: ['admin'],
  gerenciar_templates: ['admin'],
  gerenciar_usuarios: ['admin'],
  consultar_auditoria: ['admin'],
  administrar_importacao: ['admin'],
  administrar_sincronizacao: ['admin'],
  consultar_situacao_sincronizacao: ['analista', 'coordenador', 'admin'],
};

/** Ações que escrevem em documento: nenhuma pode ser do admin (FR-015a, D1). */
const escritaDocumento = [
  'criar_rascunho',
  'editar_rascunho',
  'receber_encaminhamento',
  'conferir',
  'emitir',
  'cancelar_rascunho',
];

function exigirMatriz(): MatrizContratos {
  const { ACOES, matrizPermissoes, papeisPermitidos, perfilPermiteAcao } = matriz;
  if (!ACOES || !matrizPermissoes || !papeisPermitidos || !perfilPermiteAcao) {
    throw new Error(
      'A matriz de permissões não está publicada em @sisdoc/contratos (packages/contratos/src/permissoes.ts).',
    );
  }
  return { ACOES, matrizPermissoes, papeisPermitidos, perfilPermiteAcao };
}

describe('matriz de perfis (fonte única em @sisdoc/contratos)', () => {
  it('é exatamente a coluna "depois" da fatia 3, sem acesso funcional por hierarquia', () => {
    const { ACOES, perfilPermiteAcao, papeisPermitidos, matrizPermissoes } = exigirMatriz();
    expect([...ACOES].sort()).toEqual(Object.keys(esperado).sort());
    expect(Object.keys(matrizPermissoes).sort()).toEqual(Object.keys(esperado).sort());
    for (const acao of ACOES) {
      expect([...papeisPermitidos(acao)].sort(), acao).toEqual([...esperado[acao]].sort());
      for (const papel of papeis) {
        expect(perfilPermiteAcao(papel, acao), `${papel}/${acao}`).toBe(esperado[acao].includes(papel));
      }
    }
  });

  it('não dá ao admin nenhuma escrita de documento e mantém cancelamento, exclusão e administração', () => {
    const { perfilPermiteAcao } = exigirMatriz();
    for (const acao of escritaDocumento) expect(perfilPermiteAcao('admin', acao), acao).toBe(false);
    for (const acao of [
      'cancelar_emitido',
      'administrar_documentos',
      'gerenciar_usuarios',
      'consultar_auditoria',
      'administrar_importacao',
      'administrar_sincronizacao',
      'consultar_documentos',
      'consultar_emissoes',
    ]) {
      expect(perfilPermiteAcao('admin', acao), acao).toBe(true);
    }
    expect(perfilPermiteAcao('analista', 'emitir')).toBe(true);
    expect(perfilPermiteAcao('analista', 'conferir')).toBe(true);
    expect(perfilPermiteAcao('coordenador', 'emitir')).toBe(true);
  });

  it('é imutável em tempo de execução, inclusive a lista de perfis de cada ação', () => {
    const { ACOES, matrizPermissoes, papeisPermitidos, perfilPermiteAcao } = exigirMatriz();
    expect(Object.isFrozen(matrizPermissoes)).toBe(true);
    for (const acao of ACOES) {
      expect(Object.isFrozen(matrizPermissoes[acao]), acao).toBe(true);
      expect(() => (papeisPermitidos(acao) as Papel[]).push('admin'), acao).toThrow(TypeError);
    }
    expect(perfilPermiteAcao('admin', 'emitir')).toBe(false);
  });

  it('a API reexporta o mesmo objeto e as mesmas funções da matriz de contratos', () => {
    exigirMatriz();
    const fonte = contratosDaApi as MatrizContratos;
    expect(fonte.matrizPermissoes).toEqual(exigirMatriz().matrizPermissoes);
    expect(reexportado.matrizPermissoes).toBe(fonte.matrizPermissoes);
    expect(reexportado.ACOES).toBe(fonte.ACOES);
    expect(reexportado.perfilPermiteAcao).toBe(fonte.perfilPermiteAcao);
    expect(reexportado.papeisPermitidos).toBe(fonte.papeisPermitidos);
  });
});
