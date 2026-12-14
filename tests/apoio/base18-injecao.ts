// Casos injetados na base de 18 tabelas fictícia e leitura do resultado da conferência (spec 003, fatia 3,
// T058 a T060): troca campos de uma linha ou acrescenta uma cópia alterada logo depois dela, envia o pacote
// e consulta o preparo, as ocorrências e a cascata no banco descartável. Só dados fictícios.
import type { Client } from 'pg';
import type { prepararAmbienteImportacaoBase } from './ambiente-importacao-base';
import { arquivoDaPlanilha, escreverZipSintetico, type PlanilhaSintetica } from './base18-sintetica';
import { servidorSintetico } from './base18-valores';

export const DATA_CORTE_INJECAO = '2025-12-31';

type Valores = Readonly<Record<string, string>>;
type AmbienteBase = ReturnType<typeof prepararAmbienteImportacaoBase>;

/** Um caso: a 1ª linha do arquivo cujos campos batem com `onde` recebe `trocar`; `copia` acrescenta outra linha. */
export type Injecao = {
  arquivo: string;
  onde: Valores;
  trocar?: Valores;
  /** Cópia da linha original, com estes campos trocados ({} = cópia exata), logo depois dela. */
  copia?: Valores;
};

export const matriculaDe = (indice: number): string => servidorSintetico(indice).matricula;

function comCampos(colunas: readonly string[], linha: readonly string[], campos: Valores): string[] {
  const nova = [...linha];
  for (const [campo, valor] of Object.entries(campos)) {
    const posicao = colunas.indexOf(campo);
    if (posicao < 0) throw new Error(`Campo ${campo} fora das colunas da planilha.`);
    nova[posicao] = valor;
  }
  return nova;
}

function bate(colunas: readonly string[], linha: readonly string[], onde: Valores): boolean {
  return Object.entries(onde).every(([campo, valor]) => linha[colunas.indexOf(campo)] === valor);
}

function aplicar(colunas: readonly string[], linha: readonly string[], injecao: Injecao): (readonly string[])[] {
  const alterada = injecao.trocar ? comCampos(colunas, linha, injecao.trocar) : linha;
  return injecao.copia ? [alterada, comCampos(colunas, linha, injecao.copia)] : [alterada];
}

function* linhasInjetadas(planilha: PlanilhaSintetica, injecoes: readonly Injecao[]): Generator<readonly string[]> {
  const pendentes = new Set(injecoes);
  for (const linha of planilha.linhas()) {
    const injecao = [...pendentes].find((item) => bate(planilha.colunas, linha, item.onde));
    if (!injecao) {
      yield linha;
      continue;
    }
    pendentes.delete(injecao);
    yield* aplicar(planilha.colunas, linha, injecao);
  }
  if (pendentes.size > 0) throw new Error(`Caso injetado sem linha alvo em ${planilha.arquivo}.`);
}

/** Cópia das planilhas com os casos aplicados, ainda em fluxo. */
export function injetar(planilhas: readonly PlanilhaSintetica[], injecoes: readonly Injecao[]): PlanilhaSintetica[] {
  return planilhas.map((planilha) => {
    const doArquivo = injecoes.filter((injecao) => injecao.arquivo === planilha.arquivo);
    if (doArquivo.length === 0) return planilha;
    return { ...planilha, linhas: () => linhasInjetadas(planilha, doArquivo) };
  });
}

/** Grava o ZIP, envia com a data de corte fixa e espera a conferência; devolve o id da carga. */
export async function conferirPlanilhas(
  amb: AmbienteBase,
  destino: string,
  planilhas: readonly PlanilhaSintetica[],
): Promise<string> {
  const arquivos = planilhas.map((planilha) => arquivoDaPlanilha(planilha));
  const zip = await escreverZipSintetico(destino, arquivos, { metodo: 8 });
  const resposta = await amb.enviarPacote(zip, { dataCorte: DATA_CORTE_INJECAO });
  if (resposta.status !== 202) throw new Error(`Envio do pacote: ${resposta.status} ${resposta.corpo}`);
  const id = String(resposta.json?.id);
  const carga = await amb.esperarSituacao(id, ['conferida', 'recusada', 'descartada'], 300_000);
  if (carga.situacao !== 'conferida') throw new Error(`A carga ficou ${carga.situacao}: ${carga.motivoRecusa ?? ''}`);
  return id;
}

