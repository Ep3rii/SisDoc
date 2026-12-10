import type { AbaDocumentos, RespostaSessao, TipoDtc } from '@sisdoc/contratos';
import type { DicaDocumento } from '../documentos/lista-documentos';
import type { NovoRecente } from '../inicio/recentes';
import { podeAbrirRota } from './permissoes-rota';
import type { Rota } from './rotas';

export type GrupoDocumento = 'DOF' | 'DTC';
export type BaseLista = { aba: AbaDocumentos; tipo?: TipoDtc };
/** Aba e tipo da última lista de cada grupo: o documento aberto dela fica na mesma tela (Voltar não recarrega). */
export type UltimasListas = Record<GrupoDocumento, BaseLista | null>;

export function grupoDaRota(rota: Rota): GrupoDocumento | null {
  return rota.tela === 'lista' ||
    rota.tela === 'nova' ||
    rota.tela === 'documento' ||
    rota.tela === 'revisao' ||
    rota.tela === 'lote'
    ? rota.grupo
    : null;
}

export const grupoDoTipo = (tipo: 'DOF' | TipoDtc): GrupoDocumento => (tipo === 'DOF' ? 'DOF' : 'DTC');

/** Documento aberto pelo endereço próprio (fatia 6); os dois ramos só estreitam o tipo da rota. */
export function rotaDoDocumento(grupo: GrupoDocumento, id: string): Rota {
  return grupo === 'DOF' ? { tela: 'documento', grupo, id } : { tela: 'documento', grupo, id };
}

/** O conferido abre na revisão; os demais, no documento. */
export function rotaDoDocumentoNaAba(grupo: GrupoDocumento, id: string, aba: AbaDocumentos): Rota {
  return aba === 'conferidas' ? { tela: 'revisao', grupo, id } : rotaDoDocumento(grupo, id);
}

/** Chave da tela: a lista e o documento aberto dela compartilham a tela; as demais telas, por tela + entidade. */
export function chaveDaTela(destino: Rota, ultimaLista: UltimasListas): string {
  const grupo = grupoDaRota(destino);
  if (grupo) {
    if (destino.tela === 'lista') return `${grupo}|${destino.aba}|${destino.tipo ?? ''}`;
    if (destino.tela === 'lote') return `${grupo}|lote`;
    // A DOF e a DTC novas são telas próprias (fora da lista); continuam montadas quando o primeiro salvamento troca o
    // endereço (fatia 12 para a DTC).
    if (destino.tela === 'nova') return `${grupo}|nova`;
    // Sem lista anterior (F5, login, endereço colado): a mesma chave da lista a que o Voltar do documento leva
    // (Rascunhos, como `baseLista`), para o aviso de sucesso do Voltar não sumir com a tela remontada.
    const base = ultimaLista[grupo] ?? { aba: 'rascunhos' };
    return `${grupo}|${base.aba}|${base.tipo ?? ''}`;
  }
  if (destino.tela === 'inicio' || destino.tela === 'servidores' || destino.tela === 'servidor') return 'cadastro';
  if (destino.tela === 'importar' || destino.tela === 'importacoes') return 'importacao';
  return destino.tela;
}

/** Tela + entidade, sem sub-rota (etapa, aba da ficha, vínculo): a troca dela leva o foco ao título. */
export function entidadeDaTela(destino: Rota, ultimaLista: UltimasListas): string {
  switch (destino.tela) {
    case 'servidor':
      return `servidor|${destino.pessoaId}`;
    case 'documento':
    case 'revisao':
      return `${destino.tela}|${destino.grupo}|${destino.id}`;
    case 'nova':
      return `nova|${destino.grupo}`;
    case 'importar':
    case 'importacoes':
      return 'importacao';
    default: {
      const chave = chaveDaTela(destino, ultimaLista);
      return chave === destino.tela ? destino.tela : `${destino.tela}|${chave}`;
    }
  }
}

/** A DOF e a DTC novas continuam montadas depois do primeiro salvamento, quando o endereço vira o do documento. */
export function rotaExibida(rota: Rota, rotaMontada: Rota, chave: string, ultimaLista: UltimasListas): Rota {
  return rotaMontada.tela === 'nova' &&
    rota.tela === 'documento' &&
    rota.grupo === rotaMontada.grupo &&
    chave === chaveDaTela(rotaMontada, ultimaLista)
    ? rotaMontada
    : rota;
}

/** Aba (e tipo) da lista da tela exibida; o documento usa a lista de onde veio, a dica ou Rascunhos. */
export function baseListaExibida(
  exibida: Rota,
  ultimaLista: UltimasListas,
  dica: DicaDocumento | undefined,
): BaseLista {
  if (exibida.tela === 'lista') return { aba: exibida.aba, ...(exibida.tipo ? { tipo: exibida.tipo } : {}) };
  if (exibida.tela === 'lote') return { aba: 'conferidas' };
  const grupo = grupoDaRota(exibida);
  if (!grupo) return { aba: 'rascunhos' };
  return ultimaLista[grupo] ?? dica ?? { aba: 'rascunhos' };
}

/** "Continuar de onde parei" (fatia 8; FR-024): o servidor ou o documento aberto vai ao navegador só por identificadores. */
export function recenteDaRota(sessao: RespostaSessao | null, exibida: Rota): NovoRecente | null {
  if (!sessao || sessao.usuario.trocaSenhaObrigatoria || !podeAbrirRota(sessao.usuario.papel, exibida)) return null;
  if (exibida.tela === 'servidor')
    return { t: 'servidor', id: exibida.pessoaId, ...(exibida.vinculo ? { v: exibida.vinculo } : {}) };
  if (exibida.tela === 'documento' || exibida.tela === 'revisao')
    return { t: exibida.grupo === 'DOF' ? 'dof' : 'dtc', id: exibida.id };
  return null;
}

/** Identidade do recente: muda só quando o item aberto muda (não a cada render). */
export function chaveDoRecente(recente: NovoRecente | null): string {
  if (!recente) return '';
  return [recente.t, recente.id, recente.t === 'servidor' ? (recente.v ?? '') : ''].join('|');
}
