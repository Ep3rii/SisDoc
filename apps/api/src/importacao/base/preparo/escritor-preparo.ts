// Escritor do preparo (spec 003, research.md R5, R6, R8): um INSERT por lote, com um vetor tipado por coluna
// em `unnest`. Os campos cifrados entram já cifrados (contexto da carga) e o CPF também em HMAC.
import { createHash } from 'node:crypto';
import type { PlanilhaBase } from '@sisdoc/contratos';
import type { ContextoCifra, ProtetorDados } from '../../../seguranca/protecao-dados';
import { colunasPreparo, converterCanonico, type ColunaPreparo } from '../linha/tipos-campo';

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

type ValorSql = string | boolean | Buffer | null;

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

function contextoCifra(contexto: ContextoPreparo, planilha: PlanilhaBase, coluna: string): ContextoCifra {
  return { schema: 'importacao', tabela: `preparo_${planilha.nome}`, registroId: contexto.cargaId, campo: coluna };
}

/** Valor da coluna, ou `undefined` quando o texto não está no formato canônico (a linha é rejeitada). */
function valorDaColuna(
  contexto: ContextoPreparo,
  planilha: PlanilhaBase,
  coluna: ColunaPreparo,
  texto: string,
): ValorSql | undefined {
  const convertido = converterCanonico(coluna.campo, texto);
  if (!convertido.valido) return undefined;
  if (convertido.valor === null || coluna.origem === 'valor') return convertido.valor;
  const valor = String(convertido.valor);
  if (coluna.origem === 'cifra')
    return contexto.protetor.cifrar(Buffer.from(valor, 'utf8'), contextoCifra(contexto, planilha, coluna.coluna));
  try {
    return contexto.protetor.hashCpf(valor);
  } catch {
    return undefined;
  }
}

/** Valores tipados do registro; nulo quando a linha é rejeitada (G3 ou valor fora do formato canônico). */
function valoresDoRegistro(
  contexto: ContextoPreparo,
  planilha: PlanilhaBase,
  registro: RegistroPreparo,
): ValorSql[] | null {
  if (registro.valores === null) return null;
  const valores: ValorSql[] = [];
  for (const coluna of colunasPreparo(planilha)) {
    const valor = valorDaColuna(contexto, planilha, coluna, registro.valores[coluna.campo.nome] ?? '');
    if (valor === undefined) return null;
    valores.push(valor);
  }
  return valores;
}

/** Grava um lote no preparo com um único INSERT ... SELECT FROM unnest(...). */
export async function gravarLotePreparo(
  contexto: ContextoPreparo,
  planilha: PlanilhaBase,
  ano: number | null,
  registros: readonly RegistroPreparo[],
): Promise<void> {
  if (registros.length === 0) return;
  const colunas = colunasPreparo(planilha);
  const vetores: ValorSql[][] = Array.from({ length: 4 + colunas.length }, () => []);
  for (const registro of registros) {
    const valores = valoresDoRegistro(contexto, planilha, registro);
    const fixos = [
      String(registro.linha),
      ano === null ? null : String(ano),
      createHash('sha256').update(registro.bruto, 'utf8').digest(),
      valores ? 'formato_ok' : 'rejeitada',
    ];
    fixos.forEach((valor, indice) => vetores[indice].push(valor));
    colunas.forEach((_, indice) => vetores[4 + indice].push(valores ? valores[indice] : null));
  }
  await contexto.cliente.query(comandoInsercao(planilha), vetores);
}
