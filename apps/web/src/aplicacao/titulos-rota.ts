import type { AbaDocumentos } from '@sisdoc/contratos';
import type { Grupo, Rota } from './rotas';

/** Nome de cada aba das listas de documentos (título e trilha). */
export const NOMES_ABAS: Record<AbaDocumentos, string> = {
  rascunhos: 'Rascunhos',
  encaminhadas: 'Encaminhadas',
  devolvidas: 'Devolvidas',
  conferidas: 'Conferidas',
};

/** Nome do grupo no plural, como no menu, na trilha e no título das listas. */
export const nomeDoGrupo = (grupo: Grupo): string => (grupo === 'DOF' ? 'DOFs' : 'DTCs');

/** Nome da tela, sem dado pessoal (§1): o título da aba do navegador e o último nível da trilha. */
export function nomeDaTela(rota: Rota): string {
  switch (rota.tela) {
    case 'inicio':
      return 'Início';
    case 'servidores':
      return 'Resultados da busca';
    case 'servidor':
      return 'Ficha do servidor';
    case 'lista':
      return `${nomeDoGrupo(rota.grupo)} · ${NOMES_ABAS[rota.aba]}`;
    case 'nova':
      return `Nova ${rota.grupo}`;
    case 'documento':
      return `${rota.grupo} em rascunho`;
    case 'revisao':
      return `Revisão de ${rota.grupo}`;
    case 'lote':
      return 'Emissão em fila';
    case 'emitidos':
      return 'Documentos emitidos';
    case 'importar':
      return 'Importar planilhas';
    case 'importacoes':
      return 'Importações realizadas';
    case 'atualizacao':
      return 'Atualização automática';
    case 'usuarios':
      return 'Usuários';
    case 'auditoria':
      return 'Auditoria';
  }
}

export const tituloSisdoc = (tela: string): string => `${tela} · SisDoc`;

/** Título da aba do navegador, "{tela} · SisDoc", sem dado pessoal (§1). */
export function tituloRota(rota: Rota): string {
  return tituloSisdoc(nomeDaTela(rota));
}
