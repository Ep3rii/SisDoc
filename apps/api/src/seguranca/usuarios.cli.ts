import { request } from 'node:http';
import {
  criarUsuarioSchema,
  loginSchema,
  respostaSessaoSchema,
  usuarioAdministrativoSchema,
  type Configuracao,
  type CriarUsuario,
  type RespostaSessao,
} from '@sisdoc/contratos';
import type { z } from 'zod';
import { carregarConfiguracao } from '../configuracao';
import { EntradaInterativa } from '../entrada-interativa';

type Resposta = { dados: unknown; cookie?: string };

/**
 * Envia POST direto à API em loopback (sem passar pelo proxy), com a origem pública esperada pela
 * validação de CSRF, limitando a resposta e carregando cookie/CSRF quando autenticado.
 */
async function requisitar(
  config: Configuracao,
  rota: string,
  corpo?: unknown,
  sessao?: { cookie: string; csrf: string },
): Promise<Resposta> {
  const origem = config.proxy.origemPublica;
  const conteudo = corpo === undefined ? undefined : JSON.stringify(corpo);
  return new Promise((resolve, reject) => {
    const pedido = request(
      {
        host: '127.0.0.1',
        port: config.porta,
        path: `/api/v1/${rota}`,
        method: 'POST',
        timeout: 10000,
        headers: {
          Origin: origem,
          Accept: 'application/json',
          ...(conteudo === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(sessao ? { Cookie: sessao.cookie, 'X-CSRF-Token': sessao.csrf } : {}),
        },
      },
      (resposta) => {
        let texto = '';
        resposta.setEncoding('utf8');
        resposta.on('data', (parte: string) => {
          texto += parte;
          if (texto.length > 65536) pedido.destroy(new Error('Resposta do serviço excedeu o tamanho permitido.'));
        });
        resposta.on('error', () => reject(new Error('A resposta do serviço foi interrompida.')));
        resposta.on('end', () => {
          let dados: unknown;
          try {
            dados = JSON.parse(texto);
          } catch {
            reject(new Error('O serviço retornou uma resposta inválida.'));
            return;
          }
          if (!resposta.statusCode || resposta.statusCode < 200 || resposta.statusCode >= 300) {
            const detalhe =
              typeof dados === 'object' && dados !== null && 'detail' in dados && typeof dados.detail === 'string'
                ? dados.detail
                : 'O serviço recusou a operação.';
            reject(new Error(detalhe));
            return;
          }
          resolve({ dados, cookie: resposta.headers['set-cookie']?.[0].split(';')[0] });
        });
      },
    );
    pedido.once('timeout', () => pedido.destroy(new Error('Tempo de conexão com o serviço esgotado.')));
    pedido.once('error', () =>
      reject(new Error('Não foi possível comunicar com o serviço; confira se o SisDoc está em execução.')),
    );
    pedido.end(conteudo);
  });
}

type CredenciaisLogin = z.infer<typeof loginSchema>;
type SessaoAdministrativa = { cookie: string; csrf: string };
type DadosCriacao = { credenciais: CredenciaisLogin; usuario: CriarUsuario };
type UsuarioDaSessao = RespostaSessao['usuario'];

/** Perguntas na ordem do terminal; segredos sem eco. Recusa senhas diferentes, falta de "CRIAR" e dados inválidos. */
async function lerDadosCriacao(entrada: EntradaInterativa): Promise<DadosCriacao> {
  const matriculaAdmin = await entrada.perguntar('Matrícula do administrador: ');
  const senhaAdmin = await entrada.segredo('Senha do administrador: ');
  const matricula = await entrada.perguntar('Matrícula do novo usuário: ');
  const nome = await entrada.perguntar('Nome do novo usuário: ');
  const email = await entrada.perguntar('E-mail do novo usuário (opcional): ');
  const papel = await entrada.perguntar('Perfil (analista, coordenador ou admin): ');
  const senha = await entrada.segredo('Senha inicial do novo usuário: ');
  const confirmacaoSenha = await entrada.segredo('Confirme a senha inicial: ');
  if (senha !== confirmacaoSenha) throw new Error('As senhas informadas não coincidem.');
  const confirmacao = await entrada.perguntar('Digite CRIAR para confirmar: ');
  if (confirmacao !== 'CRIAR') throw new Error('Criação cancelada; nenhum usuário foi alterado.');
  const credenciais = loginSchema.safeParse({ matricula: matriculaAdmin, senha: senhaAdmin });
  const usuario = criarUsuarioSchema.safeParse({ matricula, nome, email: email || null, papel, senha });
  if (!credenciais.success || !usuario.success)
    throw new Error('Confira os dados informados e a senha mínima de 10 caracteres.');
  return { credenciais: credenciais.data, usuario: usuario.data };
}

async function abrirSessaoAdministrativa(
  configuracao: Configuracao,
  credenciais: CredenciaisLogin,
): Promise<{ sessao: SessaoAdministrativa; usuario: UsuarioDaSessao }> {
  const login = await requisitar(configuracao, 'auth/login', credenciais);
  const dadosSessao = respostaSessaoSchema.safeParse(login.dados);
  if (!dadosSessao.success || !login.cookie?.startsWith('__Host-sisdoc=')) {
    throw new Error('O serviço retornou uma sessão inválida; contate o administrador.');
  }
  return { sessao: { cookie: login.cookie, csrf: dadosSessao.data.csrf }, usuario: dadosSessao.data.usuario };
}

/**
 * Cria o usuário com a sessão aberta. Não lança: devolve a falha para que o logout seja tentado mesmo assim.
 * Depois de tentar criar, a falha ganha o aviso de conferir a lista (a criação pode ter acontecido).
 */
async function criarUsuarioNaSessao(
  configuracao: Configuracao,
  sessao: SessaoAdministrativa,
  usuarioSessao: UsuarioDaSessao,
  usuario: CriarUsuario,
): Promise<{ criado: boolean; falha: unknown }> {
  if (usuarioSessao.papel !== 'admin' || usuarioSessao.trocaSenhaObrigatoria) {
    return { criado: false, falha: new Error('Use um administrador ativo que já tenha trocado a senha inicial.') };
  }
  try {
    const resultado = await requisitar(configuracao, 'admin/usuarios', usuario, sessao);
    if (!usuarioAdministrativoSchema.safeParse(resultado.dados).success) {
      throw new Error('Resposta de criação inválida; confira a lista de usuários antes de repetir.');
    }
    return { criado: true, falha: undefined };
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : 'Falha ao criar usuário.';
    return { criado: false, falha: new Error(`${mensagem} Confira a lista de usuários antes de repetir.`) };
  }
}

function sessaoEncerrada(dados: unknown): boolean {
  return typeof dados === 'object' && dados !== null && 'encerrada' in dados && dados.encerrada === true;
}

/** Encerra a sessão administrativa; a falha aqui substitui a da criação, com a mensagem conforme o resultado. */
async function encerrarSessaoAdministrativa(
  configuracao: Configuracao,
  sessao: SessaoAdministrativa,
  criado: boolean,
): Promise<void> {
  try {
    const encerramento = await requisitar(configuracao, 'auth/logout', undefined, sessao);
    if (!sessaoEncerrada(encerramento.dados)) throw new Error('O serviço não confirmou o encerramento da sessão.');
  } catch {
    throw new Error(
      criado
        ? 'Usuário criado, mas não foi possível confirmar o encerramento da sessão administrativa.'
        : 'Não foi possível confirmar o resultado ou encerrar a sessão. Confira os usuários antes de repetir.',
    );
  }
}

/** Cria usuário via API administrativa após confirmação interativa e tenta encerrar a sessão mesmo após falha de criação. */
async function executar(): Promise<void> {
  if (process.argv.length !== 3 || process.argv[2] !== 'criar') {
    throw new Error('Uso: npm run usuario -- criar. Senhas são informadas somente no terminal.');
  }
  const entrada = new EntradaInterativa(
    'O comando exige um terminal interativo; senhas não são aceitas por argumentos.',
  );
  try {
    const configuracao = await carregarConfiguracao();
    const dados = await lerDadosCriacao(entrada);
    const { sessao, usuario } = await abrirSessaoAdministrativa(configuracao, dados.credenciais);
    const { criado, falha } = await criarUsuarioNaSessao(configuracao, sessao, usuario, dados.usuario);
    await encerrarSessaoAdministrativa(configuracao, sessao, criado);
    if (falha) throw falha;
    process.stdout.write('Usuário criado. A troca da senha será exigida no primeiro acesso.\n');
  } finally {
    entrada.fechar();
  }
}

executar().catch((erro: unknown) => {
  const mensagem = erro instanceof Error && erro.name !== 'AbortError' ? erro.message : 'Operação cancelada.';
  process.stderr.write(`${mensagem}\n`);
  process.exitCode = 1;
});
