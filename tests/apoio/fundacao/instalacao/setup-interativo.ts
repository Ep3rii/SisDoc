import { verify } from 'argon2';
import path from 'node:path';
import { Client, Pool } from 'pg';
import { expect } from 'vitest';
import { transacao } from '../../../../apps/api/dist/banco.js';
import { carregarConfiguracao } from '../../../../apps/api/dist/configuracao.js';
import { contaServicoTeste, origemTeste } from '../../ambiente-servico';
import type { AmbienteFundacao } from '../ambiente';
import { administradorTeste, senhaAdmin, senhaAplicativo, senhaMigrador } from '../constantes';
import { verificarAcl } from '../permissoes';
import { executarInterativo, type Pergunta } from '../processos';

export async function executarSetupInterativo(ambiente: AmbienteFundacao): Promise<void> {
  const { raiz } = ambiente;

  const perguntas = montarPerguntasDoSetup(ambiente);
  // npm run setup compila todos os pacotes antes da primeira pergunta; no runner Windows isso já passa de 30 s.
  const saida = await executarInterativo('npm run setup', perguntas, {}, undefined, 110000);
  expect(saida).not.toContain(senhaMigrador);
  expect(saida).not.toContain(senhaAplicativo);
  expect(saida).not.toContain(senhaAdmin);
  expect(saida).toContain('ainda não está autorizada para uso operacional');
  const arquivoConfig = path.join(raiz, 'config', 'aplicacao.json');
  ambiente.arquivoConfig = arquivoConfig;
  await verificarAcl(raiz);
  const config = await carregarConfiguracao(arquivoConfig);
  expect(config.banco.host).toBe('127.0.0.1');
  expect(config.proxy.origemPublica).toBe(origemTeste);
  expect(config.chaves.cifra).not.toBe(config.chaves.hmac);
  expect(Buffer.from(config.chaves.cifra, 'base64')).toHaveLength(32);
  expect(Buffer.from(config.chaves.hmac, 'base64')).toHaveLength(32);
  await conferirBancoInstalado(config);
}

/** As respostas do npm run setup interativo, na ordem das perguntas. */
function montarPerguntasDoSetup({ opcoes, portaBanco, portaHttps, raiz }: AmbienteFundacao): Pergunta[] {
  return [
    { texto: 'Caminho absoluto da nova raiz [', resposta: raiz },
    { texto: 'Porta HTTP da API em loopback (o proxy encaminha para ela): ', resposta: String(portaHttps) },
    { texto: 'Porta PostgreSQL em loopback: ', resposta: String(portaBanco) },
    { texto: 'Nome do banco vazio: ', resposta: opcoes.banco.nome },
    { texto: 'Papel proprietário do banco (cria o esquema): ', resposta: opcoes.banco.migrador },
    { texto: 'Senha do papel proprietário: ', resposta: senhaMigrador },
    { texto: 'Papel sem privilégios do aplicativo: ', resposta: opcoes.banco.usuario },
    { texto: 'Senha do aplicativo: ', resposta: senhaAplicativo },
    { texto: 'Endereço HTTPS público atendido pelo proxy (ex.: https://sisdoc.local): ', resposta: origemTeste },
    {
      texto:
        process.platform === 'win32'
          ? 'SID da conta Windows de serviço sem privilégios: '
          : 'Usuário do sistema que executará o serviço (sem privilégios): ',
      resposta: contaServicoTeste,
    },
    { texto: 'Caminho absoluto da lista local de senhas comuns: ', resposta: opcoes.listaSenhas },
    { texto: 'Máscaras de processo separadas por vírgula (vazio para não configurar): ', resposta: '####/####' },
    { texto: 'vazio para criar o administrador: ', resposta: '' },
    { texto: 'Matrícula do administrador inicial: ', resposta: administradorTeste.matricula },
    { texto: 'Nome do administrador inicial: ', resposta: administradorTeste.nome },
    { texto: 'Senha inicial do administrador (mínimo 10 caracteres): ', resposta: senhaAdmin },
    { texto: 'Confirme a senha inicial: ', resposta: senhaAdmin },
    { texto: 'Digite CRIAR para confirmar a inicialização do banco vazio e da nova raiz: ', resposta: 'CRIAR' },
  ];
}

/** O aplicativo vê só o administrador inicial, com troca obrigatória, e não apaga usuários nem é superusuário. */
async function conferirBancoInstalado(config: Awaited<ReturnType<typeof carregarConfiguracao>>): Promise<void> {
  const cliente = new Client({
    host: config.banco.host,
    port: config.banco.porta,
    database: config.banco.nome,
    user: config.banco.usuario,
    password: config.banco.senha,
  });
  await cliente.connect();
  const usuarios = await cliente.query<{ senha_hash: string; papel: string; troca_senha_obrigatoria: boolean }>(
    'SELECT senha_hash, papel, troca_senha_obrigatoria FROM seguranca.usuario',
  );
  expect(usuarios.rows).toHaveLength(1);
  expect(usuarios.rows[0].papel).toBe('admin');
  expect(usuarios.rows[0].troca_senha_obrigatoria).toBe(true);
  expect(await verify(usuarios.rows[0].senha_hash, senhaAdmin)).toBe(true);
  const privilegios = await cliente.query<{ pode_apagar: boolean; superusuario: boolean }>(
    `SELECT has_table_privilege(current_user, 'seguranca.usuario', 'DELETE') AS pode_apagar,
              (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superusuario`,
  );
  expect(privilegios.rows[0]).toEqual({ pode_apagar: false, superusuario: false });
  await cliente.end();
}

export async function reverterTransacaoSemCommit(ambiente: AmbienteFundacao): Promise<void> {
  const { opcoes, portaBanco } = ambiente;

  const pool = new Pool({
    host: '127.0.0.1',
    port: portaBanco,
    database: opcoes.banco.nome,
    user: 'sisdoc_migrador',
    password: senhaMigrador,
  });
  try {
    let pidRollback = 0;
    await expect(
      transacao(pool, async (cliente) => {
        pidRollback = (await cliente.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        await cliente.query('CREATE TEMP TABLE verificacao_rollback (id integer)');
        throw new Error('Falha sintética antes do commit.');
      }),
    ).rejects.toThrow('Falha sintética antes do commit.');
    const depoisRollback = await pool.query<{ pid: number; tabela: string | null }>(
      "SELECT pg_backend_pid() AS pid, to_regclass('pg_temp.verificacao_rollback')::text AS tabela",
    );
    expect(depoisRollback.rows[0]).toEqual({ pid: pidRollback, tabela: null });
    let pidCommit = 0;
    await expect(
      transacao(pool, async (cliente) => {
        pidCommit = (await cliente.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        await cliente.query('CREATE TEMP TABLE verificacao_pai (id integer PRIMARY KEY)');
        await cliente.query(`
          CREATE TEMP TABLE verificacao_filho (
            pai integer REFERENCES verificacao_pai(id) DEFERRABLE INITIALLY DEFERRED
          )
        `);
        await cliente.query('INSERT INTO verificacao_filho (pai) VALUES (1)');
      }),
    ).rejects.toThrow('Não foi possível confirmar a transação');
    const depoisCommit = await pool.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    expect(depoisCommit.rows[0].pid).not.toBe(pidCommit);
  } finally {
    await pool.end();
  }
}
