// Leitura de um item do pull: contexto compartilhado pelas linhas do item e operações básicas.
import { COLUNAS_CARGA, type OcorrenciaCarga, type TabelaCarga } from '@sisdoc/contratos';
import { validarRegistro, type PacoteInterno } from '../importacao/pacote';

export type Objeto = Record<string, unknown>;

export const MAXIMO_LINHAS_POR_ITEM = 5000;

export type ResultadoItem = {
  /** CPF da pessoa do item, quando válido; nunca exibido. */
  cpf: string | null;
  removido: boolean;
};

/** Estado da leitura de um item; `linhas` conta todas as linhas do item, em qualquer nível. */
export interface ContextoItem {
  readonly posicao: number;
  readonly prefixo: string;
  readonly limite: number;
  readonly pacote: PacoteInterno;
  readonly ocorrencias: OcorrenciaCarga[];
  linhas: number;
}

export function criarContextoItem(
  posicao: number,
  pacote: PacoteInterno,
  ocorrencias: OcorrenciaCarga[],
): ContextoItem {
  const prefixo = `Item ${posicao} do pull: `;
  // O motivo recebe o prefixo do item: a validação já o monta no espaço que sobra dos 500 caracteres.
  return { posicao, prefixo, limite: 500 - prefixo.length, pacote, ocorrencias, linhas: 0 };
}

export function ehObjeto(valor: unknown): valor is Objeto {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

export const objetos = (valor: unknown): Objeto[] => (Array.isArray(valor) ? valor.filter(ehObjeto) : []);

/** Preenche com `null` as colunas lógicas ausentes; chaves extras ficam para o schema estrito recusar. */
export function completar(tabela: TabelaCarga, objeto: Objeto): Objeto {
  const completo: Objeto = { ...objeto };
  for (const coluna of COLUNAS_CARGA[tabela]) if (!(coluna in completo)) completo[coluna] = null;
  return completo;
}

/** Junta as chaves herdadas do nível acima; recusa a linha se ela trouxer valor diferente. */
export function herdar(linha: Objeto, herdadas: Objeto): Objeto | string {
  for (const [chave, valor] of Object.entries(herdadas)) {
    if (chave in linha && linha[chave] !== valor) return `${chave} diferente do nível acima no item.`;
  }
  return { ...linha, ...herdadas };
}

export function registrar(contexto: ContextoItem, ocorrencia: OcorrenciaCarga): void {
  contexto.ocorrencias.push({ ...ocorrencia, motivo: `${contexto.prefixo}${ocorrencia.motivo}`.slice(0, 500) });
}

export function rejeitar(contexto: ContextoItem, tabela: TabelaCarga, motivo: string): ResultadoItem {
  registrar(contexto, { tabela, posicao: contexto.posicao, tipo: 'rejeitada', motivo });
  return { cpf: null, removido: false };
}

/** Valida e guarda uma linha do item; acima do máximo, avisa uma vez e ignora o restante. */
export function adicionarLinha(contexto: ContextoItem, tabela: TabelaCarga, bruto: unknown, herdadas: Objeto): void {
  contexto.linhas += 1;
  if (contexto.linhas > MAXIMO_LINHAS_POR_ITEM) {
    if (contexto.linhas === MAXIMO_LINHAS_POR_ITEM + 1)
      rejeitar(contexto, tabela, `mais de ${MAXIMO_LINHAS_POR_ITEM} linhas no mesmo item; o restante foi ignorado.`);
    return;
  }
  if (!ehObjeto(bruto)) {
    rejeitar(contexto, tabela, `linha de ${tabela} não é um objeto.`);
    return;
  }
  const linha = herdar(bruto, herdadas);
  if (typeof linha === 'string') {
    rejeitar(contexto, tabela, linha);
    return;
  }
  const resultado = validarRegistro(tabela, contexto.posicao, completar(tabela, linha), contexto.limite);
  if ('ocorrencia' in resultado) {
    registrar(contexto, resultado.ocorrencia);
    return;
  }
  (contexto.pacote[tabela] as unknown[]).push(resultado.registro);
}