export type LinhaPreparo = {
  linha: number;
  arquivo: number | null;
  estado: string;
  causa: string | null;
  chave_bruta: string | null;
};

/** Linhas do preparo cujas colunas batem com `onde`, na ordem física. Nomes de coluna vêm do próprio teste. */
export async function linhasDoPreparo(
  banco: Client,
  planilha: string,
  onde: Readonly<Record<string, string | number>>,
): Promise<LinhaPreparo[]> {
  const campos = Object.keys(onde);
  const filtro = campos.map((campo, posicao) => `${campo} = $${posicao + 1}`).join(' AND ');
  const resultado = await banco.query<LinhaPreparo>(
    `SELECT linha, arquivo, estado, causa_ocorrencia_id::text AS causa, chave_bruta
       FROM preparo.${planilha} WHERE ${filtro} ORDER BY arquivo NULLS FIRST, linha`,
    campos.map((campo) => onde[campo]),
  );
  return resultado.rows;
}

/** A única linha do preparo que bate com `onde`. */
export async function linhaDoPreparo(
  banco: Client,
  planilha: string,
  onde: Readonly<Record<string, string | number>>,
): Promise<LinhaPreparo> {
  const linhas = await linhasDoPreparo(banco, planilha, onde);
  if (linhas.length !== 1) throw new Error(`Esperava 1 linha em preparo.${planilha}, vieram ${linhas.length}.`);
  return linhas[0];
}

export type OcorrenciaGravada = {
  id: string;
  tabela: string;
  posicao: number | null;
  tipo: string;
  arquivo: string | null;
  regra: string;
  campo: string | null;
  valor_original: string | null;
};

export async function ocorrenciasDaRegra(banco: Client, cargaId: string, regra: string): Promise<OcorrenciaGravada[]> {
  const resultado = await banco.query<OcorrenciaGravada>(
    `SELECT id::text, tabela, posicao, tipo, arquivo, regra, campo, valor_original
       FROM importacao.carga_ocorrencia WHERE carga_id = $1 AND regra = $2 ORDER BY tabela, arquivo, posicao`,
    [cargaId, regra],
  );
  return resultado.rows;
}

/** Linhas físicas das ocorrências de uma planilha, em ordem. */
export function posicoes(ocorrencias: readonly OcorrenciaGravada[], tabela: string): number[] {
  return ocorrencias
    .filter((ocorrencia) => ocorrencia.tabela === tabela)
    .map((ocorrencia) => ocorrencia.posicao ?? 0)
    .sort((a, b) => a - b);
}

/** A ocorrência da regra na linha (e no arquivo, quando informado), ou undefined. */
export function ocorrenciaNaLinha(
  ocorrencias: readonly OcorrenciaGravada[],
  tabela: string,
  linha: number,
  arquivo?: string,
): OcorrenciaGravada | undefined {
  return ocorrencias.find(
    (ocorrencia) =>
      ocorrencia.tabela === tabela &&
      ocorrencia.posicao === linha &&
      (arquivo === undefined || ocorrencia.arquivo === arquivo),
  );
}

/** As 12 planilhas que dependem do vínculo pela matrícula do SIARH (K10). */
export const FILHAS_DO_VINCULO = [
  'historico_vinculo',
  'historico_cargo',
  'ferias',
  'afastamento_licenca',
  'ato_funcional',
  'documento_digitalizado',
  'lancamento_financeiro',
  'estagio_probatorio',
  'avaliacao',
  'progressao',
  'promocao',
  'capacitacao_titulacao',
] as const;

export type LinhaCascata = { planilha: string; arquivo: string; linha: number };
export type Dependente = LinhaCascata & { estado: string; causa: string | null };

/** Nome do arquivo da linha: `lancamento_financeiro_<ano>.csv` no financeiro, `<planilha>.csv` nas demais. */
export function nomeArquivo(planilha: string, ano: number | null): string {
  return ano === null ? `${planilha}.csv` : `${planilha}_${ano}.csv`;
}

