import { Writable } from 'node:stream';

/** Saída do readline que pode silenciar o eco enquanto o usuário digita um segredo. */
export class SaidaLeitura extends Writable {
  silenciosa = false;

  override _write(chunk: Buffer, _encoding: BufferEncoding, callback: (erro?: Error | null) => void): void {
    if (this.silenciosa) callback();
    else process.stdout.write(chunk, callback);
  }
}
