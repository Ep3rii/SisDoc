// Instalação nova: valida opções, caminhos e banco e cria a raiz, o esquema e a configuração numa
// única transação. As etapas ficam em instalacao/; este módulo as encadeia e é o ponto de entrada público.
import { Client } from 'pg';
import { raizRepositorio } from '../configuracao';
import { ErroPoliticaSenha, gerarHashSenha, verificarSenha } from '../seguranca/senhas';
import { ErroArquivoUsuarios, lerArquivoUsuarios } from './arquivo-usuarios';
import { caminhoExternoExistente, validarRaiz } from './instalacao/caminhos-instalacao';
import { criarDiretorios, prepararPermissoes } from './instalacao/diretorios-instalacao';
import { ErroInstalacao } from './instalacao/erro-instalacao';
import { type OpcoesInstalacao, type OpcoesInstalacaoValidadas, opcoesSchema } from './instalacao/opcoes-instalacao';
import {
  bloquearInstalacao,
  type CredenciaisIniciais,
  type EstadoTransacao,
  falharInstalacao,
  gravarConfiguracao,
  prepararEstruturaDoBanco,
} from './instalacao/transacao-instalacao';
import { conectarAplicativo, verificarBanco } from './instalacao/verificacao-banco';

export type { OpcoesInstalacao } from './instalacao/opcoes-instalacao';

function validarOpcoes(entrada: OpcoesInstalacao): OpcoesInstalacaoValidadas {
  const resultado = opcoesSchema.safeParse(entrada);
  if (!resultado.success) throw new ErroInstalacao('Os parâmetros de instalação estão incompletos ou inválidos.');
  const opcoes = resultado.data;
  if (opcoes.banco.migrador === opcoes.banco.usuario) {
    throw new ErroInstalacao('As credenciais do proprietário e do aplicativo devem usar papéis distintos.');
  }
  return opcoes;
}

async function hashDoAdministrador(senha: string, listaSenhas: string): Promise<string> {
  try {
    await verificarSenha(senha, listaSenhas);
  } catch (erro) {
    if (erro instanceof ErroPoliticaSenha) throw new ErroInstalacao(erro.message);
    throw erro;
  }
  return gerarHashSenha(senha);
}

async function lerUsuariosPreservados(arquivo: string, sha256: string): Promise<CredenciaisIniciais> {
  try {
    return { senhaHash: null, usuariosPreservados: await lerArquivoUsuarios(arquivo, sha256) };
  } catch (erro) {
    if (erro instanceof ErroArquivoUsuarios) throw new ErroInstalacao(erro.message);
    throw erro;
  }
}

async function prepararCredenciais(
  opcoes: OpcoesInstalacaoValidadas,
  listaSenhas: string,
): Promise<CredenciaisIniciais> {
  if (opcoes.administrador) {
    return {
      senhaHash: await hashDoAdministrador(opcoes.administrador.senha, listaSenhas),
      usuariosPreservados: null,
    };
  }
  if (opcoes.usuarios) return lerUsuariosPreservados(opcoes.usuarios.arquivo, opcoes.usuarios.sha256);
  return { senhaHash: null, usuariosPreservados: null };
}

async function conectarProprietarioInstalacao(opcoes: OpcoesInstalacaoValidadas): Promise<Client> {
  const cliente = new Client({
    host: '127.0.0.1',
    port: opcoes.banco.porta,
    database: opcoes.banco.nome,
    user: opcoes.banco.migrador,
    password: opcoes.banco.senhaMigrador,
    connectionTimeoutMillis: 5000,
  });
  try {
    await cliente.connect();
  } catch {
    await cliente.end();
    throw new ErroInstalacao('Não foi possível conectar com a credencial do papel proprietário.');
  }
  return cliente;
}

export async function instalar(entrada: OpcoesInstalacao): Promise<string> {
  const opcoes = validarOpcoes(entrada);
  const permissoes = await prepararPermissoes(opcoes.contaServico);
  const repositorio = await raizRepositorio();
  const raiz = await validarRaiz(opcoes.raiz, repositorio);
  const listaSenhas = await caminhoExternoExistente(opcoes.listaSenhas, repositorio);
  const credenciais = await prepararCredenciais(opcoes, listaSenhas);
  await conectarAplicativo(opcoes);
  const cliente = await conectarProprietarioInstalacao(opcoes);

  const estado: EstadoTransacao = { criados: [], transacaoAberta: false, commitIniciado: false };
  try {
    await cliente.query('BEGIN');
    estado.transacaoAberta = true;
    await bloquearInstalacao(cliente);
    await verificarBanco(cliente, opcoes);
    await criarDiretorios(raiz, permissoes, estado.criados);
    await prepararEstruturaDoBanco(cliente, opcoes, credenciais);
    const arquivo = await gravarConfiguracao(raiz, opcoes, listaSenhas, estado.criados);
    await permissoes.arquivoConfiguracao(arquivo);
    estado.commitIniciado = true;
    await cliente.query('COMMIT');
    estado.transacaoAberta = false;
    return arquivo;
  } catch (erro) {
    return await falharInstalacao(cliente, estado, erro);
  } finally {
    await cliente.end();
  }
}
