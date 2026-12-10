// Etapas da transação do instalador. Nada aqui abre ou fecha a conexão: quem chama controla o ciclo.
import { randomBytes, randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';
import path from 'node:path';
import type { Client } from 'pg';
import { configuracaoSchema, type Configuracao } from '@sisdoc/contratos';
import { aplicarEsquema } from '../../esquema/esquema';
import { type ArquivoUsuarios, gravarUsuarios } from '../arquivo-usuarios';
import { identificadorSql } from '../identificador-sql';
import { type Criado, limparCriados } from './diretorios-instalacao';
import { ErroInstalacao } from './erro-instalacao';
import type { OpcoesInstalacaoValidadas } from './opcoes-instalacao';

/** O que já aconteceu na transação; decide entre ROLLBACK, limpeza e estado incerto na falha. */
export interface EstadoTransacao {
  criados: Criado[];
  transacaoAberta: boolean;
  commitIniciado: boolean;
}

/** Senha do primeiro administrador ou usuários vindos de outra instalação (só um dos dois). */
export interface CredenciaisIniciais {
  senhaHash: string | null;
  usuariosPreservados: ArquivoUsuarios | null;
}

export async function bloquearInstalacao(cliente: Client): Promise<void> {
  const bloqueio = await cliente.query<{ obtido: boolean }>(
    'SELECT pg_try_advisory_xact_lock($1, $2) AS obtido',
    [1936286820, 1],
  );
  if (!bloqueio.rows[0].obtido) throw new ErroInstalacao('Já existe outra instalação em andamento neste banco.');
}

export async function prepararEstruturaDoBanco(
  cliente: Client,
  opcoes: OpcoesInstalacaoValidadas,
  credenciais: CredenciaisIniciais,
): Promise<void> {
  const papel = identificadorSql(opcoes.banco.usuario);
  const banco = identificadorSql(opcoes.banco.nome);
  await cliente.query(`REVOKE ALL ON DATABASE ${banco} FROM PUBLIC`);
  await cliente.query(`GRANT CONNECT ON DATABASE ${banco} TO ${papel}`);
  await aplicarEsquema(cliente, opcoes.banco.usuario);
  if (credenciais.usuariosPreservados) {
    await gravarUsuarios(cliente, credenciais.usuariosPreservados, randomUUID);
  } else if (opcoes.administrador && credenciais.senhaHash) {
    await cliente.query(
      'INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel) VALUES ($1, $2, $3, $4, $5)',
      [randomUUID(), opcoes.administrador.matricula, opcoes.administrador.nome, credenciais.senhaHash, 'admin'],
    );
  }
}

/**
 * Grava config/aplicacao.json sem sobrescrever nada. O arquivo entra em `criados` logo depois de aberto,
 * antes da escrita, para que uma falha na escrita ainda o apague na limpeza.
 */
export async function gravarConfiguracao(
  raiz: string,
  opcoes: OpcoesInstalacaoValidadas,
  listaSenhas: string,
  criados: Criado[],
): Promise<string> {
  const configuracao: Configuracao = configuracaoSchema.parse({
    porta: opcoes.porta,
    banco: {
      host: '127.0.0.1',
      porta: opcoes.banco.porta,
      nome: opcoes.banco.nome,
      usuario: opcoes.banco.usuario,
      senha: opcoes.banco.senha,
    },
    proxy: { origemPublica: opcoes.origemPublica },
    chaves: { cifra: randomBytes(32).toString('base64'), hmac: randomBytes(32).toString('base64') },
    seguranca: { listaSenhas },
    ...(opcoes.processos ? { processos: opcoes.processos } : {}),
  });
  const arquivo = path.join(raiz, 'config', 'aplicacao.json');
  const arquivoAberto = await open(arquivo, 'wx', 0o600);
  criados.push({ caminho: arquivo, tipo: 'arquivo' });
  try {
    await arquivoAberto.writeFile(`${JSON.stringify(configuracao, null, 2)}\n`, 'utf8');
    await arquivoAberto.sync();
  } finally {
    await arquivoAberto.close();
  }
  return arquivo;
}

/** Desfaz a transação aberta; devolve true quando não dá para saber se o banco foi alterado. */
async function desfazerTransacao(cliente: Client, estado: EstadoTransacao): Promise<boolean> {
  if (estado.commitIniciado) return true;
  if (!estado.transacaoAberta) return false;
  try {
    await cliente.query('ROLLBACK');
    return false;
  } catch {
    return true;
  }
}

/** Falha dentro da transação: desfaz o que der, limpa o que foi criado e relança com mensagem segura. */
export async function falharInstalacao(cliente: Client, estado: EstadoTransacao, erro: unknown): Promise<never> {
  const estadoIncerto = await desfazerTransacao(cliente, estado);
  if (estadoIncerto) {
    throw new ErroInstalacao(
      'O estado do banco não pôde ser confirmado. Preserve a raiz e verifique a transação antes de tentar novamente.',
    );
  }
  try {
    await limparCriados(estado.criados);
  } catch {
    throw new ErroInstalacao(
      'A instalação falhou e a limpeza dos arquivos criados não foi concluída; verifique a raiz informada.',
    );
  }
  if (erro instanceof ErroInstalacao) throw erro;
  throw new ErroInstalacao(
    'A instalação falhou. Verifique as permissões e a disponibilidade do banco e da raiz informada.',
  );
}
