// Apoio dos testes das regras da base de 18 tabelas (spec 003, fatia 3; T061 a T063): troca valores de linhas
// escolhidas de uma planilha sintética, acha a linha física delas (cabeçalho = 1) e lê do banco descartável as
// ocorrências, as contagens, a cascata, as pendências por código e o estado do preparo de uma carga. Dados
// fictícios; nada toca a Produção.
import { NOMES_PLANILHAS, type NomePlanilha } from '@sisdoc/contratos';
import type { prepararAmbienteImportacaoBase } from './ambiente-importacao-base';
import { arquivoDaPlanilha, escreverZipSintetico, type PlanilhaSintetica } from './base18-sintetica';
import type { ServicoDescartavel } from './servico-descartavel';

export type AmbienteBase = ReturnType<typeof prepararAmbienteImportacaoBase>;
type Banco = ServicoDescartavel['banco'];
export type ValoresLinha = Readonly<Record<string, string>>;
/** Escolhe linhas de dados pelo valor dos campos e pela ordem (1 = primeira linha depois do cabeçalho). */
export type Seletor = (valores: ValoresLinha, ordem: number) => boolean;

export type OcorrenciaGravada = {
  id: string;
  tabela: string;
  posicao: number | null;
  tipo: string;
  arquivo: string | null;
  regra: string | null;
  campo: string | null;
  causa_ocorrencia_id: string | null;
  valor_original: string | null;
  valor_novo: string | null;
  original_cifrado: boolean;
  novo_cifrado: boolean;
};

export type ContagemPlanilha = {
  planilha: string;
  lidas: number;
  normalizadas: number;
  rejeitadas_diretas: number;
  rejeitadas_cascata: number;
  com_aviso: number;
};

export type CascataGravada = {
  causa_ocorrencia_id: string;
  planilha: string;
  arquivo: string;
  total: number;
  linhas: number[];
};

export type PendenciaCodigo = { regra: string; valor_original: string | null; total: number };
export type EstadoPreparo = { linha: number; estado: string; causa: string | null };

function valoresDaLinha(colunas: readonly string[], linha: readonly string[]): ValoresLinha {
  return Object.fromEntries(colunas.map((coluna, posicao) => [coluna, linha[posicao] ?? '']));
}

/** Cópia da planilha com os `novos` valores nas linhas escolhidas; as demais saem iguais. */
export function comValores(planilha: PlanilhaSintetica, seletor: Seletor, novos: ValoresLinha): PlanilhaSintetica {
  const ausentes = Object.keys(novos).filter((coluna) => !planilha.colunas.includes(coluna));
  if (ausentes.length > 0) throw new Error(`Colunas ${ausentes.join(', ')} ausentes de ${planilha.arquivo}.`);
  const trocar = (linha: readonly string[]): string[] =>
    planilha.colunas.map((coluna, posicao) => novos[coluna] ?? linha[posicao]);
  return {
    ...planilha,
    linhas: function* () {
      let ordem = 0;
      for (const linha of planilha.linhas()) {
        ordem += 1;
        yield seletor(valoresDaLinha(planilha.colunas, linha), ordem) ? trocar(linha) : linha;
      }
    },
  };
}

/** Linhas físicas (cabeçalho = 1, primeira linha de dados = 2) das linhas escolhidas. */
export function linhasFisicas(planilha: PlanilhaSintetica, seletor: Seletor): number[] {
  const encontradas: number[] = [];
  let ordem = 0;
  for (const linha of planilha.linhas()) {
    ordem += 1;
    if (seletor(valoresDaLinha(planilha.colunas, linha), ordem)) encontradas.push(ordem + 1);
  }
  return encontradas;
}

/** Linhas de dados do arquivo (sem o cabeçalho). */
export function totalDeLinhas(planilha: PlanilhaSintetica): number {
  return linhasFisicas(planilha, () => true).length;
}

export function planilhaDe(planilhas: readonly PlanilhaSintetica[], arquivo: string): PlanilhaSintetica {
  const encontrada = planilhas.find((planilha) => planilha.arquivo === arquivo);
  if (!encontrada) throw new Error(`Arquivo ${arquivo} ausente da base sintética.`);
  return encontrada;
}

/** Troca, na lista, a planilha do arquivo informado pela versão alterada. */
export function trocarPlanilha(
  planilhas: readonly PlanilhaSintetica[],
  arquivo: string,
  alterar: (planilha: PlanilhaSintetica) => PlanilhaSintetica,
): PlanilhaSintetica[] {
  const original = planilhaDe(planilhas, arquivo);
  return planilhas.map((planilha) => (planilha === original ? alterar(planilha) : planilha));
}

/** Grava o ZIP das planilhas (deflate) em `destino` e devolve o caminho. */
export function zipDasPlanilhas(destino: string, planilhas: readonly PlanilhaSintetica[]): Promise<string> {
  const arquivos = planilhas.map((planilha) => arquivoDaPlanilha(planilha));
  return escreverZipSintetico(destino, arquivos, { metodo: 8 });
}

