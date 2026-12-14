// Fonte comum dos arquivos do pacote (spec 003, FR-052): o canal arquivo lê do ZIP; o canal API (fatia 9) monta
// a mesma fonte. Os arquivos saem na ordem de carga da fonte detalhada (FR-022): a ordem das planilhas e, no
// financeiro, os anos em ordem crescente.
import { NOMES_PLANILHAS } from '@sisdoc/contratos';
import { conferirNomes, type ArquivoDoPacote } from './regras-pacote';
import { abrirZip, type LimitesZip } from './zip-fluxo';

export interface FontePacote {
  readonly arquivos: readonly ArquivoDoPacote[];
  readonly temManifesto: boolean;
  abrir(arquivo: ArquivoDoPacote): AsyncIterable<Buffer>;
  abrirManifesto(): AsyncIterable<Buffer> | null;
  fechar(): Promise<void>;
}

function ordemDeCarga(a: ArquivoDoPacote, b: ArquivoDoPacote): number {
  const planilha = NOMES_PLANILHAS.indexOf(a.planilha) - NOMES_PLANILHAS.indexOf(b.planilha);
  return planilha !== 0 ? planilha : (a.ano ?? 0) - (b.ano ?? 0);
}

/** Abre o ZIP pelo diretório central e aplica P1 a P3; recusa com `RecusaPacote`. */
export async function abrirFonteZip(caminho: string, limites?: LimitesZip): Promise<FontePacote> {
  const zip = await abrirZip(caminho, limites);
  try {
    const entradas = new Map(zip.entradas.map((entrada) => [entrada.caminho, entrada]));
    const nomes = conferirNomes(zip.entradas);
    const arquivos = [...nomes.arquivos].sort(ordemDeCarga);
    const entradaDe = (caminhoInterno: string) => {
      const entrada = entradas.get(caminhoInterno);
      if (!entrada) throw new Error('Entrada do pacote não encontrada.');
      return entrada;
    };
    return {
      arquivos,
      temManifesto: nomes.manifesto !== null,
      abrir: (arquivo) => zip.ler(entradaDe(arquivo.caminho)),
      abrirManifesto: () => (nomes.manifesto === null ? null : zip.ler(entradaDe(nomes.manifesto))),
      fechar: () => zip.fechar(),
    };
  } catch (erro) {
    await zip.fechar();
    throw erro;
  }
}
