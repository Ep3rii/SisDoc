// Nomes dos arquivos do pacote e manifesto.csv (spec 003, contracts/pacote-zip.md, seções 1 e 4).
import { z } from 'zod';
import { PLANILHAS_BASE, type NomePlanilha } from './planilhas';

export const ARQUIVO_MANIFESTO = 'manifesto.csv';
export const COLUNAS_MANIFESTO = ['versao_layout', 'data_corte', 'arquivo', 'linhas', 'sha256'] as const;

/** Uma linha do manifesto: `linhas` sem o cabeçalho; `sha256` do arquivo descompactado. */
export const linhaManifestoSchema = z.strictObject({
  versao_layout: z.string().regex(/^[1-9][0-9]{0,3}$/),
  data_corte: z.iso.date(),
  arquivo: z.string().min(1).max(60),
  linhas: z.string().regex(/^(0|[1-9][0-9]{0,11})$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export type LinhaManifesto = z.infer<typeof linhaManifestoSchema>;

export type ArquivoReconhecido = { planilha: NomePlanilha; ano: number | null };

const FINANCEIRO = /^lancamento_financeiro_([12][0-9]{3})\.csv$/;
const PLANILHA_POR_ARQUIVO = new Map<string, NomePlanilha>(
  PLANILHAS_BASE.filter((item) => !item.porAno).map((item) => [item.arquivo, item.nome]),
);

/** Planilha (e ano, no financeiro) pelo nome do arquivo, sem pasta; nulo para nome fora da lista (P1). */
export function reconhecerArquivo(nome: string): ArquivoReconhecido | null {
  const planilha = PLANILHA_POR_ARQUIVO.get(nome);
  if (planilha) return { planilha, ano: null };
  const financeiro = FINANCEIRO.exec(nome);
  return financeiro ? { planilha: 'lancamento_financeiro', ano: Number(financeiro[1]) } : null;
}