/** Envia o pacote pela API e espera a conferência; falha se a carga não terminar conferida. */
export async function conferirPelaApi(amb: AmbienteBase, caminho: string, dataCorte = '2025-12-31'): Promise<string> {
  const resposta = await amb.enviarPacote(caminho, { dataCorte });
  if (resposta.status !== 202) throw new Error(`Envio do pacote: ${resposta.status} ${resposta.corpo}`);
  const id = String(resposta.json?.id);
  const final = await amb.esperarSituacao(id, ['conferida', 'recusada', 'descartada'], 300_000);
  if (final.situacao !== 'conferida')
    throw new Error(`A carga ficou ${final.situacao}: ${final.motivoRecusa ?? final.motivoDescarte ?? ''}`);
  return id;
}

export async function ocorrenciasDaCarga(banco: Banco, cargaId: string): Promise<OcorrenciaGravada[]> {
  const resultado = await banco.query<OcorrenciaGravada>(
    `SELECT id::text, tabela, posicao, tipo, arquivo, regra, campo, causa_ocorrencia_id::text,
            valor_original, valor_novo,
            valor_original_cifrado IS NOT NULL AS original_cifrado, valor_novo_cifrado IS NOT NULL AS novo_cifrado
       FROM importacao.carga_ocorrencia
      WHERE carga_id = $1
      ORDER BY id`,
    [cargaId],
  );
  return resultado.rows;
}

/** Ocorrências de uma linha física de um arquivo. */
export function ocorrenciasDaLinha(
  ocorrencias: readonly OcorrenciaGravada[],
  arquivo: string,
  posicao: number,
): OcorrenciaGravada[] {
  return ocorrencias.filter((ocorrencia) => ocorrencia.arquivo === arquivo && ocorrencia.posicao === posicao);
}

export async function contagensDaCarga(banco: Banco, cargaId: string): Promise<Map<string, ContagemPlanilha>> {
  const resultado = await banco.query<ContagemPlanilha>(
    `SELECT planilha, lidas::int, normalizadas::int, rejeitadas_diretas::int, rejeitadas_cascata::int,
            com_aviso::int
       FROM importacao.carga_contagem
      WHERE carga_id = $1`,
    [cargaId],
  );
  return new Map(resultado.rows.map((linha) => [linha.planilha, linha]));
}

export async function cascataDaCarga(banco: Banco, cargaId: string): Promise<CascataGravada[]> {
  const resultado = await banco.query<CascataGravada>(
    `SELECT causa_ocorrencia_id::text, planilha, arquivo, total, linhas
       FROM importacao.carga_cascata
      WHERE carga_id = $1
      ORDER BY id`,
    [cargaId],
  );
  return resultado.rows;
}

/** Pendências da área: as ocorrências X3 a X6 por código, com a contagem de linhas. */
export async function pendenciasPorCodigo(banco: Banco, cargaId: string): Promise<PendenciaCodigo[]> {
  const resultado = await banco.query<PendenciaCodigo>(
    `SELECT regra, valor_original, count(*)::int AS total
       FROM importacao.carga_ocorrencia
      WHERE carga_id = $1 AND regra IN ('X3', 'X4', 'X5', 'X6')
      GROUP BY regra, valor_original
      ORDER BY regra, valor_original`,
    [cargaId],
  );
  return resultado.rows;
}

/** `versoes_correspondencia` gravado na carga. */
export async function versoesDaCarga(banco: Banco, cargaId: string): Promise<Record<string, unknown> | null> {
  const resultado = await banco.query<{ versoes: Record<string, unknown> | null }>(
    'SELECT versoes_correspondencia AS versoes FROM importacao.carga WHERE id = $1',
    [cargaId],
  );
  return resultado.rows[0]?.versoes ?? null;
}

/** Número da versão vigente (a mais recente) de cada tipo de correspondência; o tipo sem versão fica null. */
export async function versoesVigentes(banco: Banco): Promise<Record<string, number | null>> {
  const resultado = await banco.query<{ tipo: string; id: number }>(
    `SELECT DISTINCT ON (tipo) tipo, versao AS id
       FROM importacao.correspondencia_versao
      ORDER BY tipo, versao DESC`,
  );
  const vigentes: Record<string, number | null> = {
    afastamento: null,
    ferias_status: null,
    cod_vinculo: null,
    tipo_mudanca: null,
  };
  for (const linha of resultado.rows) vigentes[linha.tipo] = linha.id;
  return vigentes;
}

/**
 * Estado das linhas físicas no preparo da última conferência; `ano` só no financeiro. Planilha do contrato e
 * números de linha vindos do próprio teste.
 */
export async function estadosNoPreparo(
  banco: Banco,
  planilha: NomePlanilha,
  linhas: readonly number[],
  ano: number | null = null,
): Promise<EstadoPreparo[]> {
  if (!NOMES_PLANILHAS.includes(planilha)) throw new Error(`Planilha ${planilha} fora do contrato.`);
  const resultado = await banco.query<EstadoPreparo>(
    `SELECT linha, estado, causa_ocorrencia_id::text AS causa
       FROM preparo.${planilha}
      WHERE linha = ANY($1::int[]) AND arquivo IS NOT DISTINCT FROM $2::int
      ORDER BY linha`,
    [linhas, ano],
  );
  return resultado.rows;
}
