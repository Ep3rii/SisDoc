import { perfilPermiteAcao, type Acao, type Papel } from '@sisdoc/contratos';
import type { Rota, Tela } from './rotas';

/** Ação da matriz que cada rota restrita exige (FR-035); as demais rotas são de todos os perfis. */
const ACAO_DA_ROTA: Partial<Record<Tela, Acao>> = {
  importar: 'administrar_importacao',
  importacoes: 'administrar_importacao',
  atualizacao: 'administrar_sincronizacao',
  usuarios: 'gerenciar_usuarios',
  auditoria: 'consultar_auditoria',
  lote: 'emitir',
};
/**
 * A rota pode ser aberta pelo perfil. A nova DTC exige criar rascunho; a nova DOF fica aberta a todos porque o
 * cálculo sem gravação continua disponível ao admin (só leitura), como antes da fatia 6; gravar segue a matriz.
 */
export function podeAbrirRota(papel: Papel, rota: Rota): boolean {
  if (rota.tela === 'nova' && rota.grupo === 'DTC') return perfilPermiteAcao(papel, 'criar_rascunho');
  const acao = ACAO_DA_ROTA[rota.tela];
  return !acao || perfilPermiteAcao(papel, acao);
}

/** Áreas do administrador, cada uma com as seções e a ação da matriz que cada seção exige (FR-003, FR-035). */
export const SECOES_DADOS = [
  ['importar', 'Importar planilhas', 'administrar_importacao'],
  ['atualizacao', 'Atualização automática', 'administrar_sincronizacao'],
] as const satisfies ReadonlyArray<readonly [Tela, string, Acao]>;
export const SECOES_ADMINISTRACAO = [
  ['usuarios', 'Usuários', 'gerenciar_usuarios'],
  ['auditoria', 'Auditoria', 'consultar_auditoria'],
] as const satisfies ReadonlyArray<readonly [Tela, string, Acao]>;
/** Uma seção de área: a tela, o nome no botão e a ação da matriz. */
export type SecaoArea = (typeof SECOES_DADOS)[number] | (typeof SECOES_ADMINISTRACAO)[number];
export const telaDeDados = (tela: Tela): boolean =>
  tela === 'importar' || tela === 'importacoes' || tela === 'atualizacao';
export const telaDeAdministracao = (tela: Tela): boolean => tela === 'usuarios' || tela === 'auditoria';
/** Seções de uma área que a matriz autoriza ao perfil; vazio esconde a área do menu. */
export function secoesPermitidas<T extends readonly (readonly [Tela, string, Acao])[]>(
  secoes: T,
  papel: Papel,
): T[number][] {
  return secoes.filter(([, , acao]) => perfilPermiteAcao(papel, acao));
}
/** Rota de uma seção sem parâmetros. */
export function rotaDaSecao(tela: SecaoArea[0]): Rota {
  return tela === 'auditoria' ? { tela, filtros: {} } : { tela };
}

/** O perfil tem filas de documento (prepara, recebe encaminhamentos ou emite); o admin não tem. */
export function temFilasDeDocumento(papel: Papel): boolean {
  return (['criar_rascunho', 'receber_encaminhamento', 'emitir'] as const).some((acao) =>
    perfilPermiteAcao(papel, acao),
  );
}
