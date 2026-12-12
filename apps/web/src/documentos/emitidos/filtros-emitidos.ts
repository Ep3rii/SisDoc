import { interpretarNumeroEmissao, type TipoDtc } from '@sisdoc/contratos';
import type { FiltrosEmitidos } from '../../aplicacao/rotas';
import type { FiltrosBuscaEmissoes } from '../../infraestrutura/documentos.api';
import { memoriaFiltros, type MemoriaEmitidos } from '../../aplicacao/sessao/memoria-filtros';

export type TipoFiltro = '' | 'DOF' | 'DTC' | TipoDtc;
export type Formulario = {
  numero: string;
  q: string;
  tipoBusca: MemoriaEmitidos['tipoBusca'];
  tipo: TipoFiltro;
  situacao: '' | 'emitido' | 'cancelado';
  de: string;
  ate: string;
  escopo: 'proprio' | 'todos';
};

export const SEM_FILTRO_PROPRIAS = 'Sem número, nome, CPF, matrícula ou período, a lista mostra só as suas emissões.';
export const NUMERO_INVALIDO = 'Informe o número no formato N° 12P/2026, 12P/2026 ou 12.';

/** Número com ano na forma canônica do endereço ("N° 12P/2026"); sem ano, `null` (fica só na memória). */
export function numeroComAno(texto: string): string | null {
  const numero = interpretarNumeroEmissao(texto);
  return numero?.ano ? `N° ${numero.numero}${numero.somenteDof ? 'P' : ''}/${numero.ano}` : null;
}

export function formularioInicial(filtros: FiltrosEmitidos, podeTodos: boolean): Formulario {
  const memoria = memoriaFiltros.emitidos();
  return {
    numero:
      (filtros.numero && interpretarNumeroEmissao(filtros.numero) ? filtros.numero : null) ?? memoria.numeroSemAno,
    q: memoria.q,
    tipoBusca: memoria.tipoBusca,
    tipo: filtros.tipo ?? filtros.grupo ?? '',
    situacao: filtros.situacao ?? '',
    de: filtros.de ?? '',
    ate: filtros.ate ?? '',
    escopo: podeTodos ? (filtros.escopo ?? 'todos') : 'proprio',
  };
}

/** Formulário de "Limpar": tudo vazio, com o escopo padrão do perfil. */
export function formularioVazio(podeTodos: boolean): Formulario {
  return {
    numero: '',
    q: '',
    tipoBusca: '',
    tipo: '',
    situacao: '',
    de: '',
    ate: '',
    escopo: podeTodos ? 'todos' : 'proprio',
  };
}

/** O tipo escolhido vira grupo (DOF ou DTC) e, numa DTC específica, também o tipo. */
function grupoETipoDoFiltro(tipo: TipoFiltro): { grupo: 'DOF' | 'DTC' | undefined; tipo: TipoDtc | undefined } {
  return {
    grupo: tipo === 'DOF' ? 'DOF' : tipo ? 'DTC' : undefined,
    tipo: tipo && tipo !== 'DOF' && tipo !== 'DTC' ? tipo : undefined,
  };
}

/** Consulta da API a partir do formulário: o escopo geral só roda com número, termo ou período (R7; auditoria R7). */
export function consultaDe(formulario: Formulario, podeTodos: boolean): FiltrosBuscaEmissoes {
  const numero = formulario.numero.trim();
  const canonico = numero ? (numeroComAno(numero) ?? numero) : '';
  const q = formulario.q.trim();
  const temFiltro = Boolean(canonico || q || formulario.de || formulario.ate);
  const { grupo, tipo } = grupoETipoDoFiltro(formulario.tipo);
  return {
    escopo: podeTodos && formulario.escopo === 'todos' && temFiltro ? 'todos' : 'proprio',
    ...(grupo ? { grupo } : {}),
    ...(tipo ? { tipo } : {}),
    ...(formulario.situacao ? { situacao: formulario.situacao } : {}),
    ...(canonico ? { numero: canonico } : {}),
    ...(q ? { q } : {}),
    ...(q && formulario.tipoBusca ? { tipoBusca: formulario.tipoBusca } : {}),
    ...(formulario.de ? { de: formulario.de } : {}),
    ...(formulario.ate ? { ate: formulario.ate } : {}),
  };
}

/** Filtros que vão ao endereço: nunca o termo; o número só com ano; o escopo só quando difere do padrão. */
export function filtrosDoEndereco(formulario: Formulario, podeTodos: boolean): FiltrosEmitidos {
  const numero = numeroComAno(formulario.numero.trim());
  const { grupo, tipo } = grupoETipoDoFiltro(formulario.tipo);
  return {
    ...(podeTodos && formulario.escopo === 'proprio' ? { escopo: 'proprio' as const } : {}),
    ...(grupo ? { grupo } : {}),
    ...(tipo ? { tipo } : {}),
    ...(formulario.situacao ? { situacao: formulario.situacao } : {}),
    ...(numero ? { numero } : {}),
    ...(formulario.de ? { de: formulario.de } : {}),
    ...(formulario.ate ? { ate: formulario.ate } : {}),
  };
}

export const chaveFiltros = (filtros: FiltrosEmitidos): string =>
  JSON.stringify([
    filtros.escopo,
    filtros.grupo,
    filtros.tipo,
    filtros.situacao,
    filtros.numero,
    filtros.de,
    filtros.ate,
  ]);
