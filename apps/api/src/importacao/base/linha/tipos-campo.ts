// Colunas do preparo por planilha e conversão dos formatos canônicos do dicionário (spec 003, data-model.md,
// seção 5; contracts/pacote-zip.md, seção 2). As normalizações com aviso (G6, G8) entram na etapa (a), fatia 3.
import type { CampoPlanilha, PlanilhaBase } from '@sisdoc/contratos';

export type TipoSqlPreparo = 'bigint' | 'numeric' | 'date' | 'boolean' | 'text' | 'bytea';

/** Coluna tipada do preparo: o valor convertido, a cifra do valor ou o HMAC do CPF (R8). */
export type ColunaPreparo = {
  coluna: string;
  campo: CampoPlanilha;
  tipoSql: TipoSqlPreparo;
  origem: 'valor' | 'cifra' | 'hash';
};

const TIPO_SQL: Record<Exclude<CampoPlanilha['tipo'], 'texto_longo'>, TipoSqlPreparo> = {
  texto: 'text',
  inteiro: 'bigint',
  decimal: 'numeric',
  data: 'date',
  sim_nao: 'boolean',
};

function colunaCifrada(nome: string): string {
  return nome === 'observacao' || nome === 'descricao' ? `${nome}_cifrada` : `${nome}_cifrado`;
}

function colunasDoCampo(campo: CampoPlanilha): ColunaPreparo[] {
  if (campo.tipo === 'texto_longo') return [];
  if (campo.protecao !== 'cifrado')
    return [{ coluna: campo.nome, campo, tipoSql: TIPO_SQL[campo.tipo], origem: 'valor' }];
  const cifra: ColunaPreparo = { coluna: colunaCifrada(campo.nome), campo, tipoSql: 'bytea', origem: 'cifra' };
  return campo.nome === 'cpf' ? [cifra, { coluna: 'cpf_hash', campo, tipoSql: 'bytea', origem: 'hash' }] : [cifra];
}

const cache = new Map<string, readonly ColunaPreparo[]>();

/** Colunas tipadas da tabela `preparo.<planilha>`, na ordem do dicionário (texto longo não vai ao preparo). */
export function colunasPreparo(planilha: PlanilhaBase): readonly ColunaPreparo[] {
  let colunas = cache.get(planilha.nome);
  if (!colunas) {
    colunas = planilha.campos.flatMap(colunasDoCampo);
    cache.set(planilha.nome, colunas);
  }
  return colunas;
}

export type ValorConvertido = { valido: true; valor: string | boolean | null } | { valido: false };

const INTEIRO = /^-?[0-9]{1,18}$/;
const DECIMAL = /^-?[0-9]{1,15}(\.[0-9]{1,6})?$/;
const DATA = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

function dataValida(texto: string): boolean {
  const partes = DATA.exec(texto);
  if (!partes) return false;
  const [ano, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
}

/** Converte o texto lido no formato canônico; vazio é "sem informação" e fora do formato é inválido. */
export function converterCanonico(campo: CampoPlanilha, texto: string): ValorConvertido {
  if (texto === '') return { valido: true, valor: null };
  switch (campo.tipo) {
    case 'inteiro':
      return INTEIRO.test(texto) ? { valido: true, valor: texto } : { valido: false };
    case 'decimal':
      return DECIMAL.test(texto) ? { valido: true, valor: texto } : { valido: false };
    case 'data':
      return dataValida(texto) ? { valido: true, valor: texto } : { valido: false };
    case 'sim_nao':
      if (texto === 'SIM') return { valido: true, valor: true };
      return texto === 'NÃO' ? { valido: true, valor: false } : { valido: false };
    default:
      return { valido: true, valor: texto };
  }
}
