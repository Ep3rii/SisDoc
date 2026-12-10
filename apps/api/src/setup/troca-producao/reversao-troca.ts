import { copyFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { hashArquivo, existe } from './arquivos-troca';
import { esvaziarBanco } from './banco-troca';
import { compararContagens, contarLinhas } from './contagem-linhas';
import type { ResultadoRecriacao } from './contratos-troca';
import { ErroRecriacao } from './erro-recriacao';
import type { ExecucaoTroca } from './execucao-troca';
import type { BackupTroca } from './passos-backup';
import { resultadoBase, type AndamentoTroca, type DadosTroca } from './passos-troca';

async function restaurarDump(execucao: ExecucaoTroca, dump: string): Promise<void> {
  const { provisionamento } = execucao.opcoes;
  await execucao.pg.executar(
    'pg_restore',
    [
      '-h',
      provisionamento.host,
      '-p',
      String(provisionamento.porta),
      '-U',
      provisionamento.proprietario.usuario,
      '-d',
      provisionamento.nome,
      '--single-transaction',
      '--exit-on-error',
      dump,
    ],
    provisionamento.proprietario.senha,
  );
}

async function restaurarBancoDoBackup(
  execucao: ExecucaoTroca,
  andamento: AndamentoTroca,
  backup: BackupTroca,
): Promise<void> {
  // O dump do passo 1 está na pasta da operação, que acompanha a instalação arquivada.
  const dump = andamento.arquivada
    ? path.join(execucao.raizArquivada, 'backup', execucao.nomeOperacao, path.basename(backup.dump))
    : backup.dump;
  const cliente = await execucao.conectar();
  try {
    await esvaziarBanco(cliente);
  } finally {
    await cliente.end();
  }
  await restaurarDump(execucao, dump);
  const conferencia = await execucao.conectar();
  try {
    const divergente = compararContagens(backup.contagens, await contarLinhas(conferencia));
    if (divergente) throw new ErroRecriacao(`O banco restaurado divergiu do backup na tabela ${divergente}.`);
  } finally {
    await conferencia.end();
  }
  await execucao.registrar('Reversão: banco restaurado do backup do passo 1 e conferido por contagem de linhas.');
}

async function devolverInstalacaoAnterior(execucao: ExecucaoTroca): Promise<void> {
  const { raiz } = execucao;
  if (await existe(raiz)) {
    await rename(raiz, `${raiz}-falha-${execucao.marca}`);
  }
  await rename(execucao.raizArquivada, raiz);
  execucao.pastaOperacao = path.join(raiz, 'backup', execucao.nomeOperacao);
  await execucao.registrar('Reversão: instalação anterior de volta no lugar.');
}

/** Reversão: serviços parados, banco restaurado do dump, instalação e Caddyfile anteriores de volta. */
async function reverterTroca(execucao: ExecucaoTroca, andamento: AndamentoTroca, dados: DadosTroca): Promise<void> {
  const { opcoes } = execucao;
  await opcoes.servicos.parar().catch(() => undefined);
  await execucao.registrar('Reversão: serviços parados.');
  if (andamento.bancoAlterado) await restaurarBancoDoBackup(execucao, andamento, dados.backup);
  if (andamento.arquivada) await devolverInstalacaoAnterior(execucao);
  if ((await hashArquivo(opcoes.caddyfile).catch(() => '')) !== dados.hashCaddy) {
    // Só depois de devolver a instalação: a cópia está na pasta da operação atual.
    await copyFile(path.join(execucao.pastaOperacao, 'config-anterior', 'Caddyfile'), opcoes.caddyfile);
    await execucao.registrar('Reversão: Caddyfile anterior restaurado.');
  }
  await execucao.registrar(
    'Reversão concluída. Para religar: volte o código ao commit anterior' +
      `${opcoes.commitAnterior ? ` (${opcoes.commitAnterior})` : ''}, rode npm ci e npm run build e suba os serviços (docs/OPERACAO.md).`,
  );
}

/** Falha a partir do passo 4: registra, oferece a reversão e devolve o resultado da troca. */
export async function tratarFalhaDaTroca(
  execucao: ExecucaoTroca,
  andamento: AndamentoTroca,
  erro: unknown,
  dados: DadosTroca,
): Promise<ResultadoRecriacao> {
  const falha = erro instanceof ErroRecriacao ? erro.message : `Falha inesperada no passo ${andamento.passo}.`;
  await execucao.registrar(`Falha no passo ${andamento.passo}: ${falha}`);
  const reverter = await execucao.opcoes.interacao.confirmar(
    'Digite REVERTER para restaurar o banco e a instalação anteriores (Enter sai sem reverter): ',
    'REVERTER',
  );
  if (!reverter) {
    await execucao.registrar('Reversão recusada; siga a reversão manual de docs/OPERACAO.md.');
    return { situacao: 'falhou', ...resultadoBase(execucao, andamento, dados), falha };
  }
  try {
    await reverterTroca(execucao, andamento, dados);
  } catch (erroReversao) {
    const motivo = erroReversao instanceof ErroRecriacao ? erroReversao.message : 'falha inesperada';
    await execucao.registrar(`A reversão automática parou (${motivo}); siga a reversão manual de docs/OPERACAO.md.`);
    return {
      situacao: 'falhou',
      ...resultadoBase(execucao, andamento, dados),
      falha: `${falha} Reversão incompleta: ${motivo}`,
    };
  }
  return { situacao: 'revertida', ...resultadoBase(execucao, andamento, dados), falha };
}
