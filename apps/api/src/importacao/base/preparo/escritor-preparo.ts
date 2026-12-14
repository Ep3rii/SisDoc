// Escritor do preparo (spec 003, research.md R5, R6, R8): um INSERT por lote, com um vetor tipado por coluna
// em `unnest`. Os campos cifrados entram já cifrados (contexto da carga) e o CPF também em HMAC.
import { createHash } from 'node:crypto';
import type { PlanilhaBase } from '@sisdoc/contratos';
import type { ProtetorDados } from '../../../seguranca/protecao-dados';
import { valorDaColuna, type ValorSql } from '../linha/cifragem-linha';
import type { ValorCanonico } from '../linha/ocorrencia-linha';
import { colunasPreparo, converterCanonico } from '../linha/tipos-campo';

export const TAMANHO_LOTE_PREPARO = 5000;

/** Só o `query`: o escritor roda na conexão que o chamador escolher (pool ou cliente do processo filho). */
export type ClienteSql = { query: (texto: string, parametros?: unknown[]) => Promise<unknown> };

export type ContextoPreparo = { cliente: ClienteSql; protetor: ProtetorDados; cargaId: string };

/** Registro lido do CSV: linha física, texto bruto (para o resumo da G4) e valores pelo nome (nulo na G3). */
export type RegistroPreparo = {
  linha: number;
  bruto: string;
  valores: Readonly<Record<string, string>> | null;
};

/** Linha pronta para o preparo: o estado e os valores canônicos por campo (nulos quando a linha não tem valores). */
export type LinhaPreparo = {
  linha: number;
  bruto: string;
  estado: 'formato_ok' | 'rejeitada';
  valores: Readonly<Record<string, ValorCanonico>> | null;
};

const comandos = new Map<string, string>();

function comandoInsercao(planilha: PlanilhaBase): string {
  let comando = comandos.get(planilha.nome);
  if (!comando) {
    const colunas = colunasPreparo(planilha);
    const nomes = ['linha', 'arquivo', 'resumo_bruto', 'estado', ...colunas.map((coluna) => coluna.coluna)];
    const tipos = ['int', 'int', 'bytea', 'text', ...colunas.map((coluna) => coluna.tipoSql)];
    const vetores = tipos.map((tipo, indice) => `$${indice + 1}::${tipo}[]`).join(', ');
    comando = `INSERT INTO preparo.${planilha.nome} (${nomes.join(', ')}) SELECT * FROM unnest(${vetores})`;
    comandos.set(planilha.nome, comando);
  }
  return comando;
}

/** Converte no formato canônico (caminho da fatia 2, sem as regras da etapa a): fora do formato rejeita a linha. */
function linhaCanonica(planilha: PlanilhaBase, registro: RegistroPreparo): LinhaPreparo {
  if (registro.valores === null) return { ...registro, estado: 'rejeitada', valores: null };
  const valores: Record<string, ValorCanonico> = {};
  for (const coluna of colunasPreparo(planilha)) {
    const convertido = converterCanonico(coluna.campo, registro.valores[coluna.campo.nome] ?? '');
    if (!convertido.valido) return { ...registro, estado: 'rejeitada', valores: null };
    valores[coluna.campo.nome] = convertido.valor;
  }
  return { ...registro, estado: 'formato_ok', valores };
}

/** Grava as linhas já avaliadas com um único INSERT ... SELECT FROM unnest(...). */
export async function gravarLinhasPreparo(
  contexto: ContextoPreparo,
  planilha: PlanilhaBase,
  ano: number | null,
  linhas: readonly LinhaPreparo[],
): Promise<void> {
  if (linhas.length === 0) return;
  const colunas = colunasPreparo(planilha);
  const cifragem = { protetor: contexto.protetor, cargaId: contexto.cargaId, planilha };
  const vetores: ValorSql[][] = Array.from({ length: 4 + colunas.length }, () => []);
  for (const item of linhas) {
    const valores = colunas.map((coluna) => valorDaColuna(cifragem, coluna, item.valores?.[coluna.campo.nome] ?? null));
    const invalida = valores.includes(undefined);
    const fixos = [
      String(item.linha),
      ano === null ? null : String(ano),
      createHash('sha256').update(item.bruto, 'utf8').digest(),
      invalida ? 'rejeitada' : item.estado,
    ];
    fixos.forEach((valor, indice) => vetores[indice].push(valor));
    valores.forEach((valor, indice) => vetores[4 + indice].push(valor ?? null));
  }
  await contexto.cliente.query(comandoInsercao(planilha), vetores);
}

/** Grava um lote só com a conversão dos formatos canônicos (sem as regras da etapa a). */
export async function gravarLotePreparo(
  contexto: ContextoPreparo,
  planilha: PlanilhaBase,
  ano: number | null,
  registros: readonly RegistroPreparo[],
): Promise<void> {
  const linhas = registros.map((registro) => linhaCanonica(planilha, registro));
  await gravarLinhasPreparo(contexto, planilha, ano, linhas);
}
