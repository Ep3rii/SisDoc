import { describe, expect, it } from 'vitest';
import { ACOES, perfilPermiteAcao, type Acao, type Papel } from '../apps/api/dist/seguranca/permissoes.js';

const papeis: Papel[] = ['analista', 'coordenador', 'admin'];
const esperado: Record<Acao, Papel[]> = {
  consultar_pessoa: ['analista', 'coordenador', 'admin'],
  calcular: ['analista', 'coordenador', 'admin'],
  consultar_documentos: ['analista', 'coordenador', 'admin'],
  administrar_documentos: ['admin'],
  criar_rascunho: ['analista', 'coordenador'],
  editar_rascunho: ['analista', 'coordenador', 'admin'],
  receber_encaminhamento: ['coordenador', 'admin'],
  conferir: ['analista', 'coordenador', 'admin'],
  emitir: ['coordenador', 'admin'],
  cancelar_rascunho: ['analista', 'coordenador', 'admin'],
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
  editar_servidor: ['admin'],
  consultar_situacao_sincronizacao: ['analista', 'coordenador', 'admin'],
};

describe('matriz de perfis', () => {
  it('cobre todas as ações sem conceder acesso funcional por hierarquia', () => {
    expect([...ACOES].sort()).toEqual(Object.keys(esperado).sort());
    for (const acao of ACOES) {
      for (const papel of papeis) {
        expect(perfilPermiteAcao(papel, acao), `${papel}/${acao}`).toBe(esperado[acao].includes(papel));
      }
    }
  });

});
