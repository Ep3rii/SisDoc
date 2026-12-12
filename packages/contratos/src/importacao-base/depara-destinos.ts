// Destinos possíveis de um campo da base no núcleo (spec 003, FR-008, FR-009; contracts/depara-e-catalogo.md).
// Colunas pelo nome lógico do dicionário contratual (specs/000-baseline/data-model.md), sem o esquema `nucleo`
// e sem o sufixo `_cifrado` das colunas cifradas.

/** Tabelas de correspondência aprovadas pela área (FR-014; X3 a X6). */
export type TipoCorrespondencia = 'afastamento' | 'ferias_status' | 'cod_vinculo' | 'tipo_mudanca';

/**
 * Como a linha chega à coluna quando o valor não é gravado como veio: `vinculo` = matrícula do SIARH resolvida
 * para o vínculo (matrícula e número); `pessoa` = CPF resolvido para a pessoa.
 */
export type Resolucao = 'vinculo' | 'pessoa';

export interface DestinoColuna {
  tipo: 'coluna';
  /** `atual`: coluna que já existia no núcleo; `ampliado`: coluna ou tabela nova da fatia 1. */
  nucleo: 'atual' | 'ampliado';
  coluna: string;
  resolucao?: Resolucao;
  /** Outras colunas alimentadas pelo mesmo campo (por exemplo, a classe do período aberto no vínculo). */
  tambem?: readonly string[];
}

export interface DestinoCorrespondencia {
  tipo: 'por_correspondencia';
  correspondencia: TipoCorrespondencia;
  /** Coluna que guarda o valor como veio. */
  coluna: string;
  /** Colunas preenchidas pela correspondência aprovada. */
  derivadas: readonly string[];
}

export interface DestinoSoCruzamento {
  tipo: 'so_cruzamento';
  /** Por que o campo é só lido e conferido, e com que regra. */
  motivo: string;
}

export type DestinoCampo = DestinoColuna | DestinoCorrespondencia | DestinoSoCruzamento;

export interface MapeamentoCampo {
  campo: string;
  destino: DestinoCampo;
}

export interface DeparaPlanilha {
  planilha: string;
  campos: readonly MapeamentoCampo[];
}

type OpcoesColuna = { resolucao?: Resolucao; tambem?: readonly string[] };

/** Campo `matricula` (do SIARH) das planilhas filhas: resolvido para o vínculo, não gravado como texto. */
export const PELO_VINCULO: OpcoesColuna = { resolucao: 'vinculo' };

export function atual(coluna: string, opcoes: OpcoesColuna = {}): DestinoColuna {
  return { tipo: 'coluna', nucleo: 'atual', coluna, ...opcoes };
}

export function ampliado(coluna: string, opcoes: OpcoesColuna = {}): DestinoColuna {
  return { tipo: 'coluna', nucleo: 'ampliado', coluna, ...opcoes };
}

export function porCorrespondencia(
  correspondencia: TipoCorrespondencia,
  coluna: string,
  derivadas: readonly string[],
): DestinoCorrespondencia {
  return { tipo: 'por_correspondencia', correspondencia, coluna, derivadas };
}

export function soCruzamento(motivo: string): DestinoSoCruzamento {
  return { tipo: 'so_cruzamento', motivo };
}

export function mapear(campo: string, destino: DestinoCampo): MapeamentoCampo {
  return { campo, destino };
}