/** Tudo o que desce do vínculo: as 12 filhas, a comissão em que é membro e os fatores das avaliações. */
export async function dependentesDoVinculo(banco: Client, matricula: string): Promise<Dependente[]> {
  const filtros: Record<string, string> = {
    ...Object.fromEntries(FILHAS_DO_VINCULO.map((planilha) => [planilha, 'matricula = $1'])),
    comissao_desenvolvimento: 'matricula_membro = $1',
    avaliacao_fator: 'id_avaliacao IN (SELECT id_avaliacao FROM preparo.avaliacao WHERE matricula = $1)',
  };
  const dependentes: Dependente[] = [];
  for (const [planilha, filtro] of Object.entries(filtros)) {
    const resultado = await banco.query<{
      linha: number;
      arquivo: number | null;
      estado: string;
      causa: string | null;
    }>(`SELECT linha, arquivo, estado, causa_ocorrencia_id::text AS causa FROM preparo.${planilha} WHERE ${filtro}`, [
      matricula,
    ]);
    for (const { linha, arquivo, estado, causa } of resultado.rows)
      dependentes.push({ planilha, arquivo: nomeArquivo(planilha, arquivo), linha, estado, causa });
  }
  return dependentes;
}

export type ResumoCascata = Record<string, { total: number; linhas: number[] }>;

/** Total e linhas (em ordem) por `<planilha>|<arquivo>`, no formato de `carga_cascata`. */
export function resumoEsperado(itens: readonly LinhaCascata[]): ResumoCascata {
  const resumo: ResumoCascata = {};
  for (const item of itens) {
    const grupo = (resumo[`${item.planilha}|${item.arquivo}`] ??= { total: 0, linhas: [] });
    grupo.total += 1;
    grupo.linhas.push(item.linha);
  }
  for (const grupo of Object.values(resumo)) grupo.linhas.sort((a, b) => a - b);
  return resumo;
}

/** `carga_cascata` de uma causa raiz; falha se a mesma planilha e arquivo aparecerem duas vezes. */
export async function cascataGravada(banco: Client, cargaId: string, causa: string): Promise<ResumoCascata> {
  const resultado = await banco.query<{ planilha: string; arquivo: string; total: number; linhas: number[] }>(
    `SELECT planilha, arquivo, total, linhas FROM importacao.carga_cascata
      WHERE carga_id = $1 AND causa_ocorrencia_id = $2`,
    [cargaId, causa],
  );
  const resumo: ResumoCascata = {};
  for (const { planilha, arquivo, total, linhas } of resultado.rows) {
    if (resumo[`${planilha}|${arquivo}`]) throw new Error(`Cascata repetida para ${planilha} em ${arquivo}.`);
    resumo[`${planilha}|${arquivo}`] = { total, linhas: [...linhas].sort((a, b) => a - b) };
  }
  return resumo;
}

/** Causas raiz distintas que aparecem em `carga_cascata` da carga. */
export async function causasDaCascata(banco: Client, cargaId: string): Promise<string[]> {
  const resultado = await banco.query<{ causa: string }>(
    `SELECT DISTINCT causa_ocorrencia_id::text AS causa FROM importacao.carga_cascata WHERE carga_id = $1`,
    [cargaId],
  );
  return resultado.rows.map((linha) => linha.causa);
}

/** Quantas linhas da lista têm ocorrência `rejeitada` própria (a cascata não gera ocorrência por linha). */
export async function rejeicoesProprias(
  banco: Client,
  cargaId: string,
  itens: readonly LinhaCascata[],
): Promise<number> {
  const resultado = await banco.query<{ tabela: string; arquivo: string | null; posicao: number | null }>(
    `SELECT tabela, arquivo, posicao FROM importacao.carga_ocorrencia WHERE carga_id = $1 AND tipo = 'rejeitada'`,
    [cargaId],
  );
  const proprias = new Set(resultado.rows.map((linha) => `${linha.tabela}|${linha.arquivo}|${linha.posicao}`));
  return itens.filter((item) => proprias.has(`${item.planilha}|${item.arquivo}|${item.linha}`)).length;
}
