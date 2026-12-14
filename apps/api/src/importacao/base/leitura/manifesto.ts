// Manifesto do pacote (spec 003, contracts/pacote-zip.md, seção 4; FR-006): presente, ele é conferido contra
// todos os arquivos (P5) e a data de corte vem dele. Recusa com a regra P5 e o arquivo, sem valor de campo.
import { ARQUIVO_MANIFESTO, COLUNAS_MANIFESTO, linhaManifestoSchema, type LinhaManifesto } from '@sisdoc/contratos';
import { lerCsv, type RegistroCsv, type ResumoCsv } from './csv-fluxo';
import { RecusaPacote } from './recusa-pacote';
import type { ArquivoDoPacote } from './regras-pacote';

export type ManifestoLido = {
  dataCorte: string;
  porArquivo: ReadonlyMap<string, { linhas: number; sha256: string }>;
};

const LIMITE_LINHAS_MANIFESTO = 10_000;

function recusa(arquivo: string, mensagem: string): RecusaPacote {
  return new RecusaPacote('P5', arquivo, mensagem);
}

function linhaValida(registro: RegistroCsv): LinhaManifesto {
  const linha = registro.valores ? linhaManifestoSchema.safeParse(registro.valores) : null;
  if (!linha?.success) throw recusa(ARQUIVO_MANIFESTO, `linha ${registro.linha} do manifesto fora do formato`);
  return linha.data;
}

async function linhasDoManifesto(fonte: AsyncIterable<Buffer>) {
  const leitura = lerCsv(fonte, {
    colunas: COLUNAS_MANIFESTO,
    limiteLinhas: LIMITE_LINHAS_MANIFESTO,
    tamanhoLote: 1000,
    arquivo: ARQUIVO_MANIFESTO,
  });
  const linhas = [];
  for await (const lote of leitura.lotes) linhas.push(...lote.map(linhaValida));
  return linhas;
}

/** Lê o manifesto e confere que ele lista cada arquivo do pacote uma vez, com a mesma versão e data de corte. */
export async function lerManifesto(
  fonte: AsyncIterable<Buffer>,
  arquivos: readonly ArquivoDoPacote[],
): Promise<ManifestoLido> {
  const linhas = await linhasDoManifesto(fonte);
  if (linhas.length === 0) throw recusa(ARQUIVO_MANIFESTO, 'manifesto sem linhas');
  const [primeira] = linhas;
  const porArquivo = new Map<string, { linhas: number; sha256: string }>();
  for (const linha of linhas) {
    if (linha.versao_layout !== primeira.versao_layout || linha.data_corte !== primeira.data_corte)
      throw recusa(ARQUIVO_MANIFESTO, 'versão do layout ou data de corte diferente entre as linhas');
    if (porArquivo.has(linha.arquivo)) throw recusa(linha.arquivo, 'arquivo repetido no manifesto');
    porArquivo.set(linha.arquivo, { linhas: Number(linha.linhas), sha256: linha.sha256 });
  }
  const nomes = new Set(arquivos.map((arquivo) => arquivo.nome));
  const ausente = arquivos.find((arquivo) => !porArquivo.has(arquivo.nome));
  if (ausente) throw recusa(ausente.nome, 'arquivo ausente do manifesto');
  const sobrando = [...porArquivo.keys()].find((nome) => !nomes.has(nome));
  if (sobrando) throw recusa(sobrando, 'arquivo do manifesto ausente do pacote');
  return { dataCorte: primeira.data_corte, porArquivo };
}

/** P5: linhas e SHA-256 do arquivo lido iguais aos do manifesto. */
export function conferirComManifesto(manifesto: ManifestoLido | null, nome: string, resumo: ResumoCsv): void {
  if (!manifesto) return;
  const esperado = manifesto.porArquivo.get(nome);
  if (!esperado) throw recusa(nome, 'arquivo ausente do manifesto');
  if (esperado.linhas !== resumo.linhas) throw recusa(nome, 'número de linhas diferente do manifesto');
  if (esperado.sha256 !== resumo.sha256) throw recusa(nome, 'SHA-256 diferente do manifesto');
}
