import { realpath } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { configuracaoSchema, type Configuracao } from '@sisdoc/contratos';

/** Compara caminhos relativos sem aceitar diretórios irmãos com prefixo semelhante. */
export function estaDentro(caminho: string, diretorio: string): boolean {
  const relativo = path.relative(diretorio, caminho);
  return relativo === '' || (!relativo.startsWith(`..${path.sep}`) && relativo !== '..' && !path.isAbsolute(relativo));
}

/** Resolve links e a grafia nativa do Windows antes de validar a localização de um arquivo. */
export function caminhoReal(arquivo: string): Promise<string> {
  return new Promise((resolve, reject) => {
    realpath.native(arquivo, { encoding: 'utf8' }, (erro, resolvido) => {
      if (erro) reject(erro);
      else resolve(resolvido);
    });
  });
}

/** Resolve a raiz a partir do build da API; mover este arquivo exige revisar essa relação. */
export async function raizRepositorio(): Promise<string> {
  return caminhoReal(path.resolve(__dirname, '..', '..', '..'));
}

/** Raiz padrão da instalação por sistema operacional; o instalador sugere e o início procura aqui. */
export function raizInstalacaoPadrao(
  plataforma: NodeJS.Platform = process.platform,
  ambiente: NodeJS.ProcessEnv = process.env,
): string {
  if (plataforma === 'win32') return path.win32.join(ambiente.ProgramData ?? 'C:\\ProgramData', 'SisDoc', 'instalacao');
  return '/var/lib/sisdoc';
}

/** Arquivo de configuração: SISDOC_CONFIG quando definida; senão <raiz padrão>/config/aplicacao.json. */
export function arquivoConfiguracao(
  ambiente: NodeJS.ProcessEnv = process.env,
  plataforma: NodeJS.Platform = process.platform,
): string {
  const definido = ambiente.SISDOC_CONFIG;
  if (definido !== undefined && definido !== '') return definido;
  const raiz = raizInstalacaoPadrao(plataforma, ambiente);
  return plataforma === 'win32'
    ? path.win32.join(raiz, 'config', 'aplicacao.json')
    : path.posix.join(raiz, 'config', 'aplicacao.json');
}

type MensagensArquivoExterno = { relativo: string; ausente: string; dentro: string };

/** Arquivo citado pela configuração: caminho absoluto, existente e fora do repositório. */
async function exigirArquivoExterno(
  caminho: string,
  repositorio: string,
  mensagens: MensagensArquivoExterno,
): Promise<void> {
  if (!path.isAbsolute(caminho)) throw new Error(mensagens.relativo);
  let real: string;
  try {
    real = await caminhoReal(caminho);
  } catch {
    throw new Error(mensagens.ausente);
  }
  if (estaDentro(real, repositorio)) throw new Error(mensagens.dentro);
}

async function lerJsonConfiguracao(arquivoReal: string): Promise<unknown> {
  let conteudo: string;
  try {
    conteudo = await readFile(arquivoReal, 'utf8');
  } catch {
    throw new Error('Não foi possível ler a configuração externa.');
  }
  try {
    return JSON.parse(conteudo);
  } catch {
    throw new Error('A configuração externa não contém JSON válido.');
  }
}

async function localizarConfiguracao(arquivo: string, repositorio: string): Promise<string> {
  let arquivoReal: string;
  try {
    arquivoReal = await caminhoReal(arquivo);
  } catch {
    throw new Error(
      `Não foi possível localizar a configuração externa em ${arquivo}; defina SISDOC_CONFIG ou execute npm run setup.`,
    );
  }
  if (estaDentro(arquivoReal, repositorio)) {
    throw new Error('A configuração deve ficar fora do repositório.');
  }
  return arquivoReal;
}

/** Sem diretório informado, usa <pasta acima da configuração>/pdf; devolve o caminho resolvido. */
function diretorioPdfValidado(pdf: string | undefined, arquivoReal: string, repositorio: string): string {
  const diretorioPdf = pdf ?? path.join(path.dirname(path.dirname(arquivoReal)), 'pdf');
  if (!path.isAbsolute(diretorioPdf) || estaDentro(path.resolve(diretorioPdf), repositorio)) {
    throw new Error('O diretório de PDF deve usar caminho absoluto fora do repositório.');
  }
  return path.resolve(diretorioPdf);
}

/** Diretório dos pacotes da importação da base: absoluto, fora do repositório e fora do diretório de PDF. */
function exigirDiretorioPacotes(diretorio: string, repositorio: string, pdf: string): void {
  const resolvido = path.resolve(diretorio);
  if (!path.isAbsolute(diretorio) || estaDentro(resolvido, repositorio) || estaDentro(resolvido, pdf)) {
    throw new Error('O diretório de pacotes deve usar caminho absoluto fora do repositório e do diretório de PDF.');
  }
}

/** Valida configuração externa e destinos de arquivos sem registrar credenciais. */
export async function carregarConfiguracao(arquivo: string = arquivoConfiguracao()): Promise<Configuracao> {
  if (!path.isAbsolute(arquivo)) {
    throw new Error('SISDOC_CONFIG deve indicar o caminho absoluto da configuração externa.');
  }
  const repositorio = await raizRepositorio();
  const arquivoReal = await localizarConfiguracao(arquivo, repositorio);
  const resultado = configuracaoSchema.safeParse(await lerJsonConfiguracao(arquivoReal));
  if (!resultado.success) {
    throw new Error('A configuração externa está incompleta ou inválida.');
  }
  if (resultado.data.seguranca) {
    await exigirArquivoExterno(resultado.data.seguranca.listaSenhas, repositorio, {
      relativo: 'A lista de senhas deve usar caminho absoluto fora do repositório.',
      ausente: 'Não foi possível localizar a lista local de senhas comuns.',
      dentro: 'A lista de senhas deve ficar fora do repositório.',
    });
  }
  const credencialSincronizacao = resultado.data.sincronizacao?.credencialArquivo;
  if (credencialSincronizacao !== undefined) {
    await exigirArquivoExterno(credencialSincronizacao, repositorio, {
      relativo: 'A credencial da sincronização deve usar caminho absoluto fora do repositório.',
      ausente: 'Não foi possível localizar o arquivo de credencial da sincronização.',
      dentro: 'A credencial da sincronização deve ficar fora do repositório.',
    });
  }
  const diretorio = diretorioPdfValidado(resultado.data.pdf?.diretorio, arquivoReal, repositorio);
  if (resultado.data.importacao)
    exigirDiretorioPacotes(resultado.data.importacao.diretorioPacotes, repositorio, diretorio);
  return { ...resultado.data, pdf: { diretorio } };
}
