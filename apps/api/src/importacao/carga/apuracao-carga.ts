// Apuração de uma carga: contagens, ocorrências e plano de gravação de cada tabela.
import { TABELAS_CARGA, type OcorrenciaCarga, type RelatorioCarga, type TabelaCarga } from '@sisdoc/contratos';
import type { ClientBase } from 'pg';
import type { ProtetorDados } from '../../seguranca/protecao-dados';
import type { PacoteInterno } from '../pacote';
import type { ChavesRecusadas } from './chaves-recusadas';
import { iguais, type Linha } from './linhas-nucleo';
import type { OpcoesCarga } from './opcoes-carga';

type Contagem = RelatorioCarga['contagens'][TabelaCarga] & object;

export type Plano = { incluir: Linha[]; alterar: { nova: Linha; anterior: Linha }[] };

export type Apuracao = {
  ocorrencias: OcorrenciaCarga[];
  /** Só as tabelas do pacote, na ordem delas; é o mesmo objeto do relatório e da carga gravada. */
  contagens: Partial<Record<TabelaCarga, Contagem>>;
  planos: Record<TabelaCarga, Plano>;
  /** Cargas de arquivo recentes protegidas contra sobrescrita pelo pull. */
  protegidas: Set<string>;
};

/** O que cada etapa do planejamento precisa para comparar o pacote com o banco. */
export type ContextoPlanejamento = {
  cliente: ClientBase;
  protetor: ProtetorDados;
  pacote: PacoteInterno;
  opcoes: OpcoesCarga;
  cargaId: string;
  agora: string;
  apuracao: Apuracao;
  recusadas: ChavesRecusadas;
};

function contagemVazia(): Contagem {
  return { linhas: 0, incluir: 0, alterar: 0, inalteradas: 0, rejeitadas: 0, divergentes: 0 };
}

export function chaveVinculo(matricula: string, numero: number): string {
  return `${matricula}/${numero}`;
}

export function iniciarApuracao(pacote: PacoteInterno, opcoes: OpcoesCarga, protegidas: Set<string>): Apuracao {
  const contagens: Partial<Record<TabelaCarga, Contagem>> = {};
  for (const tabela of opcoes.tabelas) {
    const contagem = contagemVazia();
    // Linhas recusadas ou divergentes já na leitura não estão no pacote, mas são linhas do envio.
    const daLeitura = opcoes.ocorrenciasLeitura.filter((o) => o.tabela === tabela);
    contagem.rejeitadas = daLeitura.filter((o) => o.tipo === 'rejeitada').length;
    contagem.divergentes = daLeitura.filter((o) => o.tipo === 'divergente').length;
    contagem.linhas = pacote[tabela].length + contagem.rejeitadas + contagem.divergentes;
    contagens[tabela] = contagem;
  }
  const planos = Object.fromEntries(
    TABELAS_CARGA.map((tabela) => [tabela, { incluir: [], alterar: [] }]),
  ) as unknown as Record<TabelaCarga, Plano>;
  return { ocorrencias: [...opcoes.ocorrenciasLeitura], contagens, planos, protegidas };
}

export async function carregarCargasProtegidas(
  cliente: ClientBase,
  protegerArquivoDesde: Date | null | undefined,
): Promise<Set<string>> {
  const protegidas = new Set<string>();
  if (!protegerArquivoDesde) return protegidas;
  const recentes = await cliente.query<{ id: string }>(
    "SELECT id::text FROM importacao.carga WHERE canal = 'arquivo' AND situacao = 'gravada' AND concluida_em > $1",
    [protegerArquivoDesde],
  );
  for (const linha of recentes.rows) protegidas.add(linha.id);
  return protegidas;
}

/** Tabela fora do pacote não tem contagem e não é contada. */
function contarNaCarga(apuracao: Apuracao, tabela: TabelaCarga, campo: keyof Contagem): void {
  const c = apuracao.contagens[tabela];
  if (c) c[campo] += 1;
}

export function rejeitarLinha(apuracao: Apuracao, tabela: TabelaCarga, posicao: number, motivo: string): void {
  apuracao.ocorrencias.push({ tabela, posicao, tipo: 'rejeitada', motivo });
  contarNaCarga(apuracao, tabela, 'rejeitadas');
}

export function divergirLinha(apuracao: Apuracao, tabela: TabelaCarga, posicao: number | null, motivo: string): void {
  apuracao.ocorrencias.push({ tabela, posicao, tipo: 'divergente', motivo });
  contarNaCarga(apuracao, tabela, 'divergentes');
}

function incluirLinha(apuracao: Apuracao, tabela: TabelaCarga, nova: Linha): void {
  apuracao.planos[tabela].incluir.push(nova);
  contarNaCarga(apuracao, tabela, 'incluir');
}

/** Decide entre inalterado, alterar e divergente (pull sobre alteração recente do arquivo). */
function decidirAlteracao(
  apuracao: Apuracao,
  tabela: TabelaCarga,
  posicao: number,
  existente: Linha,
  nova: Linha,
  igual: boolean,
): void {
  if (igual) {
    contarNaCarga(apuracao, tabela, 'inalteradas');
    return;
  }
  if (existente.carga_id && apuracao.protegidas.has(String(existente.carga_id))) {
    divergirLinha(
      apuracao,
      tabela,
      posicao,
      'O registro foi alterado por carga de arquivo depois do último pull; não foi sobrescrito.',
    );
    return;
  }
  apuracao.planos[tabela].alterar.push({ nova, anterior: existente });
  contarNaCarga(apuracao, tabela, 'alterar');
}

/** Registro novo entra no plano; existente é comparado pelos valores lógicos antes de decidir. */
export function incluirOuDecidir(
  contexto: ContextoPlanejamento,
  tabela: TabelaCarga,
  linha: { posicao: number; dado: Linha; registroId: string },
  existente: Linha | undefined,
  nova: Linha,
): void {
  if (!existente) {
    incluirLinha(contexto.apuracao, tabela, nova);
    return;
  }
  const igual = iguais(contexto.protetor, tabela, existente, linha.dado, linha.registroId);
  decidirAlteracao(contexto.apuracao, tabela, linha.posicao, existente, nova, igual);
}

export function montarRelatorio(
  opcoes: OpcoesCarga,
  apuracao: Apuracao,
): { relatorio: RelatorioCarga; totalMudancas: number } {
  const { ocorrencias, planos } = apuracao;
  const totalMudancas = TABELAS_CARGA.reduce(
    (total, tabela) => total + planos[tabela].incluir.length + planos[tabela].alterar.length,
    0,
  );
  const limite = opcoes.limiteOcorrencias ?? 1000;
  const relatorio: RelatorioCarga = {
    canal: opcoes.canal,
    modo: opcoes.modo,
    hashPacote: opcoes.hashPacote,
    contagens: apuracao.contagens,
    ocorrencias: ocorrencias.slice(0, limite),
    ocorrenciasOmitidas: Math.max(0, ocorrencias.length - limite),
    podeGravar: totalMudancas > 0,
  };
  return { relatorio, totalMudancas };
}
