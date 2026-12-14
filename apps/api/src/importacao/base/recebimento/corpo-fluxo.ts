// Recebimento do pacote em fluxo para o disco (spec 003, R2; FR-007, FR-067): o corpo vai direto para um
// arquivo com o id da carga como nome, permissão só do usuário do serviço e SHA-256 calculado no caminho.
// O envio é cortado no primeiro byte acima do limite.
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { Transform, type Readable, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import { apagarPacote } from './limpeza-pacotes';

/** Limite do pacote recebido (padrão, a confirmar; FR-007, P11). */
export const LIMITE_PACOTE_BYTES = 3 * 1024 ** 3;

export type PacoteRecebido = { caminho: string; bytes: number; sha256: string };

const MENSAGEM_LIMITE = 'O pacote excede o limite de 3 GB.';

/** Confere o tipo e o tamanho declarados antes de ler o corpo. */
export function conferirCabecalhosPacote(req: IncomingMessage, limiteBytes = LIMITE_PACOTE_BYTES): void {
  const tipo = String(req.headers['content-type'] ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (tipo !== 'application/octet-stream')
    throw new UnsupportedMediaTypeException('Envie o pacote ZIP como application/octet-stream.');
  if (Number(req.headers['content-length'] ?? '0') > limiteBytes) throw new PayloadTooLargeException(MENSAGEM_LIMITE);
}

class ContadorPacote extends Transform {
  bytes = 0;
  readonly resumo = createHash('sha256');

  constructor(private readonly limiteBytes: number) {
    super();
  }

  override _transform(parte: Buffer, _codificacao: BufferEncoding, pronto: TransformCallback): void {
    this.bytes += parte.length;
    if (this.bytes > this.limiteBytes) {
      pronto(new PayloadTooLargeException(MENSAGEM_LIMITE));
      return;
    }
    this.resumo.update(parte);
    pronto(null, parte);
  }
}

/** Grava o corpo (da requisição ou de um arquivo, na CLI) em `<diretorio>/<cargaId>.zip`; na falha, apaga. */
export async function receberPacote(
  req: Readable,
  diretorio: string,
  cargaId: string,
  limiteBytes = LIMITE_PACOTE_BYTES,
): Promise<PacoteRecebido> {
  const caminho = path.join(diretorio, `${cargaId}.zip`);
  const contador = new ContadorPacote(limiteBytes);
  try {
    await pipeline(req, contador, createWriteStream(caminho, { flags: 'wx', mode: 0o600 }));
  } catch (erro) {
    await apagarPacote(caminho);
    if (erro instanceof PayloadTooLargeException) req.destroy();
    throw erro;
  }
  return { caminho, bytes: contador.bytes, sha256: contador.resumo.digest('hex') };
}
