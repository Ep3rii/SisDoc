import { interpretarNumeroEmissao, type FiltrosConsultaAuditoria } from '@sisdoc/contratos';
import type { FiltrosAuditoria } from '../../aplicacao/rotas';
import { memoriaFiltros } from '../../aplicacao/sessao/memoria-filtros';
import { hojeEmSaoPaulo } from '../../compartilhado/datas-tabela';

export type Formulario = {
  de: string;
  ate: string;
  usuario: string;
  acao: string;
  documento: string;
  matricula: string;
};
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
export const LIMITE_DOCUMENTO =
  'O filtro por documento não acha eventos gravados sem servidor associado: pedidos de documento inexistente e ' +
  'emissões repetidas ou com chave já usada. Para esses, filtre por usuário e período.';

/** Data (aaaa-mm-dd) em São Paulo, `dias` antes do dia de `agora`. */
function diaSaoPaulo(dias: number, agora: Date): string {
  const hoje = hojeEmSaoPaulo(agora);
  const data = new Date(`${hoje}T12:00:00Z`);
  data.setUTCDate(data.getUTCDate() - dias);
  return data.toISOString().slice(0, 10);
}

/** Documento que vai ao endereço: UUID ou número com ano, na forma "N° 12P/2026". */
function documentoDoEndereco(texto: string): string | undefined {
  const valor = texto.trim();
  if (UUID.test(valor)) return valor.toLowerCase();
  const numero = interpretarNumeroEmissao(valor);
  return numero?.ano ? `N° ${numero.numero}${numero.somenteDof ? 'P' : ''}/${numero.ano}` : undefined;
}

/** O período padrão (últimos 7 dias) sai de um único instante `agora`, que o teste pode fixar. */
export function formularioInicial(filtros: FiltrosAuditoria, agora: Date = new Date()): Formulario {
  const memoria = memoriaFiltros.auditoria();
  return {
    de: filtros.de ?? diaSaoPaulo(6, agora),
    ate: filtros.ate ?? diaSaoPaulo(0, agora),
    acao: filtros.acao ?? '',
    documento: filtros.documento && documentoDoEndereco(filtros.documento) ? filtros.documento : '',
    usuario: memoria.usuario,
    matricula: memoria.matricula,
  };
}

/** Formulário de "Limpar": os últimos 7 dias e nenhum outro filtro. */
export function formularioVazio(agora: Date = new Date()): Formulario {
  return {
    de: diaSaoPaulo(6, agora),
    ate: diaSaoPaulo(0, agora),
    usuario: '',
    acao: '',
    documento: '',
    matricula: '',
  };
}

export function consultaDe(formulario: Formulario): FiltrosConsultaAuditoria {
  const documento = formulario.documento.trim();
  return {
    ...(formulario.de ? { de: formulario.de } : {}),
    ...(formulario.ate ? { ate: formulario.ate } : {}),
    ...(formulario.usuario.trim() ? { usuario: formulario.usuario.trim() } : {}),
    ...(formulario.acao ? { acao: formulario.acao } : {}),
    ...(documento ? { documento: documentoDoEndereco(documento) ?? documento } : {}),
    ...(formulario.matricula.trim() ? { matricula: formulario.matricula.trim() } : {}),
  };
}

/** Filtros que vão ao endereço: período, ação e documento (usuário e matrícula ficam só na memória). */
export function filtrosDoEndereco(formulario: Formulario): FiltrosAuditoria {
  const documento = documentoDoEndereco(formulario.documento);
  return {
    ...(formulario.de ? { de: formulario.de } : {}),
    ...(formulario.ate ? { ate: formulario.ate } : {}),
    ...(formulario.acao ? { acao: formulario.acao } : {}),
    ...(documento ? { documento } : {}),
  };
}

export function chaveFiltros(filtros: FiltrosAuditoria): string {
  return JSON.stringify([filtros.de, filtros.ate, filtros.acao, filtros.documento]);
}
