// Leitura de um arquivo do pacote direto para o preparo (spec 003, R4, R6, R7): o lote seguinte só é pedido ao
// leitor depois do INSERT anterior, o que limita a memória a um lote por vez (SC-004). Com a etapa (a) ligada,
// cada linha passa pelas regras de formato e domínio e as ocorrências são gravadas junto com o lote.
import type { PlanilhaBase } from '@sisdoc/contratos';
import { lerCsv, type ResumoCsv } from '../leitura/csv-fluxo';
import { avaliarLote } from '../linha/etapa-linha-lote';
import type { ContextoLinha } from '../linha/ocorrencia-linha';
import type { OcorrenciaGravavel } from '../regras/registro-ocorrencias';
import {
  gravarLinhasPreparo,
  gravarLotePreparo,
  TAMANHO_LOTE_PREPARO,
  type ContextoPreparo,
  type RegistroPreparo,
} from './escritor-preparo';

/** Etapa (a): o contexto da linha e onde gravar as ocorrências do lote. */
export type EtapaLinhaArquivo = {
  contexto: ContextoLinha;
  registrar: (ocorrencias: readonly OcorrenciaGravavel[]) => Promise<void>;
};

export type ArquivoParaPreparo = {
  planilha: PlanilhaBase;
  /** Ano do arquivo do financeiro; nulo nas demais planilhas. */
  ano: number | null;
  /** Nome do arquivo no pacote, sem pasta (vai na recusa e na ocorrência, nunca valor de campo). */
  nome: string;
  fonte: AsyncIterable<Buffer>;
  limiteLinhas: number;
  /** Sem a etapa, só a conversão dos formatos canônicos (caminho da fatia 2). */
  etapa?: EtapaLinhaArquivo;
};

/** Chamado depois de cada lote gravado, com o total de linhas e de lotes do arquivo até ali. */
export type AoGravarLote = (linhasFeitas: number, lotesFeitos: number) => Promise<void>;

async function gravarLote(
  contexto: ContextoPreparo,
  arquivo: ArquivoParaPreparo,
  lote: readonly RegistroPreparo[],
): Promise<void> {
  if (!arquivo.etapa) return gravarLotePreparo(contexto, arquivo.planilha, arquivo.ano, lote);
  const avaliado = avaliarLote(arquivo.planilha, arquivo.nome, arquivo.etapa.contexto, lote);
  await gravarLinhasPreparo(contexto, arquivo.planilha, arquivo.ano, avaliado.linhas);
  await arquivo.etapa.registrar(avaliado.ocorrencias);
}

/** G2: coluna fora do dicionário vira um aviso no cabeçalho (linha 1) e é ignorada. */
async function registrarAvisosDoCabecalho(arquivo: ArquivoParaPreparo, resumo: ResumoCsv): Promise<void> {
  if (!arquivo.etapa || resumo.avisos.length === 0) return;
  await arquivo.etapa.registrar(
    resumo.avisos.map((aviso) => ({
      tabela: arquivo.planilha.nome,
      posicao: 1,
      arquivo: arquivo.nome,
      regra: aviso.regra,
      campo: aviso.coluna.slice(0, 60),
      tipo: 'aviso',
      valorOriginal: null,
      valorNovo: null,
    })),
  );
}

export async function carregarArquivoNoPreparo(
  contexto: ContextoPreparo,
  arquivo: ArquivoParaPreparo,
  aoGravarLote: AoGravarLote,
): Promise<ResumoCsv> {
  const leitura = lerCsv(arquivo.fonte, {
    colunas: arquivo.planilha.campos.map((campo) => campo.nome),
    limiteLinhas: arquivo.limiteLinhas,
    tamanhoLote: TAMANHO_LOTE_PREPARO,
    arquivo: arquivo.nome,
  });
  let linhas = 0;
  let lotes = 0;
  for await (const lote of leitura.lotes) {
    await gravarLote(contexto, arquivo, lote);
    linhas += lote.length;
    lotes += 1;
    await aoGravarLote(linhas, lotes);
  }
  const resumo = leitura.resumo();
  await registrarAvisosDoCabecalho(arquivo, resumo);
  return resumo;
}
