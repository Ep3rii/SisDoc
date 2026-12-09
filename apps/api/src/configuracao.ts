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

/** Valida configuração externa e destinos de arquivos sem registrar credenciais. */
export async function carregarConfiguracao(arquivo: string = arquivoConfiguracao()): Promise<Configuracao> {
  if (!path.isAbsolute(arquivo)) {
    throw new Error('SISDOC_CONFIG deve indicar o caminho absoluto da configuração externa.');
  }
  const repositorio = await raizRepositorio();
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

  let conteudo: string;
  try {
    conteudo = await readFile(arquivoReal, 'utf8');
  } catch {
    throw new Error('Não foi possível ler a configuração externa.');
  }

  let dados: unknown;
  try {
    dados = JSON.parse(conteudo);
  } catch {
    throw new Error('A configuração externa não contém JSON válido.');
  }
  const resultado = configuracaoSchema.safeParse(dados);
  if (!resultado.success) {
    throw new Error('A configuração externa está incompleta ou inválida.');
  }
  if (resultado.data.seguranca) {
    const lista = resultado.data.seguranca.listaSenhas;
    if (!path.isAbsolute(lista)) {
      throw new Error('A lista de senhas deve usar caminho absoluto fora do repositório.');
    }
    let listaReal: string;
    try {
      listaReal = await caminhoReal(lista);
    } catch {
      throw new Error('Não foi possível localizar a lista local de senhas comuns.');
    }
    if (estaDentro(listaReal, repositorio)) {
      throw new Error('A lista de senhas deve ficar fora do repositório.');
    }
  }
  const credencialSincronizacao = resultado.data.sincronizacao?.credencialArquivo;
  if (credencialSincronizacao !== undefined) {
    if (!path.isAbsolute(credencialSincronizacao)) {
      throw new Error('A credencial da sincronização deve usar caminho absoluto fora do repositório.');
    }
    let credencialReal: string;
    try {
      credencialReal = await caminhoReal(credencialSincronizacao);
    } catch {
      throw new Error('Não foi possível localizar o arquivo de credencial da sincronização.');
    }
    if (estaDentro(credencialReal, repositorio)) {
      throw new Error('A credencial da sincronização deve ficar fora do repositório.');
    }
  }
  const diretorioPdf = resultado.data.pdf?.diretorio ?? path.join(path.dirname(path.dirname(arquivoReal)), 'pdf');
  if (!path.isAbsolute(diretorioPdf) || estaDentro(path.resolve(diretorioPdf), repositorio)) {
    throw new Error('O diretório de PDF deve usar caminho absoluto fora do repositório.');
  }
  return { ...resultado.data, pdf: { diretorio: path.resolve(diretorioPdf) } };
}
