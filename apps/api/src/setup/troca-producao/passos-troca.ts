// Passos 4 a 9 da troca: alteram a Produção. Qualquer falha aqui leva à oferta de reversão.
import { copyFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { instalar } from '../instalador';
import { conferirBancoNovo, esvaziarBanco } from './banco-troca';
import type { ResultadoRecriacao } from './contratos-troca';
import { ErroRecriacao } from './erro-recriacao';
import type { ExecucaoTroca } from './execucao-troca';
import type { BackupTroca, UsuariosExportados } from './passos-backup';
import type { ConfiguracaoAnterior } from './pre-condicoes-troca';
import { verificarSaudePadrao } from './verificacao-saude';

/** O que já foi feito a partir do passo 4; a reversão decide o que desfazer por estes campos. */
export interface AndamentoTroca {
  passo: number;
  inicioIndisponibilidade: number | null;
  arquivada: boolean;
  bancoAlterado: boolean;
}

/** Resultado dos passos 1 a 3 e das pré-condições, usado pelos passos seguintes e pela reversão. */
export interface DadosTroca {
  configuracao: ConfiguracaoAnterior;
  backup: BackupTroca;
  hashCaddy: string;
  usuarios: UsuariosExportados;
}

type ResultadoSemSituacao = Omit<ResultadoRecriacao, 'situacao' | 'falha'>;

export function resultadoBase(
  execucao: ExecucaoTroca,
  andamento: AndamentoTroca,
  dados: DadosTroca,
): ResultadoSemSituacao {
  return {
    pastaOperacao: execucao.pastaOperacao,
    arquivoLog: path.join(execucao.pastaOperacao, 'recriar-banco.log'),
    usuarios: dados.usuarios.totalUsuarios,
    hashDump: dados.backup.hashDump,
    hashUsuarios: dados.usuarios.hashUsuarios,
    indisponibilidadeMs:
      andamento.inicioIndisponibilidade === null ? null : Date.now() - andamento.inicioIndisponibilidade,
  };
}

/** Passo 4: parada. Devolve o resultado do cancelamento, ou null quando os serviços pararam. */
async function pararServicos(
  execucao: ExecucaoTroca,
  andamento: AndamentoTroca,
  dados: DadosTroca,
): Promise<ResultadoRecriacao | null> {
  const confirmado = await execucao.opcoes.interacao.confirmar(
    'Passo 4: o SisDoc ficará indisponível. Digite PARAR para parar os serviços: ',
    'PARAR',
  );
  if (!confirmado) {
    await execucao.registrar('Cancelado no passo 4 pelo administrador; nada foi alterado.');
    return {
      situacao: 'falhou',
      ...resultadoBase(execucao, andamento, dados),
      falha: 'Cancelado pelo administrador antes da parada.',
    };
  }
  andamento.inicioIndisponibilidade = Date.now();
  await execucao.opcoes.servicos.parar();
  await execucao.registrar('Passo 4 concluído: serviços parados.');
  await execucao.concluir(4);
  return null;
}

/** Passo 5: esvaziar o banco (mesmo nome, dono e privilégios). */
async function esvaziarComConfirmacao(execucao: ExecucaoTroca, andamento: AndamentoTroca): Promise<void> {
  const { nome } = execucao.opcoes.provisionamento;
  andamento.passo = 5;
  const confirmado = await execucao.opcoes.interacao.confirmar(
    `Passo 5: TODO o conteúdo do banco ${nome} será apagado (o backup já foi verificado). ` +
      `Digite APAGAR ${nome} para continuar: `,
    `APAGAR ${nome}`,
  );
  if (!confirmado) throw new ErroRecriacao('Cancelado pelo administrador no passo 5.');
  andamento.bancoAlterado = true;
  const cliente = await execucao.conectar();
  try {
    await esvaziarBanco(cliente);
  } finally {
    await cliente.end();
  }
  await execucao.registrar('Passo 5 concluído: banco vazio; dono e papel do aplicativo preservados.');
  await execucao.concluir(5);
}

/** Passo 6: arquivar a instalação atual (a pasta da operação vai junto). */
async function arquivarInstalacao(execucao: ExecucaoTroca, andamento: AndamentoTroca): Promise<void> {
  const { raiz, raizArquivada } = execucao;
  andamento.passo = 6;
  const confirmado = await execucao.opcoes.interacao.confirmar(
    `Passo 6: a pasta ${raiz} será renomeada para ${raizArquivada}. Digite ARQUIVAR: `,
    'ARQUIVAR',
  );
  if (!confirmado) throw new ErroRecriacao('Cancelado pelo administrador no passo 6.');
  await rename(raiz, raizArquivada);
  andamento.arquivada = true;
  execucao.pastaOperacao = path.join(raizArquivada, 'backup', execucao.nomeOperacao);
  await execucao.registrar(`Passo 6 concluído: instalação anterior arquivada em ${raizArquivada}.`);
  await execucao.concluir(6);
}

/** Passo 7: setup oficial com os usuários exportados. */
async function instalarComUsuariosPreservados(
  execucao: ExecucaoTroca,
  andamento: AndamentoTroca,
  dados: DadosTroca,
): Promise<void> {
  const { opcoes } = execucao;
  const { provisionamento } = opcoes;
  const { configuracao, usuarios } = dados;
  andamento.passo = 7;
  await instalar({
    raiz: execucao.raiz,
    porta: configuracao.porta,
    banco: {
      porta: provisionamento.porta,
      nome: provisionamento.nome,
      migrador: provisionamento.proprietario.usuario,
      senhaMigrador: provisionamento.proprietario.senha,
      usuario: configuracao.banco.usuario,
      senha: configuracao.banco.senha,
    },
    origemPublica: configuracao.proxy.origemPublica,
    contaServico: opcoes.contaServico,
    listaSenhas: configuracao.seguranca.listaSenhas,
    ...(configuracao.processos ? { processos: configuracao.processos } : {}),
    usuarios: {
      arquivo: path.join(execucao.pastaOperacao, path.basename(usuarios.arquivoUsuarios)),
      sha256: usuarios.hashUsuarios,
    },
  });
  await execucao.registrar('Passo 7 concluído: instalação nova criada com os usuários preservados e chaves novas.');
  await execucao.concluir(7);
}

/** Passo 8: serviços de volta. Devolve a indisponibilidade desde a parada do passo 4. */
async function religarServicos(
  execucao: ExecucaoTroca,
  andamento: AndamentoTroca,
  configuracao: ConfiguracaoAnterior,
  inicioIndisponibilidade: number,
): Promise<number> {
  const { opcoes } = execucao;
  andamento.passo = 8;
  await opcoes.servicos.iniciar();
  await (opcoes.verificarSaude ?? verificarSaudePadrao)(
    configuracao.porta,
    configuracao.proxy.origemPublica,
    opcoes.interacao,
  );
  const indisponibilidadeMs = Date.now() - inicioIndisponibilidade;
  await execucao.registrar(
    `Passo 8 concluído: serviços no ar; indisponibilidade de ${Math.round(indisponibilidadeMs / 1000)} s.`,
  );
  await execucao.concluir(8);
  return indisponibilidadeMs;
}

/** Passo 9: verificação final, login do operador e cópia do log para a instalação nova. */
async function verificarResultadoFinal(
  execucao: ExecucaoTroca,
  andamento: AndamentoTroca,
  dados: DadosTroca,
  indisponibilidadeMs: number,
): Promise<ResultadoRecriacao> {
  const { totalUsuarios } = dados.usuarios;
  andamento.passo = 9;
  const cliente = await execucao.conectar();
  try {
    await conferirBancoNovo(cliente, totalUsuarios);
  } finally {
    await cliente.end();
  }
  const loginConfirmado = await execucao.opcoes.interacao.confirmar(
    `Entre no SisDoc (${dados.configuracao.proxy.origemPublica}) com o seu usuário e a sua senha de sempre e digite OK se o login funcionou: `,
    'OK',
  );
  if (!loginConfirmado) throw new ErroRecriacao('O login de teste do operador não foi confirmado.');
  await execucao.registrar(
    `Passo 9 concluído: 0 servidores, ${totalUsuarios} usuário(s), estrutura igual ao esquema, login confirmado.`,
  );
  await execucao.concluir(9);
  await copyFile(
    path.join(execucao.pastaOperacao, 'recriar-banco.log'),
    path.join(execucao.raiz, 'logs', `recriar-banco-${execucao.marca}.log`),
  ).catch(() => undefined);
  return { situacao: 'concluida', ...resultadoBase(execucao, andamento, dados), indisponibilidadeMs };
}

/** Passos 4 a 9, em ordem. O `andamento` é atualizado no início de cada passo, antes da confirmação. */
export async function executarPassos4a9(
  execucao: ExecucaoTroca,
  andamento: AndamentoTroca,
  dados: DadosTroca,
): Promise<ResultadoRecriacao> {
  const cancelamento = await pararServicos(execucao, andamento, dados);
  if (cancelamento) return cancelamento;
  // pararServicos sempre marca o início quando não há cancelamento; o ?? só satisfaz o tipo.
  const inicioIndisponibilidade = andamento.inicioIndisponibilidade ?? Date.now();
  await esvaziarComConfirmacao(execucao, andamento);
  await arquivarInstalacao(execucao, andamento);
  await instalarComUsuariosPreservados(execucao, andamento, dados);
  const indisponibilidadeMs = await religarServicos(execucao, andamento, dados.configuracao, inicioIndisponibilidade);
  return await verificarResultadoFinal(execucao, andamento, dados, indisponibilidadeMs);
}
