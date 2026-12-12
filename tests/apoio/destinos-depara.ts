// Confere os destinos do de-para contra um banco criado pelo esquema consolidado: a coluna existe (pelo nome
// lógico do dicionário contratual, com o sufixo das cifradas) e cabe o tamanho do campo (regra G13).
import type { CampoPlanilha, DeparaPlanilha, DestinoCampo, PlanilhaBase } from '@sisdoc/contratos';
import type { Client } from 'pg';
import { colunasEsperadas, type ColunaEsperada } from './dicionario-dados';
import { colunasDaTabela, type ColunaReal } from './estrutura-nucleo-ampliado';

/** Coluna que recebe o valor da referência resolvida: a matrícula do SIARH ou o CPF. */
const REFERENCIA_RESOLVIDA = { vinculo: 'vinculo.matricula_siarh', pessoa: 'pessoa.cpf' } as const;

type Catalogo = { dicionario: ColunaEsperada[]; reais: Map<string, Map<string, ColunaReal>> };

function colunasDoDestino(destino: DestinoCampo): string[] {
  if (destino.tipo === 'so_cruzamento') return [];
  if (destino.tipo === 'por_correspondencia') return [destino.coluna, ...destino.derivadas];
  return [destino.coluna, ...(destino.tambem ?? [])];
}

/** Tamanho efetivo da coluna lógica, ou o problema encontrado (texto). */
async function tamanhoDaColuna(cliente: Client, catalogo: Catalogo, logica: string): Promise<number | null | string> {
  const [tabela, coluna] = logica.split('.');
  const linha = catalogo.dicionario.find((item) => item.tabela === `nucleo.${tabela}` && item.logica === coluna);
  if (!linha) return `${logica}: fora do dicionário contratual`;
  if (!catalogo.reais.has(linha.tabela)) catalogo.reais.set(linha.tabela, await colunasDaTabela(cliente, linha.tabela));
  const real = catalogo.reais.get(linha.tabela)?.get(linha.coluna);
  if (!real) return `${logica}: ${linha.coluna} não existe no banco`;
  return real.tipo === 'bytea' ? linha.tamanho : real.tamanho;
}

async function problemasDoCampo(
  cliente: Client,
  catalogo: Catalogo,
  campo: CampoPlanilha,
  destino: DestinoCampo,
): Promise<string[]> {
  const problemas: string[] = [];
  for (const logica of colunasDoDestino(destino)) {
    const tamanho = await tamanhoDaColuna(cliente, catalogo, logica);
    if (typeof tamanho === 'string') problemas.push(tamanho);
  }
  if (destino.tipo === 'so_cruzamento' || campo.tamanho === null) return problemas;
  const alvo =
    destino.tipo === 'coluna' && destino.resolucao ? REFERENCIA_RESOLVIDA[destino.resolucao] : destino.coluna;
  const tamanho = await tamanhoDaColuna(cliente, catalogo, alvo);
  if (typeof tamanho === 'number' && tamanho < campo.tamanho)
    problemas.push(`${campo.nome} → ${alvo}: ${tamanho} < ${campo.tamanho}`);
  return problemas;
}

/** Problemas de todos os destinos do de-para; lista vazia quando tudo confere. */
export async function problemasDosDestinos(
  cliente: Client,
  planilhas: readonly PlanilhaBase[],
  depara: readonly DeparaPlanilha[],
): Promise<string[]> {
  const catalogo: Catalogo = { dicionario: colunasEsperadas(), reais: new Map() };
  const pares = depara.flatMap((item) =>
    item.campos.map(({ campo, destino }) => ({
      planilha: item.planilha,
      definicao: planilhas.find((p) => p.nome === item.planilha)?.campos.find((c) => c.nome === campo),
      destino,
    })),
  );
  const problemas: string[] = [];
  for (const { planilha, definicao, destino } of pares) {
    if (!definicao) continue;
    const doCampo = await problemasDoCampo(cliente, catalogo, definicao, destino);
    problemas.push(...doCampo.map((problema) => `${planilha}.${problema}`));
  }
  return problemas;
}
