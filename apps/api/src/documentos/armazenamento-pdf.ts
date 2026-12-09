import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

type OperacoesArquivo = Pick<typeof fs, 'lstat' | 'realpath' | 'open' | 'readFile' | 'link' | 'unlink'>;
type ResultadoArmazenamento = { caminhoRelativo: string; sha256: string; reutilizado: boolean };
export type ResultadoRemocaoPdf = 'removido' | 'ausente';

function identificadorArquivo(entrada: string): string {
  const resultado = z.uuid().safeParse(entrada);
  if (!resultado.success) throw new Error('Identificador de artefato inválido.');
  return resultado.data.toLowerCase();
}

function validarPdf(pdf: Buffer): void {
  if (
    !Buffer.isBuffer(pdf) ||
    pdf.length < 16 ||
    pdf.subarray(0, 5).toString('ascii') !== '%PDF-' ||
    !/%%EOF[\t\n\r ]*$/.test(pdf.subarray(-128).toString('latin1'))
  ) {
    throw new Error('O conteúdo do PDF está incompleto ou inválido.');
  }
}

function hash(pdf: Buffer): string {
  return createHash('sha256').update(pdf).digest('hex');
}

function temCodigo(erro: unknown, codigo: string): boolean {
  return typeof erro === 'object' && erro !== null && 'code' in erro && erro.code === codigo;
}

async function escreverCompleto(arquivo: FileHandle, pdf: Buffer): Promise<void> {
  let falhou = false;
  let falha: unknown;
  try {
    await arquivo.writeFile(pdf);
    await arquivo.sync();
  } catch (erro) {
    falhou = true;
    falha = erro;
  }
  try {
    await arquivo.close();
  } catch (erro) {
    if (falhou)
      throw new AggregateError([falha, erro], 'Falha ao gravar e ao fechar o PDF temporário.', { cause: erro });
    throw erro;
  }
  if (falhou) throw falha;
}

export class ArmazenamentoPdf {
  private readonly diretorio: string;

  constructor(
    diretorio: string,
    private readonly arquivos: OperacoesArquivo = fs,
  ) {
    if (!path.isAbsolute(diretorio) || path.parse(path.resolve(diretorio)).root === path.resolve(diretorio)) {
      throw new Error('O diretório de PDFs deve ser absoluto e não pode ser a raiz do volume.');
    }
    this.diretorio = path.resolve(diretorio);
  }

  private async raiz(): Promise<string> {
    const atributos = await this.arquivos.lstat(this.diretorio);
    if (!atributos.isDirectory() || atributos.isSymbolicLink()) {
      throw new Error('O diretório de PDFs não é uma pasta regular.');
    }
    const real = await this.arquivos.realpath(this.diretorio);
    if (path.parse(real).root === path.resolve(real))
      throw new Error('O diretório de PDFs não pode ser a raiz do volume.');
    return real;
  }

  private async lerArquivo(caminho: string): Promise<Buffer> {
    const atributos = await this.arquivos.lstat(caminho);
    if (!atributos.isFile() || atributos.isSymbolicLink()) {
      throw new Error('O artefato de PDF não é um arquivo regular.');
    }
    return this.arquivos.readFile(caminho);
  }

  async gravar(artefatoId: string, pdf: Buffer): Promise<ResultadoArmazenamento> {
    const id = identificadorArquivo(artefatoId);
    validarPdf(pdf);
    const sha256 = hash(pdf);
    const raiz = await this.raiz();
    const caminhoRelativo = `${id}.pdf`;
    const destino = path.join(raiz, caminhoRelativo);
    const temporario = path.join(raiz, `.${id}.${randomUUID()}.tmp`);
    let criado = false;
    let falhou = false;
    let falha: unknown;
    let resultado: ResultadoArmazenamento | undefined;
    try {
      const arquivo = await this.arquivos.open(temporario, 'wx', 0o600);
      criado = true;
      await escreverCompleto(arquivo, pdf);
      const gravado = await this.lerArquivo(temporario);
      if (gravado.length !== pdf.length || hash(gravado) !== sha256) {
        throw new Error('A verificação do PDF temporário falhou.');
      }
      resultado = await this.publicarArquivo(temporario, destino, pdf, { caminhoRelativo, sha256 });
    } catch (erro) {
      falhou = true;
      falha = erro;
    }
    if (criado) await this.limparTemporario(temporario, { falhou, falha });
    if (falhou) throw falha;
    if (!resultado) throw new Error('Não foi possível confirmar a gravação do PDF.');
    return resultado;
  }

  /** Publica o temporário com link (sem sobrescrever); um destino já existente só vale se for o mesmo PDF. */
  private async publicarArquivo(
    temporario: string,
    destino: string,
    pdf: Buffer,
    gravacao: { caminhoRelativo: string; sha256: string },
  ): Promise<ResultadoArmazenamento> {
    const { caminhoRelativo, sha256 } = gravacao;
    try {
      await this.arquivos.link(temporario, destino);
      return { caminhoRelativo, sha256, reutilizado: false };
    } catch (erro) {
      if (!temCodigo(erro, 'EEXIST')) throw erro;
      const existente = await this.lerArquivo(destino);
      if (existente.length !== pdf.length || hash(existente) !== sha256) {
        throw new Error('Já existe um PDF diferente para este artefato; verifique o arquivo antes de continuar.', {
          cause: erro,
        });
      }
      return { caminhoRelativo, sha256, reutilizado: true };
    }
  }

  /**
   * Remove o temporário. `falhou` é separado de `falha` porque a gravação pode ter lançado um valor falsy; nesse
   * caso o erro da limpeza se soma à falha original em vez de escondê-la.
   */
  private async limparTemporario(temporario: string, gravacao: { falhou: boolean; falha: unknown }): Promise<void> {
    try {
      await this.arquivos.unlink(temporario);
    } catch (erro) {
      if (gravacao.falhou) {
        throw new AggregateError([gravacao.falha, erro], 'Falha ao gravar o PDF e ao limpar o arquivo temporário.', {
          cause: erro,
        });
      }
      throw new Error('O PDF pode ter sido gravado, mas não foi possível limpar o arquivo temporário.', {
        cause: erro,
      });
    }
  }

  async ler(artefatoId: string, sha256Esperado: string): Promise<Buffer> {
    const id = identificadorArquivo(artefatoId);
    if (!/^[0-9a-f]{64}$/.test(sha256Esperado)) throw new Error('O hash esperado do PDF é inválido.');
    const raiz = await this.raiz();
    const pdf = await this.lerArquivo(path.join(raiz, `${id}.pdf`));
    if (hash(pdf) !== sha256Esperado) throw new Error('O PDF armazenado não corresponde ao hash esperado.');
    validarPdf(pdf);
    return pdf;
  }

  async remover(artefatoId: string, sha256Esperado: string): Promise<ResultadoRemocaoPdf> {
    const id = identificadorArquivo(artefatoId);
    if (!/^[0-9a-f]{64}$/.test(sha256Esperado)) throw new Error('O hash esperado do PDF é inválido.');
    const raiz = await this.raiz();
    const caminho = path.join(raiz, `${id}.pdf`);
    let pdf: Buffer;
    try {
      pdf = await this.lerArquivo(caminho);
    } catch (erro) {
      if (temCodigo(erro, 'ENOENT')) return 'ausente';
      throw erro;
    }
    if (hash(pdf) !== sha256Esperado) throw new Error('O PDF armazenado não corresponde ao hash esperado.');
    validarPdf(pdf);
    await this.arquivos.unlink(caminho);
    return 'removido';
  }
}
