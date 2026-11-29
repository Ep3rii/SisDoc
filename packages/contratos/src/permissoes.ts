import { z } from 'zod';
import { papelSchema } from './dominio';

export type Papel = z.infer<typeof papelSchema>;

/**
 * Matriz única de perfis × ações (specs/002-telas-operador/data-model.md §3, valores da fatia 2;
 * contracts/permissoes-e-emissao.md §1). API, web e testes consomem este objeto; a regra de linha
 * (autor, destinatário, situação) fica no serviço e chega à web como flags por item.
 *
 * Fatia 2: o admin só consulta documentos (cancela e exclui emissões); o analista confere o próprio
 * documento e só emite a partir da fatia 3 (B1); o coordenador confere, devolve e emite.
 */
const base = {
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
} as const satisfies Record<string, readonly Papel[]>;

/** Congela o objeto e cada lista de perfis: o `as const` só vale na compilação, e o objeto é compartilhado
 * pela API, pela web e pelos testes. */
export const matrizPermissoes: typeof base = Object.freeze(
  Object.fromEntries(Object.entries(base).map(([acao, perfis]) => [acao, Object.freeze([...perfis])])) as typeof base,
);

export type Acao = keyof typeof matrizPermissoes;
export const ACOES: readonly Acao[] = Object.freeze(Object.keys(matrizPermissoes) as Acao[]);

export function papeisPermitidos(acao: Acao): readonly Papel[] {
  return matrizPermissoes[acao];
}

export function perfilPermiteAcao(papel: Papel, acao: Acao): boolean {
  return papeisPermitidos(acao).some((perfil) => perfil === papel);
}
