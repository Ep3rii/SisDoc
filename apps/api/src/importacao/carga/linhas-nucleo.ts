// Conversão entre o registro lógico do pacote e as colunas físicas do núcleo (cifra e HMAC).
import type { TabelaCarga } from '@sisdoc/contratos';
import type { ContextoCifra, ProtetorDados } from '../../seguranca/protecao-dados';
import { COLUNAS_NUCLEO } from '../tabelas-nucleo';

export type Linha = Record<string, unknown>;

/** Valor para json_populate_recordset: bytea vira literal hexadecimal. */
export function paraJson(linha: Linha): Linha {
  return Object.fromEntries(
    Object.entries(linha).map(([chave, valor]) => [
      chave,
      Buffer.isBuffer(valor) ? `\\x${valor.toString('hex')}` : valor,
    ]),
  );
}

export function contextoCifra(tabela: TabelaCarga, registroId: string, campo: string): ContextoCifra {
  return { schema: 'nucleo' as const, tabela, registroId, campo };
}

/** Valores lógicos de uma linha do banco (decifrando o que for cifrado). */
function logicoDe(protetor: ProtetorDados, tabela: TabelaCarga, linha: Linha, registroId: string): Linha {
  const logico: Linha = {};
  for (const coluna of COLUNAS_NUCLEO[tabela]) {
    const valor = linha[coluna.fisica];
    if (valor === null || valor === undefined) logico[coluna.logica] = null;
    else if (coluna.cifrada)
      logico[coluna.logica] = protetor
        .decifrar(valor as Buffer, contextoCifra(tabela, registroId, coluna.fisica))
        .toString('utf8');
    else if (coluna.tipo === 'inteiro') logico[coluna.logica] = Number(valor);
    else logico[coluna.logica] = valor;
  }
  return logico;
}

/** Colunas físicas a partir do registro lógico (cifrando e calculando HMAC quando preciso). */
export function fisicoDe(protetor: ProtetorDados, tabela: TabelaCarga, dado: Linha, registroId: string): Linha {
  const fisico: Linha = {};
  for (const coluna of COLUNAS_NUCLEO[tabela]) {
    const valor = dado[coluna.logica] ?? null;
    if (!coluna.cifrada) {
      fisico[coluna.fisica] = valor;
      continue;
    }
    fisico[coluna.fisica] =
      valor === null
        ? null
        : protetor.cifrar(Buffer.from(String(valor), 'utf8'), contextoCifra(tabela, registroId, coluna.fisica));
    if (coluna.hash) fisico[coluna.hash] = valor === null ? null : protetor.hashCpf(String(valor));
  }
  return fisico;
}

export function iguais(
  protetor: ProtetorDados,
  tabela: TabelaCarga,
  existente: Linha,
  dado: Linha,
  registroId: string,
): boolean {
  const atual = logicoDe(protetor, tabela, existente, registroId);
  return COLUNAS_NUCLEO[tabela].every((coluna) => (atual[coluna.logica] ?? null) === (dado[coluna.logica] ?? null));
}
