import os from 'node:os';
import path from 'node:path';
import { caminhoReal, estaDentro } from '../../configuracao';
import { ErroInstalacao } from './erro-instalacao';

export async function caminhoExternoExistente(arquivo: string, repositorio: string): Promise<string> {
  if (!path.isAbsolute(arquivo)) {
    throw new ErroInstalacao('Os arquivos informados devem ter caminhos absolutos.');
  }
  let resolvido: string;
  try {
    resolvido = await caminhoReal(arquivo);
  } catch {
    throw new ErroInstalacao('Não foi possível localizar um dos arquivos externos informados.');
  }
  if (estaDentro(resolvido, repositorio)) {
    throw new ErroInstalacao('A lista de senhas deve ficar fora do repositório.');
  }
  return resolvido;
}

export async function validarRaiz(raiz: string, repositorio: string): Promise<string> {
  if (!path.isAbsolute(raiz) || raiz.startsWith('\\\\')) {
    throw new ErroInstalacao('Informe uma raiz local absoluta para a nova instalação.');
  }
  const normalizada = path.resolve(raiz);
  if (normalizada === path.parse(normalizada).root) {
    throw new ErroInstalacao('A raiz de uma unidade não pode ser usada como instalação.');
  }
  let pai: string;
  try {
    pai = await caminhoReal(path.dirname(normalizada));
  } catch {
    throw new ErroInstalacao('O diretório pai da instalação não existe ou não está acessível.');
  }
  const destino = path.join(pai, path.basename(normalizada));
  if (estaDentro(destino, repositorio) || estaDentro(repositorio, destino)) {
    throw new ErroInstalacao('A instalação deve ficar fora do repositório e de seus diretórios ancestrais.');
  }
  let perfilReal: string;
  try {
    perfilReal = await caminhoReal(os.homedir());
  } catch {
    throw new ErroInstalacao('Não foi possível verificar a pasta pessoal do usuário.');
  }
  if (estaDentro(destino, perfilReal)) {
    throw new ErroInstalacao('Escolha uma raiz externa ao perfil pessoal do usuário.');
  }
  try {
    await caminhoReal(destino);
    throw new ErroInstalacao('A raiz da nova instalação já existe; nada será sobrescrito.');
  } catch (erro) {
    if (erro instanceof ErroInstalacao) throw erro;
    if (!(erro instanceof Error) || !('code' in erro) || erro.code !== 'ENOENT') {
      throw new ErroInstalacao('Não foi possível verificar a raiz da instalação.');
    }
  }
  return destino;
}
