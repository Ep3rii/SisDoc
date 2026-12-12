import { mkdir, readFile, statfs } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { existe } from './arquivos-troca';
import { ErroRecriacao } from './erro-recriacao';
import type { ExecucaoTroca } from './execucao-troca';
import { conferirImportacaoParada } from './pre-condicoes-importacao';

/** Leitura tolerante da configuração atual: só os campos que o instalador reaproveita. */
const configuracaoAnteriorSchema = z.object({
  porta: z.number().int().min(1).max(65535),
  banco: z.object({
    host: z.string().min(1),
    porta: z.number().int().min(1).max(65535),
    nome: z.string().min(1),
    usuario: z.string().min(1),
    senha: z.string().min(1),
  }),
  proxy: z.object({ origemPublica: z.string().min(1) }),
  seguranca: z.object({ listaSenhas: z.string().min(1) }),
  processos: z.object({ mascaras: z.array(z.string()) }).optional(),
});
export type ConfiguracaoAnterior = z.infer<typeof configuracaoAnteriorSchema>;

async function lerConfiguracaoAnterior(raiz: string): Promise<ConfiguracaoAnterior> {
  try {
    return configuracaoAnteriorSchema.parse(
      JSON.parse((await readFile(path.join(raiz, 'config', 'aplicacao.json'), 'utf8')).replace(/^\uFEFF/, '')),
    );
  } catch {
    throw new ErroRecriacao('Não foi possível ler a configuração da instalação atual.');
  }
}

async function conferirVersoesDasFerramentas(execucao: ExecucaoTroca): Promise<void> {
  for (const programa of ['pg_dump', 'pg_restore', 'initdb', 'pg_ctl']) {
    if ((await execucao.pg.versao(programa)) !== 16)
      throw new ErroRecriacao(`${programa} precisa ser do PostgreSQL 16.`);
  }
}

/** Confere o PostgreSQL 16 no servidor e devolve o tamanho do banco atual em bytes. */
async function medirBancoAtual(execucao: ExecucaoTroca): Promise<number> {
  const cliente = await execucao.conectar();
  try {
    const versao = await cliente.query<{ v: string }>("SELECT current_setting('server_version_num') AS v");
    if (Math.floor(Number(versao.rows[0].v) / 10000) !== 16) throw new ErroRecriacao('O servidor não é PostgreSQL 16.');
    return Number((await cliente.query<{ t: string }>('SELECT pg_database_size(current_database()) AS t')).rows[0].t);
  } finally {
    await cliente.end();
  }
}

/** Pré-condições da troca: qualquer falha aqui encerra sem mudar nada. */
export async function verificarPreCondicoes(execucao: ExecucaoTroca): Promise<ConfiguracaoAnterior> {
  const { opcoes, raiz } = execucao;
  const { provisionamento } = opcoes;
  await opcoes.verificarCheckout?.();
  await opcoes.servicos.verificarPresentes();
  const configuracao = await lerConfiguracaoAnterior(raiz);
  if (configuracao.banco.nome !== provisionamento.nome || configuracao.banco.porta !== provisionamento.porta) {
    throw new ErroRecriacao('O provisionamento e a configuração da instalação apontam para bancos diferentes.');
  }
  if (await existe(execucao.raizArquivada))
    throw new ErroRecriacao('A pasta de arquivamento já existe; aguarde um segundo e tente de novo.');
  if (!(await existe(opcoes.caddyfile))) throw new ErroRecriacao('Caddyfile não encontrado.');
  await conferirVersoesDasFerramentas(execucao);
  const tamanhoBanco = await medirBancoAtual(execucao);
  await conferirImportacaoParada(execucao);
  const disco = await statfs(raiz);
  if (disco.bavail * disco.bsize < tamanhoBanco * 3) {
    throw new ErroRecriacao('Espaço livre em disco menor que 3 vezes o tamanho do banco atual.');
  }
  await mkdir(execucao.pastaOperacao, { mode: 0o700 });
  await execucao.registrar(
    `Início da recriação do banco ${provisionamento.nome} (${(tamanhoBanco / 1048576).toFixed(1)} MB). Pasta: ${execucao.pastaOperacao}`,
  );
  return configuracao;
}
