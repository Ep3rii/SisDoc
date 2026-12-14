// CSV em fluxo do pacote da base de 18 tabelas (spec 003, T046, R4; contracts/pacote-zip.md, seção 2):
// decodifica UTF-8 em pedaços (fora de UTF-8 recusa com P4), entrega os registros em lotes e calcula o
// SHA-256 e os bytes no fluxo. Contrapressão: o pedaço seguinte da fonte só é lido quando o consumidor
// pede o próximo lote, então a memória fica em um lote além do pedaço em análise.
import { createHash } from 'node:crypto';
import { criarAnalisadorCsv } from './csv-analisador';
import { criarMontadorRegistros, type AvisoCsv, type RegistroCsv } from './csv-registros';
import { RecusaPacote } from './recusa-pacote';

export type { RegistroCsv } from './csv-registros';

export type OpcoesCsv = { colunas: readonly string[]; limiteLinhas: number; tamanhoLote: number; arquivo: string };

export type ResumoCsv = {
  /** Registros de dados, sem o cabeçalho. */
  linhas: number;
  bytes: number;
  /** Hexadecimal do arquivo descompactado, como veio (com BOM, se houver). */
  sha256: string;
  avisos: readonly AvisoCsv[];
  rejeitadasG3: number;
};

export type LeituraCsv = { lotes: AsyncGenerator<RegistroCsv[]>; resumo: () => ResumoCsv };

function* lotesProntos(pendentes: RegistroCsv[], tamanhoLote: number, final: boolean): Generator<RegistroCsv[]> {
  while (pendentes.length >= tamanhoLote || (final && pendentes.length > 0)) yield pendentes.splice(0, tamanhoLote);
}

/** O TextDecoder já tira o BOM só do início do texto (ignoreBOM falso) e junta caracteres partidos. */
function criarDecodificador(arquivo: string): (pedaco?: Uint8Array) => string {
  const decodificador = new TextDecoder('utf-8', { fatal: true });
  return (pedaco) => {
    try {
      return pedaco === undefined ? decodificador.decode() : decodificador.decode(pedaco, { stream: true });
    } catch (erro) {
      throw new RecusaPacote('P4', arquivo, 'arquivo fora de UTF-8', { cause: erro });
    }
  };
}

/** Lê o CSV da fonte em lotes de `tamanhoLote` registros; `resumo()` só vale depois do último lote. */
export function lerCsv(fonte: AsyncIterable<Buffer>, opcoes: OpcoesCsv): LeituraCsv {
  const pendentes: RegistroCsv[] = [];
  const montador = criarMontadorRegistros(opcoes, (registro) => pendentes.push(registro));
  const analisador = criarAnalisadorCsv(opcoes.arquivo, (registro) => montador.receber(registro));
  const decodificar = criarDecodificador(opcoes.arquivo);
  const hash = createHash('sha256');
  let bytes = 0;
  let resumo: ResumoCsv | null = null;

  async function* lotes(): AsyncGenerator<RegistroCsv[]> {
    for await (const pedaco of fonte) {
      hash.update(pedaco);
      bytes += pedaco.length;
      analisador.analisar(decodificar(pedaco));
      yield* lotesProntos(pendentes, opcoes.tamanhoLote, false);
    }
    analisador.analisar(decodificar());
    analisador.terminar();
    montador.terminar();
    yield* lotesProntos(pendentes, opcoes.tamanhoLote, true);
    resumo = { ...montador.contagens(), bytes, sha256: hash.digest('hex') };
  }

  return {
    lotes: lotes(),
    resumo: () => {
      if (resumo === null) throw new Error('O resumo do CSV só existe depois de consumir todos os lotes.');
      return resumo;
    },
  };
}
