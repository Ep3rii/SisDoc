// Leitura de um arquivo do pacote direto para o preparo (spec 003, R4, R6): o lote seguinte só é pedido ao
// leitor depois do INSERT anterior, o que limita a memória a um lote por vez (SC-004).
import type { PlanilhaBase } from '@sisdoc/contratos';
import { lerCsv, type ResumoCsv } from '../leitura/csv-fluxo';
import { gravarLotePreparo, TAMANHO_LOTE_PREPARO, type ContextoPreparo } from './escritor-preparo';

export type ArquivoParaPreparo = {
  planilha: PlanilhaBase;
  /** Ano do arquivo do financeiro; nulo nas demais planilhas. */
  ano: number | null;
  /** Nome do arquivo no pacote, sem pasta (vai na recusa, nunca valor de campo). */
  nome: string;
  fonte: AsyncIterable<Buffer>;
  limiteLinhas: number;
};

/** Chamado depois de cada lote gravado, com o total de linhas e de lotes do arquivo até ali. */
export type AoGravarLote = (linhasFeitas: number, lotesFeitos: number) => Promise<void>;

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
    await gravarLotePreparo(contexto, arquivo.planilha, arquivo.ano, lote);
    linhas += lote.length;
    lotes += 1;
    await aoGravarLote(linhas, lotes);
  }
  return leitura.resumo();
}
