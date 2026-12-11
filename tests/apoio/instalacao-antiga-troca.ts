// Ensaio da troca do banco da Produção (spec 000-baseline, US2, T060): estado do ensaio e a instalação antiga
// descartável (esquema de 7b55c93c, 3 usuários sintéticos, configuração do instalador antigo e volume opcional).
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Client, type Pool } from 'pg';
import type { criarAplicacao } from '../../apps/api/dist/aplicacao.js';
import { gerarHashSenha } from '../../apps/api/dist/seguranca/senhas.js';
import { esvaziarBanco } from '../../apps/api/dist/setup/recriar-banco.js';
import { origemTeste } from './ambiente-servico';

export const senhaMigrador = 'MigradorTrocaFicticio!12345';
export const senhaAplicativo = 'AplicativoTrocaFicticio!12345';
export const nomeBanco = 'sisdoc_troca';
export const volumeMb = Number(process.env.SISDOC_ENSAIO_VOLUME_MB ?? 0);
export const USUARIOS = [
  {
    matricula: 'TROCA-ADMIN',
    nome: 'Administrador Fictício da Troca',
    papel: 'admin',
    senha: 'SenhaAdminTrocaFicticia!1',
  },
  {
    matricula: 'TROCA-COORD',
    nome: 'Coordenador Fictício da Troca',
    papel: 'coordenador',
    senha: 'SenhaCoordTrocaFicticia!2',
  },
  {
    matricula: 'TROCA-ANALI',
    nome: 'Analista Fictício da Troca',
    papel: 'analista',
    senha: 'SenhaAnaliTrocaFicticia!3',
  },
] as const;

/** Pastas, portas e processos do ensaio, preenchidos no beforeAll e lidos pelos testes depois dele. */
export type EstadoEnsaio = {
  temporario?: string;
  raiz: string;
  caddyfile: string;
  listaSenhas: string;
  portaBanco: number;
  portaApi: number;
  pararPostgres?: () => Promise<void>;
  administrador?: Client;
  aplicacao: { app: Awaited<ReturnType<typeof criarAplicacao>>; pool: Pool } | null;
};

export async function comoMigrador<T>(estado: EstadoEnsaio, acao: (cliente: Client) => Promise<T>): Promise<T> {
  const cliente = new Client({
    host: '127.0.0.1',
    port: estado.portaBanco,
    database: nomeBanco,
    user: 'troca_migrador',
    password: senhaMigrador,
  });
  await cliente.connect();
  try {
    return await acao(cliente);
  } finally {
    await cliente.end();
  }
}

/** Esquema antigo e os 3 usuários, numa transação, com o banco fechado ao público. */
async function gravarBancoAntigo(estado: EstadoEnsaio): Promise<void> {
  await comoMigrador(estado, async (cliente) => {
    await esvaziarBanco(cliente);
    await cliente.query(`REVOKE ALL ON DATABASE ${nomeBanco} FROM PUBLIC`);
    await cliente.query(`GRANT CONNECT ON DATABASE ${nomeBanco} TO troca_aplicativo`);
    const esquema = (await readFile(path.join(import.meta.dirname, 'esquema-antigo-7b55c93c.sql'), 'utf8')).replace(
      /\r\n/g,
      '\n',
    );
    await cliente.query('BEGIN');
    await cliente.query(esquema.replaceAll('{{PAPEL_APLICATIVO}}', '"troca_aplicativo"'));
    for (const usuario of USUARIOS) {
      await cliente.query(
        `
          INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, $3, $4, $5, false)`,
        [randomUUID(), usuario.matricula, usuario.nome, await gerarHashSenha(usuario.senha), usuario.papel],
      );
    }
    await cliente.query('COMMIT');
  });
}

/** Pastas da raiz, aplicacao.json do instalador antigo e o Caddyfile. */
async function escreverRaizAntiga(estado: EstadoEnsaio): Promise<void> {
  for (const nome of ['config', 'pdf', 'logs', 'backup'])
    await mkdir(path.join(estado.raiz, nome), { recursive: true });
  await writeFile(
    path.join(estado.raiz, 'config', 'aplicacao.json'),
    `${JSON.stringify(
      {
        porta: estado.portaApi,
        banco: {
          host: '127.0.0.1',
          porta: estado.portaBanco,
          nome: nomeBanco,
          usuario: 'troca_aplicativo',
          senha: senhaAplicativo,
        },
        chaves: { cifra: Buffer.alloc(32, 1).toString('base64'), hmac: Buffer.alloc(32, 2).toString('base64') },
        seguranca: { listaSenhas: estado.listaSenhas },
        processos: { mascaras: ['####/####'] },
        proxy: { origemPublica: origemTeste },
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(estado.caddyfile, 'sisdoc.local {\n\treverse_proxy 127.0.0.1:3443\n}\n');
}

/** Banco e raiz como estão na Produção antes da troca: esquema antigo, 3 usuários, configuração do instalador antigo. */
export async function prepararInstalacaoAntiga(estado: EstadoEnsaio): Promise<void> {
  await gravarBancoAntigo(estado);
  if (volumeMb > 0) await preencherVolume(estado, volumeMb);
  await escreverRaizAntiga(estado);
}

/**
 * Volume sintético (SISDOC_ENSAIO_VOLUME_MB) para medir o tempo da troca com um banco do tamanho do real:
 * linhas de 1 KiB de bytes aleatórios (incompressíveis) na tabela da planilha legada do esquema antigo.
 */
async function preencherVolume(estado: EstadoEnsaio, megabytes: number): Promise<void> {
  await comoMigrador(estado, async (cliente) => {
    const lote = randomUUID();
    const usuario = (
      await cliente.query<{ id: string }>("SELECT id FROM seguranca.usuario WHERE papel = 'admin' LIMIT 1")
    ).rows[0].id;
    await cliente.query(
      `
        INSERT INTO legado.planilha_lote (id, origem, hash_arquivo, cabecalhos, linhas, usuario_id)
        VALUES ($1, 'ensaio-sintetico', decode(repeat('ab', 32), 'hex'), '[]'::jsonb, $2, $3)`,
      [lote, megabytes * 1024, usuario],
    );
    for (let inicio = 0; inicio < megabytes * 1024; inicio += 10240) {
      await cliente.query(
        `
          INSERT INTO legado.planilha_linha (id, lote_id, numero, conteudo_cifrado)
          SELECT gen_random_uuid(), $1, n,
                 decode((SELECT string_agg(md5(random()::text || n || i), '') FROM generate_series(1, 64) AS i), 'hex')
            FROM generate_series($2::int + 1, LEAST($2::int + 10240, $3::int)) AS n`,
        [lote, inicio, megabytes * 1024],
      );
    }
  });
}
