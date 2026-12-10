// Passos 1 a 3 da troca: só leem o banco e gravam na pasta da operação, por isso não oferecem reversão.
import { copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { lerUsuariosDoBanco, sha256 } from '../arquivo-usuarios';
import { gravarExclusivo } from '../gravacao-exclusiva';
import { hashArquivo, protegerCopia } from './arquivos-troca';
import { contarLinhas } from './contagem-linhas';
import { ErroRecriacao } from './erro-recriacao';
import type { ExecucaoTroca } from './execucao-troca';
import type { ConfiguracaoAnterior } from './pre-condicoes-troca';
import { verificarRestauracao } from './verificacao-restauracao';

export interface BackupTroca {
  dump: string;
  contagens: Map<string, number>;
  hashDump: string;
}

export interface UsuariosExportados {
  arquivoUsuarios: string;
  totalUsuarios: number;
  hashUsuarios: string;
}

/** pg_dump com a transação de leitura ainda aberta, para usar o instantâneo exportado. */
async function gerarDump(execucao: ExecucaoTroca, instantaneo: string, dump: string): Promise<void> {
  const { provisionamento } = execucao.opcoes;
  await execucao.pg.executar(
    'pg_dump',
    [
      '-Fc',
      '-h',
      provisionamento.host,
      '-p',
      String(provisionamento.porta),
      '-U',
      provisionamento.proprietario.usuario,
      '-d',
      provisionamento.nome,
      `--snapshot=${instantaneo}`,
      '-f',
      dump,
    ],
    provisionamento.proprietario.senha,
  );
}

/** Conta as linhas e gera o dump no mesmo instantâneo; devolve as contagens. */
async function exportarNoInstantaneo(execucao: ExecucaoTroca, dump: string): Promise<Map<string, number>> {
  const cliente = await execucao.conectar();
  try {
    await cliente.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const instantaneo = (await cliente.query<{ id: string }>('SELECT pg_export_snapshot() AS id')).rows[0].id;
    const contagens = await contarLinhas(cliente);
    await gerarDump(execucao, instantaneo, dump);
    await cliente.query('COMMIT');
    return contagens;
  } finally {
    await cliente.end();
  }
}

/** Passo 1: backup no mesmo instantâneo usado para contar as linhas, verificado por restauração completa. */
export async function executarPasso1(
  execucao: ExecucaoTroca,
  configuracao: ConfiguracaoAnterior,
): Promise<BackupTroca> {
  const { provisionamento } = execucao.opcoes;
  const dump = path.join(execucao.pastaOperacao, 'sisdoc.dump');
  const contagens = await exportarNoInstantaneo(execucao, dump);
  const hashDump = await hashArquivo(dump);
  const lista = await execucao.pg.executar('pg_restore', ['--list', dump]);
  if (!lista.includes('TABLE DATA')) throw new ErroRecriacao('O backup não lista dados de tabelas.');
  await verificarRestauracao(
    execucao.pg,
    dump,
    execucao.pastaOperacao,
    provisionamento.nome,
    [provisionamento.proprietario.usuario, configuracao.banco.usuario],
    contagens,
  );
  const copia = await protegerCopia(dump);
  const totalLinhas = [...contagens.values()].reduce((soma, valor) => soma + valor, 0);
  await execucao.registrar(
    `Passo 1 concluído: backup ${(await stat(dump)).size} bytes, SHA-256 ${hashDump}, ` +
      `${contagens.size} tabelas e ${totalLinhas} linhas conferidas por restauração temporária; cópia protegida: ${path.basename(copia)}.`,
  );
  await execucao.concluir(1);
  return { dump, contagens, hashDump };
}

/** Passo 2: configuração e Caddyfile atuais. Devolve o SHA-256 da cópia do Caddyfile. */
export async function executarPasso2(execucao: ExecucaoTroca): Promise<string> {
  const { raiz } = execucao;
  const pastaConfig = path.join(execucao.pastaOperacao, 'config-anterior');
  await mkdir(pastaConfig, { mode: 0o700 });
  const hashes: string[] = [];
  for (const nome of await readdir(path.join(raiz, 'config'))) {
    await copyFile(path.join(raiz, 'config', nome), path.join(pastaConfig, nome));
    hashes.push(`${nome}=${await hashArquivo(path.join(pastaConfig, nome))}`);
  }
  const copiaCaddy = path.join(pastaConfig, 'Caddyfile');
  await copyFile(execucao.opcoes.caddyfile, copiaCaddy);
  const hashCaddy = await hashArquivo(copiaCaddy);
  hashes.push(`Caddyfile=${hashCaddy}`);
  await execucao.registrar(`Passo 2 concluído: ${hashes.join(', ')}.`);
  await execucao.concluir(2);
  return hashCaddy;
}

/** Passo 3: usuários (somente leitura). */
export async function executarPasso3(execucao: ExecucaoTroca): Promise<UsuariosExportados> {
  const arquivoUsuarios = path.join(execucao.pastaOperacao, `usuarios-${execucao.marca}.json`);
  let totalUsuarios: number;
  let hashUsuarios: string;
  const cliente = await execucao.conectar();
  try {
    await cliente.query('BEGIN READ ONLY');
    const usuarios = await lerUsuariosDoBanco(cliente);
    const total = Number((await cliente.query<{ n: string }>('SELECT count(*) AS n FROM seguranca.usuario')).rows[0].n);
    await cliente.query('COMMIT');
    if (usuarios.usuarios.length !== total) throw new ErroRecriacao('A exportação não trouxe todos os usuários.');
    const conteudo = `${JSON.stringify(usuarios, null, 2)}\n`;
    await gravarExclusivo(arquivoUsuarios, conteudo);
    totalUsuarios = total;
    hashUsuarios = sha256(conteudo);
  } finally {
    await cliente.end();
  }
  await execucao.registrar(`Passo 3 concluído: ${totalUsuarios} usuário(s) exportado(s), SHA-256 ${hashUsuarios}.`);
  await execucao.concluir(3);
  return { arquivoUsuarios, totalUsuarios, hashUsuarios };
}
