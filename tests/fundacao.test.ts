import { execFile as execFileCallback } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import type { IncomingHttpHeaders } from 'node:http';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import * as pty from '@lydell/node-pty';
import {
  dadosFontePreviaDofSchema,
  detalheServidorSchema,
  paginaAuditoriaSchema,
  paginaBuscaServidoresSchema,
  fichaServidorSchema,
  referenciaServidorSchema,
  paginaCoordenadoresDofSchema,
  paginaConferidosDofSchema,
  paginaEncaminhamentosDofSchema,
  paginaUsuariosSchema,
  paginaRascunhosDofSchema,
  preconferenciaDofSchema,
  previaConferidaDofSchema,
  rascunhoDofSchema,
  resultadoCalculoDofSchema,
  resultadoConferenciaDofSchema,
  resultadoDevolucaoConferidoDofSchema,
  resultadoDevolucaoDofSchema,
  respostaSessaoSchema,
  ultimaDevolucaoDofSchema,
  usuarioAdministrativoSchema,
} from '@sisdoc/contratos';
import { verify } from 'argon2';
import EmbeddedPostgres from 'embedded-postgres';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HealthController } from '../apps/api/dist/infraestrutura/saude.controller.js';
import { transacao } from '../apps/api/dist/banco.js';
import { carregarConfiguracao } from '../apps/api/dist/configuracao.js';
import { CHAVE_BLOQUEIO_FONTE_DOF } from '../apps/api/dist/esquema/constantes.js';
import { ProtetorDados } from '../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../apps/api/dist/seguranca/senhas.js';
import { instalar, type OpcoesInstalacao } from '../apps/api/dist/setup/instalador.js';
import { lerUsuariosDoBanco } from '../apps/api/dist/setup/arquivo-usuarios.js';
import { processarCarga as processarCargaNucleo } from '../apps/api/dist/importacao/carga-nucleo.js';
import { ambientePowerShell } from '../scripts/ambiente-powershell.cjs';
import { validarDestinos } from '../scripts/isolar-testes.cjs';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { inserirFonteSintetica } from './apoio/fonte-sintetica.js';
import { contaServicoTeste, iniciarPostgres, origemTeste, pastaInstalacaoTeste } from './apoio/ambiente-servico';
import { gerarPacoteSintetico } from './apoio/modelo-sintetico';
import { limiteTempo } from './apoio/tempo.js';

const senhaMigrador = 'MigracaoFicticia!12345';
const senhaAplicativo = 'AplicativoFicticio!12345';
const senhaAdmin = 'AdmFict!10';
const senhaAdminNova = 'NovaSenhaFicticia!12345';
const senhaComum = 'SenhaComumFicticia!12345';
const execFile = promisify(execFileCallback);

/** POSIX: config legível pelo grupo do serviço, sem acesso de outros; pdf/backup restritos ao dono. */
async function verificarPermissoesPosix(raiz: string): Promise<void> {
  const modo = async (alvo: string) => (await stat(alvo)).mode & 0o777;
  expect(await modo(raiz)).toBe(0o750);
  expect(await modo(path.join(raiz, 'config'))).toBe(0o750);
  expect(await modo(path.join(raiz, 'config', 'aplicacao.json'))).toBe(0o640);
  expect(await modo(path.join(raiz, 'pdf'))).toBe(0o700);
  expect(await modo(path.join(raiz, 'backup'))).toBe(0o700);
}

async function verificarAcl(raiz: string): Promise<void> {
  if (process.platform !== 'win32') return verificarPermissoesPosix(raiz);
  const literal = raiz.replaceAll("'", "''");
  const script = `
    $ErrorActionPreference = 'Stop'
    function Acessos($caminho) {
      @( (Get-Acl -LiteralPath $caminho).Access | ForEach-Object {
        [PSCustomObject]@{
          Sid = $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
          Direitos = [int64]$_.FileSystemRights
          Tipo = $_.AccessControlType.ToString()
        }
      })
    }
    $config = Acessos (Join-Path '${literal}' 'config\\aplicacao.json')
    $pdf = Acessos (Join-Path '${literal}' 'pdf')
    $backup = Acessos (Join-Path '${literal}' 'backup')
    $amplos = @('S-1-1-0', 'S-1-5-11', 'S-1-5-32-545')
    if (@($config | Where-Object { $_.Tipo -eq 'Allow' -and $amplos -contains $_.Sid }).Count -ne 0) {
      throw 'Configuração acessível por grupos amplos.'
    }
    $proibidos = [int64]([System.Security.AccessControl.FileSystemRights]::Write -bor
      [System.Security.AccessControl.FileSystemRights]::Delete -bor
      [System.Security.AccessControl.FileSystemRights]::ChangePermissions -bor
      [System.Security.AccessControl.FileSystemRights]::TakeOwnership)
    $servico = @($config | Where-Object { $_.Tipo -eq 'Allow' -and $_.Sid -eq '${contaServicoTeste}' })
    if ($servico.Count -eq 0 -or @($servico | Where-Object {
      ($_.Direitos -band [System.Security.AccessControl.FileSystemRights]::ReadData) -eq 0 -or
      ($_.Direitos -band $proibidos) -ne 0
    }).Count -ne 0) {
      throw 'Permissões da conta de serviço na configuração são inválidas.'
    }
    if (@($pdf | Where-Object {
      $_.Tipo -eq 'Allow' -and $_.Sid -eq '${contaServicoTeste}' -and
      ($_.Direitos -band [System.Security.AccessControl.FileSystemRights]::WriteData) -ne 0
    }).Count -eq 0) {
      throw 'Conta de serviço não pode gravar PDFs.'
    }
    if (@($backup | Where-Object { $_.Tipo -eq 'Allow' -and $_.Sid -eq '${contaServicoTeste}' }).Count -ne 0) {
      throw 'Conta de serviço possui acesso indevido a backup.'
    }
  `;
  await execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
    env: ambientePowerShell(),
  });
}

async function portaLivre(): Promise<number> {
  const servidor = net.createServer();
  await new Promise<void>((resolve, reject) => servidor.once('error', reject).listen(0, '127.0.0.1', resolve));
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Porta temporária indisponível.');
  await new Promise<void>((resolve, reject) => servidor.close((erro) => (erro ? reject(erro) : resolve())));
  return endereco.port;
}

function ambiente(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter((entrada): entrada is [string, string] => typeof entrada[1] === 'string'),
  );
}

type Pergunta = { texto: string; resposta: string };

/** Executável e argumentos para rodar um comando no shell do sistema dentro do pty. */
function shell(comando: string): [string, string[]] {
  return process.platform === 'win32'
    ? [process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe', ['/d', '/s', '/c', comando]]
    : ['/bin/sh', ['-c', comando]];
}

async function executarInterativo(
  comando: string,
  perguntas: Pergunta[],
  variaveis: Record<string, string> = {},
  segredos: string[] = [senhaMigrador, senhaAplicativo, senhaAdmin],
  prazoMs = 30000,
): Promise<string> {
  const terminal = pty.spawn(...shell(comando), {
    name: 'xterm-color',
    cols: 240,
    rows: 50,
    cwd: process.cwd(),
    env: { ...ambiente(), ...variaveis },
  });
  return new Promise<string>((resolve, reject) => {
    let texto = '';
    let pendente = '';
    let proxima = 0;
    const sanitizar = () => segredos.reduce((valor, senha) => valor.replaceAll(senha, '[segredo fictício]'), texto);
    const prazo = setTimeout(() => {
      terminal.kill();
      reject(new Error(`O comando interativo excedeu o tempo na pergunta ${proxima + 1}: ${sanitizar().slice(-3000)}`));
    }, prazoMs);
    terminal.onData((dados) => {
      texto += dados;
      pendente += dados;
      while (proxima < perguntas.length) {
        const alvo = perguntas[proxima].texto.trimEnd();
        const indice = pendente.indexOf(alvo);
        if (indice < 0) break;
        pendente = pendente.slice(indice + alvo.length);
        terminal.write(`${perguntas[proxima].resposta}\r`);
        proxima += 1;
      }
    });
    terminal.onExit(({ exitCode }) => {
      clearTimeout(prazo);
      if (exitCode !== 0 || proxima !== perguntas.length) {
        reject(
          new Error(`Comando interativo falhou (${exitCode}, pergunta ${proxima + 1}): ${sanitizar().slice(-3000)}`),
        );
      } else {
        resolve(texto);
      }
    });
  });
}

/** GET direto à API em loopback; o TLS é do proxy e não participa destes testes. */
async function requisitar(
  porta: number,
  _ca: string,
  _nome = '',
  rota = '/api/v1/health',
): Promise<{
  status: number | undefined;
  corpo: string;
  headers: IncomingHttpHeaders;
}> {
  return new Promise((resolve, reject) => {
    const pedido = http.get(
      {
        host: '127.0.0.1',
        port: porta,
        path: rota,
        agent: false,
        timeout: 3000,
      },
      (resposta) => {
        let corpo = '';
        resposta.setEncoding('utf8');
        resposta.on('data', (parte: string) => {
          corpo += parte;
        });
        resposta.once('end', () => resolve({ status: resposta.statusCode, corpo, headers: resposta.headers }));
      },
    );
    pedido.once('timeout', () => pedido.destroy(new Error('Tempo de resposta esgotado.')));
    pedido.once('error', reject);
  });
}

async function requisitarApi(
  porta: number,
  ca: string,
  opcoes: {
    metodo: 'GET' | 'POST' | 'PATCH';
    rota: string;
    corpo?: unknown;
    cookie?: string;
    csrf?: string;
    origem?: string;
    provaFonte?: string;
  },
): Promise<{ status: number | undefined; corpo: string; headers: IncomingHttpHeaders }> {
  const conteudo = opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo);
  return new Promise((resolve, reject) => {
    const pedido = http.request(
      {
        host: '127.0.0.1',
        port: porta,
        path: opcoes.rota,
        method: opcoes.metodo,
        agent: false,
        timeout: 5000,
        headers: {
          Origin: opcoes.origem ?? origemTeste,
          ...(conteudo === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(opcoes.cookie ? { Cookie: opcoes.cookie } : {}),
          ...(opcoes.csrf ? { 'X-CSRF-Token': opcoes.csrf } : {}),
          ...(opcoes.provaFonte === undefined ? {} : { 'X-Sisdoc-Fonte-Dof': opcoes.provaFonte }),
        },
      },
      (resposta) => {
        let corpo = '';
        resposta.setEncoding('utf8');
        resposta.on('data', (parte: string) => {
          corpo += parte;
        });
        resposta.on('end', () => resolve({ status: resposta.statusCode, corpo, headers: resposta.headers }));
        resposta.on('error', reject);
      },
    );
    pedido.once('timeout', () =>
      pedido.destroy(new Error(`Tempo de resposta esgotado em ${opcoes.metodo} ${opcoes.rota.split('?')[0]}.`)),
    );
    pedido.once('error', reject);
    pedido.end(conteudo);
  });
}

async function aguardarResposta(porta: number, ca: string): Promise<void> {
  const limite = Date.now() + 30000;
  while (Date.now() < limite) {
    try {
      if ((await requisitar(porta, ca)).status === 200) return;
    } catch {
      await delay(200);
    }
  }
  throw new Error('O serviço não ficou disponível no prazo.');
}

async function iniciarServico(porta: number, ca: string, arquivoConfig: string): Promise<() => Promise<void>> {
  const terminal = pty.spawn(...shell('npm start'), {
    name: 'xterm-color',
    cols: 200,
    rows: 40,
    cwd: process.cwd(),
    env: { ...ambiente(), SISDOC_CONFIG: arquivoConfig },
  });
  let saiu = false;
  const termino = new Promise<number>((resolve) =>
    terminal.onExit(({ exitCode }) => {
      saiu = true;
      resolve(exitCode);
    }),
  );
  const encerrar = async () => {
    if (!saiu) {
      terminal.write('\u0003');
      await Promise.race([termino, delay(3000)]);
      if (!saiu) terminal.kill();
      await Promise.race([termino, delay(3000)]);
    }
    if (!saiu) throw new Error('O serviço temporário não foi encerrado.');
  };
  try {
    await aguardarResposta(porta, ca);
  } catch (erro) {
    await encerrar();
    throw erro;
  }
  return encerrar;
}

async function rejeitarSql(cliente: Client, sql: string, valores: unknown[], codigo: string): Promise<void> {
  await cliente.query('SAVEPOINT teste_rejeicao');
  try {
    await expect(cliente.query(sql, valores)).rejects.toMatchObject({ code: codigo });
  } finally {
    await cliente.query('ROLLBACK TO SAVEPOINT teste_rejeicao');
    await cliente.query('RELEASE SAVEPOINT teste_rejeicao');
  }
}

/** Pessoa, matrícula e vínculo nº 1 sintéticos no modelo novo (spec 000-baseline). */
async function inserirPessoaEVinculo(cliente: Client): Promise<{ pessoa: string; vinculo: string; matricula: string }> {
  const pessoa = randomUUID();
  const vinculo = randomUUID();
  const matricula = `M${randomBytes(4).toString('hex')}`;
  await cliente.query(
    `INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
     VALUES ($1, $2, $3, 'Pessoa sintética', 'pessoa sintetica', '1980-01-01')`,
    [pessoa, randomBytes(48), randomBytes(32)],
  );
  await cliente.query('INSERT INTO nucleo.matricula (matricula, pessoa_id) VALUES ($1, $2)', [matricula, pessoa]);
  await cliente.query(
    `INSERT INTO nucleo.vinculo (matricula, numero_vinculo, id, pessoa_id, situacao, regime_juridico, data_admissao,
       cargo_codigo, cargo_descricao)
     VALUES ($1, 1, $2, $3, 'ATIVO', 'ESTATUTARIO', '2000-01-01', 'C1', 'CARGO SINTETICO')`,
    [matricula, vinculo, pessoa],
  );
  return { pessoa, vinculo, matricula };
}

async function conferirSqlSintetico(cliente: Client, documentoId: string, usuarioId: string): Promise<string> {
  const conferenciaId = randomUUID();
  await cliente.query(
    `
    INSERT INTO documentos.conferencia_dof
      (id, documento_id, revisao_documento, revisao_pessoa, revisao_vinculo, conferido_por, avisos)
    SELECT $1, d.id, d.revisao + 1, p.revisao_fonte, v.revisao_fonte, $3, ARRAY['regra_provisoria']::text[]
    FROM documentos.documento d JOIN nucleo.pessoa p ON p.id = d.pessoa_id
    JOIN nucleo.vinculo v ON v.id = d.vinculo_id WHERE d.id = $2
  `,
    [conferenciaId, documentoId, usuarioId],
  );
  await cliente.query(
    `
    UPDATE documentos.documento SET status = 'conferido', conferido_por = $2,
      conferido_em = (SELECT conferido_em FROM documentos.conferencia_dof WHERE id = $3),
      atualizado_por = $2, revisao = revisao + 1 WHERE id = $1
  `,
    [documentoId, usuarioId, conferenciaId],
  );
  return conferenciaId;
}

describe('fundação em recursos descartáveis', () => {
  let temporario = '';
  let raiz = '';
  let raizAlternativa = '';
  let postgres: EmbeddedPostgres | undefined;
  let pararPostgres: (() => Promise<void>) | undefined;
  let administradorBanco: Client | undefined;
  let portaBanco = 0;
  let portaHttps = 0;
  let caPem = '';
  let opcoes: OpcoesInstalacao;
  const administradorTeste = { matricula: 'ADMIN-FICTICIO', nome: 'Operador Fictício' };
  let arquivoConfig = '';

  beforeAll(async () => {
    const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
    if (!path.isAbsolute(temporarios) || /[^\x00-\x7f]/.test(temporarios)) {
      throw new Error(
        'Defina SISDOC_TEST_TEMP com um diretório local absoluto ASCII ou com caminho curto 8.3 existente.',
      );
    }
    temporario = await mkdtemp(path.join(temporarios, 'sisdoc-verificacao-'));
    const pastaPublica = await pastaInstalacaoTeste(temporario);
    raiz = path.join(pastaPublica, `SisDocVerificacao-${randomUUID()}`);
    raizAlternativa = path.join(pastaPublica, `SisDocVerificacao-${randomUUID()}`);
    portaBanco = await portaLivre();
    portaHttps = await portaLivre();
    const listaSenhas = path.join(temporario, 'senhas.txt');
    await Promise.all([writeFile(listaSenhas, `${senhaComum}\n`)]);

    const diretorioBanco = path.join(temporario, 'postgres');
    postgres = new EmbeddedPostgres({
      databaseDir: diretorioBanco,
      user: 'postgres',
      password: 'SuperusuarioFicticio!12345',
      port: portaBanco,
      persistent: true,
      authMethod: 'scram-sha-256',
      initdbFlags: ['--encoding=UTF8'],
      postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
      onLog: () => {},
    });
    await postgres.initialise();
    pararPostgres = await iniciarPostgres(postgres, diretorioBanco, portaBanco);
    administradorBanco = postgres.getPgClient();
    await administradorBanco.connect();
    const diretorio = await administradorBanco.query<{ data_directory: string }>('SHOW data_directory');
    expect((await realpath(diretorio.rows[0].data_directory)).toLowerCase()).toBe(
      (await realpath(diretorioBanco)).toLowerCase(),
    );
    const codificacao = await administradorBanco.query<{ server_encoding: string }>('SHOW server_encoding');
    expect(codificacao.rows[0].server_encoding).toBe('UTF8');
    await administradorBanco.query(`CREATE ROLE sisdoc_migrador LOGIN PASSWORD '${senhaMigrador}'`);
    await administradorBanco.query(`CREATE ROLE sisdoc_aplicativo LOGIN PASSWORD '${senhaAplicativo}'`);
    await administradorBanco.query('CREATE DATABASE sisdoc_verificacao OWNER sisdoc_migrador');
    await administradorBanco.query('CREATE DATABASE sisdoc_ocupado OWNER sisdoc_migrador');
    const ocupado = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_ocupado',
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await ocupado.connect();
    await ocupado.query('CREATE TABLE public.preexistente (id integer PRIMARY KEY)');
    await ocupado.query('INSERT INTO public.preexistente VALUES (1)');
    await ocupado.end();
    opcoes = {
      raiz,
      porta: portaHttps,
      banco: {
        porta: portaBanco,
        nome: 'sisdoc_verificacao',
        migrador: 'sisdoc_migrador',
        senhaMigrador,
        usuario: 'sisdoc_aplicativo',
        senha: senhaAplicativo,
      },
      origemPublica: origemTeste,
      contaServico: contaServicoTeste,
      listaSenhas,
      processos: { mascaras: ['####/####'] },
      administrador: { ...administradorTeste, senha: senhaAdmin },
    };
  });

  afterAll(async () => {
    if (administradorBanco) await administradorBanco.end();
    if (pararPostgres) await pararPostgres();
    for (const destino of [raiz, raizAlternativa]) {
      if (destino && path.basename(destino).startsWith('SisDocVerificacao-')) {
        await rm(destino, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    }
    if (temporario && path.basename(temporario).startsWith('sisdoc-verificacao-')) {
      await rm(temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  it('rejeita senhas da lista local e origem pública não HTTPS sem criar a instalação', async () => {
    await expect(
      instalar({
        ...opcoes,
        raiz: raizAlternativa,
        administrador: { ...administradorTeste, senha: senhaComum },
      }),
    ).rejects.toThrow('lista local de senhas comuns');
    for (const origemPublica of ['http://sisdoc.local', 'https://sisdoc.local/caminho', 'sisdoc.local']) {
      await expect(instalar({ ...opcoes, raiz: raizAlternativa, origemPublica })).rejects.toThrow(
        'parâmetros de instalação estão incompletos ou inválidos',
      );
    }
    await expect(realpath(raizAlternativa)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('impede o executor de testes de sobrepor a instalação configurada', async () => {
    const config = path.join(temporario, 'instalacao-ficticia', 'config');
    await mkdir(config, { recursive: true });
    const arquivo = path.join(config, 'aplicacao.json');
    await writeFile(arquivo, '{}');
    expect(() => validarDestinos(process.cwd(), temporario, arquivo)).toThrow(
      'não pode sobrepor a instalação configurada',
    );
  });

  it('reconhece caminhos longos e 8.3 como o mesmo repositório e perfil', async () => {
    const arquivoRepositorio = realpathSync.native(path.join(process.cwd(), 'package.json'));
    await expect(carregarConfiguracao(arquivoRepositorio)).rejects.toThrow('fora do repositório');
    // No Windows o temporário fica no perfil pessoal; nos demais, a pasta pessoal é o próprio HOME.
    const dentroDoPerfil = process.platform === 'win32' ? temporario : os.homedir();
    await expect(
      instalar({
        ...opcoes,
        raiz: path.join(dentroDoPerfil, `instalacao-proibida-${randomUUID()}`),
      }),
    ).rejects.toThrow('externa ao perfil pessoal');
    await expect(
      instalar({
        ...opcoes,
        raiz: raizAlternativa,
        listaSenhas: arquivoRepositorio,
      }),
    ).rejects.toThrow('fora do repositório');
  });

  it('preserva um banco não vazio e não cria a raiz', async () => {
    await expect(
      instalar({
        ...opcoes,
        raiz: raizAlternativa,
        banco: { ...opcoes.banco, nome: 'sisdoc_ocupado' },
      }),
    ).rejects.toThrow('banco escolhido não está vazio');
    await expect(realpath(raizAlternativa)).rejects.toMatchObject({ code: 'ENOENT' });
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_ocupado',
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    const resultado = await cliente.query<{ total: string }>('SELECT count(*) AS total FROM public.preexistente');
    await cliente.end();
    expect(resultado.rows[0].total).toBe('1');
  });

  it('reverte a inicialização se não conseguir aplicar as permissões', async () => {
    await expect(
      instalar({
        ...opcoes,
        raiz: raizAlternativa,
        contaServico: process.platform === 'win32' ? 'S-1-5-999999999999999999999999999' : 'usuario_inexistente_sisdoc',
      }),
    ).rejects.toThrow(process.platform === 'win32' ? 'permissões Windows' : 'usuário de serviço informado');
    await expect(realpath(raizAlternativa)).rejects.toMatchObject({ code: 'ENOENT' });
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_verificacao',
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    const resultado = await cliente.query<{ existe: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'seguranca') AS existe",
    );
    await cliente.end();
    expect(resultado.rows[0].existe).toBe(false);
  });

  it('executa npm run setup de forma interativa, sem exibir senhas', async () => {
    const perguntas: Pergunta[] = [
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
    // npm run setup compila todos os pacotes antes da primeira pergunta; no runner Windows isso já passa de 30 s.
    const saida = await executarInterativo('npm run setup', perguntas, {}, undefined, 110000);
    expect(saida).not.toContain(senhaMigrador);
    expect(saida).not.toContain(senhaAplicativo);
    expect(saida).not.toContain(senhaAdmin);
    expect(saida).toContain('ainda não está autorizada para uso operacional');
    arquivoConfig = path.join(raiz, 'config', 'aplicacao.json');
    await verificarAcl(raiz);
    const config = await carregarConfiguracao(arquivoConfig);
    expect(config.banco.host).toBe('127.0.0.1');
    expect(config.proxy.origemPublica).toBe(origemTeste);
    expect(config.chaves.cifra).not.toBe(config.chaves.hmac);
    expect(Buffer.from(config.chaves.cifra, 'base64')).toHaveLength(32);
    expect(Buffer.from(config.chaves.hmac, 'base64')).toHaveLength(32);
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
  });

  it('reverte erros e descarta a conexão quando o commit não pode ser confirmado', async () => {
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
  });

  it('recusa inicialização em banco sem o esquema do SisDoc', async () => {
    const config = await carregarConfiguracao(arquivoConfig);
    config.banco.nome = 'sisdoc_ocupado';
    const arquivoIncompleto = path.join(temporario, 'configuracao-sem-esquema.json');
    await writeFile(arquivoIncompleto, JSON.stringify(config), 'utf8');
    await expect(
      execFile(process.execPath, [path.join(process.cwd(), 'apps', 'api', 'dist', 'main.js')], {
        env: { ...ambiente(), SISDOC_CONFIG: arquivoIncompleto },
        timeout: 10000,
        windowsHide: true,
      }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining('não contém o esquema do SisDoc; crie-o com npm run setup'),
    });
  });

  it('recusa inicialização quando o papel do aplicativo não acessa o esquema', async () => {
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_ocupado',
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    try {
      await cliente.query(`
        CREATE SCHEMA seguranca;
        CREATE TABLE seguranca.usuario (id uuid PRIMARY KEY);
        GRANT USAGE ON SCHEMA seguranca TO sisdoc_aplicativo;
      `);
      const config = await carregarConfiguracao(arquivoConfig);
      config.banco.nome = 'sisdoc_ocupado';
      const arquivo = path.join(temporario, 'configuracao-sem-privilegio.json');
      await writeFile(arquivo, JSON.stringify(config), 'utf8');
      await expect(
        execFile(process.execPath, [path.join(process.cwd(), 'apps', 'api', 'dist', 'main.js')], {
          env: { ...ambiente(), SISDOC_CONFIG: arquivo },
          timeout: 10000,
          windowsHide: true,
        }),
      ).rejects.toMatchObject({
        stderr: expect.stringContaining('não tem acesso ao esquema do SisDoc'),
      });
    } finally {
      await cliente.query('DROP TABLE seguranca.usuario; DROP SCHEMA seguranca');
      await cliente.end();
    }
  });

  it('mantém schemas privados e restringe escritas da conta do aplicativo', async () => {
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_aplicativo',
      password: senhaAplicativo,
    });
    await cliente.connect();
    try {
      const schemas = await cliente.query<{ nspname: string }>(
        "SELECT nspname FROM pg_namespace WHERE nspname IN ('legado', 'nucleo', 'documentos', 'seguranca', 'importacao') ORDER BY nspname",
      );
      expect(schemas.rows.map((linha) => linha.nspname)).toEqual(['documentos', 'importacao', 'nucleo', 'seguranca']);
      const privilegios = await cliente.query<{
        alterar_usuario: boolean;
        inserir_pessoa: boolean;
        inserir_emissao: boolean;
        inserir_auditoria: boolean;
        alterar_auditoria: boolean;
        apagar_auditoria: boolean;
        publico_le_usuario: boolean;
        publico_usa_nucleo: boolean;
        alterar_matricula: boolean;
        alterar_rascunho: boolean;
        alterar_status: boolean;
        apagar_ajuste: boolean;
        alterar_bloco: boolean;
        apagar_bloco: boolean;
        alterar_versao_bloco: boolean;
        alterar_processo_cifrado: boolean;
        alterar_processo_texto: boolean;
        alterar_pessoa: boolean;
        alterar_vinculo: boolean;
        inserir_conferencia: boolean;
        alterar_conferencia: boolean;
        apagar_conferencia: boolean;
        truncar_conferencia: boolean;
        alterar_devolucao_conferido: boolean;
        apagar_devolucao_conferido: boolean;
        apagar_pessoa: boolean;
        apagar_vinculo: boolean;
      }>(`
        SELECT has_any_column_privilege(current_user, 'seguranca.usuario', 'UPDATE') AS alterar_usuario,
               has_table_privilege(current_user, 'nucleo.pessoa', 'INSERT') AS inserir_pessoa,
               has_table_privilege(current_user, 'documentos.emissao', 'INSERT') AS inserir_emissao,
               has_table_privilege(current_user, 'seguranca.auditoria', 'INSERT') AS inserir_auditoria,
               has_table_privilege(current_user, 'seguranca.auditoria', 'UPDATE') AS alterar_auditoria,
               has_table_privilege(current_user, 'seguranca.auditoria', 'DELETE') AS apagar_auditoria,
               has_column_privilege(current_user, 'seguranca.usuario', 'matricula', 'UPDATE') AS alterar_matricula,
               has_column_privilege(current_user, 'documentos.documento', 'entrada_cifrada', 'UPDATE') AS alterar_rascunho,
               has_column_privilege(current_user, 'documentos.documento', 'status', 'UPDATE') AS alterar_status,
               has_table_privilege(current_user, 'documentos.ajuste_campo', 'DELETE') AS apagar_ajuste,
               has_column_privilege(current_user, 'documentos.documento_bloco', 'texto_final_cifrado', 'UPDATE') AS alterar_bloco,
               has_table_privilege(current_user, 'documentos.documento_bloco', 'DELETE') AS apagar_bloco,
               has_table_privilege(current_user, 'documentos.bloco_versao', 'UPDATE') AS alterar_versao_bloco,
               has_column_privilege(current_user, 'documentos.documento', 'processo_cifrado', 'UPDATE') AS alterar_processo_cifrado,
               has_column_privilege(current_user, 'documentos.documento', 'processo_numero', 'UPDATE') AS alterar_processo_texto,
               has_any_column_privilege(current_user, 'nucleo.pessoa', 'UPDATE') AS alterar_pessoa,
               has_any_column_privilege(current_user, 'nucleo.vinculo', 'UPDATE') AS alterar_vinculo,
               has_column_privilege(current_user, 'documentos.conferencia_dof', 'revisao_pessoa', 'INSERT') AS inserir_conferencia,
               has_any_column_privilege(current_user, 'documentos.conferencia_dof', 'UPDATE') AS alterar_conferencia,
               has_table_privilege(current_user, 'documentos.conferencia_dof', 'DELETE') AS apagar_conferencia,
               has_table_privilege(current_user, 'documentos.conferencia_dof', 'TRUNCATE') AS truncar_conferencia,
               has_any_column_privilege(current_user, 'documentos.devolucao_conferido_dof', 'UPDATE') AS alterar_devolucao_conferido,
               has_table_privilege(current_user, 'documentos.devolucao_conferido_dof', 'DELETE') AS apagar_devolucao_conferido,
               has_table_privilege(current_user, 'nucleo.pessoa', 'DELETE') AS apagar_pessoa,
               has_table_privilege(current_user, 'nucleo.vinculo', 'DELETE') AS apagar_vinculo,
               EXISTS (
                 SELECT 1 FROM aclexplode((SELECT relacl FROM pg_class WHERE oid = 'seguranca.usuario'::regclass))
                 WHERE grantee = 0 AND privilege_type = 'SELECT'
               ) AS publico_le_usuario,
               EXISTS (
                 SELECT 1 FROM aclexplode((SELECT nspacl FROM pg_namespace WHERE nspname = 'nucleo'))
                 WHERE grantee = 0 AND privilege_type = 'USAGE'
               ) AS publico_usa_nucleo
      `);
      // A importação única grava o núcleo e, ao desfazer uma carga, remove o que ela incluiu (000-baseline, R2).
      expect(privilegios.rows[0]).toEqual({
        alterar_usuario: true,
        inserir_pessoa: true,
        inserir_emissao: false,
        inserir_auditoria: true,
        alterar_auditoria: false,
        apagar_auditoria: false,
        publico_le_usuario: false,
        publico_usa_nucleo: false,
        alterar_matricula: false,
        alterar_rascunho: true,
        alterar_status: true,
        apagar_ajuste: false,
        alterar_bloco: true,
        apagar_bloco: false,
        alterar_versao_bloco: false,
        alterar_processo_cifrado: true,
        alterar_processo_texto: false,
        alterar_pessoa: true,
        alterar_vinculo: true,
        inserir_conferencia: true,
        alterar_conferencia: false,
        apagar_conferencia: false,
        truncar_conferencia: false,
        alterar_devolucao_conferido: false,
        apagar_devolucao_conferido: false,
        apagar_pessoa: true,
        apagar_vinculo: true,
      });
      await cliente.query('BEGIN');
      await cliente.query("INSERT INTO seguranca.auditoria (acao, entidade) VALUES ('teste', 'sintetico')");
      await cliente.query("UPDATE seguranca.usuario SET nome = 'Nome sintético atualizado'");
      await rejeitarSql(cliente, "UPDATE seguranca.usuario SET matricula = 'Alteração indevida'", [], '42501');
      await rejeitarSql(cliente, 'DELETE FROM seguranca.usuario', [], '42501');
      await rejeitarSql(cliente, 'DELETE FROM seguranca.auditoria', [], '42501');
      await rejeitarSql(cliente, 'TRUNCATE seguranca.auditoria', [], '42501');
      await cliente.query('ROLLBACK');
    } finally {
      await cliente.end();
    }
  });

  it('valida pessoa, matrícula, vínculo, dependente e históricos do modelo novo', async () => {
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    await cliente.query('BEGIN');
    try {
      const primeiro = await inserirPessoaEVinculo(cliente);
      const segundo = await inserirPessoaEVinculo(cliente);
      // CPF único (pelo HMAC).
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
        SELECT gen_random_uuid(), cpf_cifrado, cpf_hash, 'Pessoa repetida', 'pessoa repetida', data_nascimento
          FROM nucleo.pessoa WHERE id = $1
      `,
        [primeiro.pessoa],
        '23505',
      );
      // Vínculo: chave matrícula + número.
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao,
          cargo_codigo, cargo_descricao)
        VALUES ($1, 1, $2, 'ATIVO', 'ESTATUTARIO', '2000-01-01', 'C1', 'CARGO SINTETICO')
      `,
        [primeiro.matricula, primeiro.pessoa],
        '23505',
      );
      // O vínculo pertence à pessoa da matrícula.
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao,
          cargo_codigo, cargo_descricao)
        VALUES ($1, 2, $2, 'ATIVO', 'ESTATUTARIO', '2000-01-01', 'C1', 'CARGO SINTETICO')
      `,
        [primeiro.matricula, segundo.pessoa],
        '23503',
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao,
          data_desligamento, cargo_codigo, cargo_descricao)
        VALUES ($1, 2, $2, 'ATIVO', 'ESTATUTARIO', '2000-01-02', '2000-01-01', 'C1', 'CARGO SINTETICO')
      `,
        [primeiro.matricula, primeiro.pessoa],
        '23514',
      );
      // Histórico: vínculo existente, tipo da lista, campos de férias só em FERIAS, datas coerentes.
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio)
        VALUES (1, $1, 9, 'FALTA', '2024-01-01')
      `,
        [primeiro.matricula],
        '23503',
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio)
        VALUES (1, $1, 1, 'AFASTAMENTO', '2024-01-01')
      `,
        [primeiro.matricula],
        '23514',
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio, situacao)
        VALUES (1, $1, 1, 'FALTA', '2024-01-01', 'GOZADAS')
      `,
        [primeiro.matricula],
        '23514',
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio, data_fim)
        VALUES (1, $1, 1, 'FALTA', '2024-02-02', '2024-02-01')
      `,
        [primeiro.matricula],
        '23514',
      );
      await cliente.query(
        `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio, data_fim, dias,
          aquisitivo_inicio, aquisitivo_fim, situacao, terco_constitucional)
        VALUES (1, $1, 1, 'FERIAS', '2024-02-01', '2024-03-01', 30, '2023-01-01', '2023-12-31', 'GOZADAS', 'S')
      `,
        [primeiro.matricula],
      );
      await cliente.query(
        `
        INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio, data_fim, dias, portaria)
        VALUES (2, $1, 1, 'INCORPORACAO_PUBLICA', '1990-01-01', '1994-12-31', 1826, '123/2001')
      `,
        [primeiro.matricula],
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.historico_financeiro (id, matricula, numero_vinculo, tipo, data_inicio, valor)
        VALUES (1, $1, 1, 'SALARIO', '2024-01-01', -1)
      `,
        [primeiro.matricula],
        '23514',
      );
      await cliente.query(
        `
        INSERT INTO nucleo.historico_financeiro (id, matricula, numero_vinculo, tipo, data_inicio, valor)
        VALUES (1, $1, 1, 'SALARIO', '2024-01-01', 1234.50)
      `,
        [primeiro.matricula],
      );
      // Dependente: CPF opcional, nunca o do titular, único no titular.
      const hashTitular = (
        await cliente.query<{ cpf_hash: Buffer }>('SELECT cpf_hash FROM nucleo.pessoa WHERE id = $1', [primeiro.pessoa])
      ).rows[0].cpf_hash;
      await cliente.query(
        `
        INSERT INTO nucleo.dependente (pessoa_id, seq, nome_cifrado, parentesco, data_nascimento)
        VALUES ($1, 1, $2, 'FILHO', '2015-01-01')
      `,
        [primeiro.pessoa, randomBytes(40)],
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.dependente (pessoa_id, seq, nome_cifrado, cpf_dependente_cifrado, cpf_dependente_hash, parentesco, data_nascimento)
        VALUES ($1, 2, $2, $2, $3, 'FILHO', '2015-01-01')
      `,
        [primeiro.pessoa, randomBytes(40), hashTitular],
        '23514',
      );
      const hashDependente = randomBytes(32);
      await cliente.query(
        `
        INSERT INTO nucleo.dependente (pessoa_id, seq, nome_cifrado, cpf_dependente_cifrado, cpf_dependente_hash, parentesco, data_nascimento)
        VALUES ($1, 2, $2, $2, $3, 'CONJUGE', '1985-01-01')
      `,
        [primeiro.pessoa, randomBytes(40), hashDependente],
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.dependente (pessoa_id, seq, nome_cifrado, cpf_dependente_cifrado, cpf_dependente_hash, parentesco, data_nascimento)
        VALUES ($1, 3, $2, $2, $3, 'FILHO', '2016-01-01')
      `,
        [primeiro.pessoa, randomBytes(40), hashDependente],
        '23505',
      );
      // Registros de carga são imutáveis.
      const carga = randomUUID();
      await cliente.query(
        "INSERT INTO importacao.carga (id, canal, modo, situacao) VALUES ($1, 'api', 'incremental', 'gravada')",
        [carga],
      );
      await cliente.query(
        `
        INSERT INTO importacao.carga_ocorrencia (carga_id, tabela, posicao, tipo, motivo)
        VALUES ($1, 'vinculo', 3, 'rejeitada', 'Matrícula inexistente.')
      `,
        [carga],
      );
      await rejeitarSql(cliente, 'DELETE FROM importacao.carga_ocorrencia WHERE carga_id = $1', [carga], '55000');
    } finally {
      await cliente.query('ROLLBACK');
      await cliente.end();
    }
  });

  it('persiste CPF cifrado e usa HMAC normalizado para a unicidade', async () => {
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    const protetor = new ProtetorDados({
      cifra: randomBytes(32).toString('base64'),
      hmac: randomBytes(32).toString('base64'),
    });
    const pessoa = randomUUID();
    const cpf = cpfSintetico();
    const contexto = { schema: 'nucleo' as const, tabela: 'pessoa', registroId: pessoa, campo: 'cpf_cifrado' };
    const cifrado = protetor.cifrar(Buffer.from(cpf, 'ascii'), contexto);
    await cliente.connect();
    await cliente.query('BEGIN');
    try {
      await cliente.query(
        `
        INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
        VALUES ($1, $2, $3, 'Pessoa sintética', 'pessoa sintetica', '1980-01-01')
      `,
        [pessoa, cifrado, protetor.hashCpf(cpf)],
      );
      const resultado = await cliente.query<{ cpf_cifrado: Buffer; cpf_hash: Buffer }>(
        'SELECT cpf_cifrado, cpf_hash FROM nucleo.pessoa WHERE cpf_hash = $1',
        [protetor.hashCpf(cpf)],
      );
      expect(resultado.rows).toHaveLength(1);
      expect(resultado.rows[0].cpf_cifrado.includes(Buffer.from(cpf, 'ascii'))).toBe(false);
      expect(protetor.decifrar(resultado.rows[0].cpf_cifrado, contexto).toString('ascii')).toBe(cpf);
      await rejeitarSql(
        cliente,
        `
        INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
        VALUES ($1, $2, $3, 'Outra pessoa sintética', 'outra pessoa sintetica', '1980-01-01')
      `,
        [randomUUID(), randomBytes(48), protetor.hashCpf(cpf)],
        '23505',
      );
    } finally {
      await cliente.query('ROLLBACK');
      await cliente.end();
    }
  });

  it('protege os estados do documento, períodos e registros imutáveis', async () => {
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    await cliente.query('BEGIN');
    try {
      const { pessoa, vinculo } = await inserirPessoaEVinculo(cliente);
      const outra = await inserirPessoaEVinculo(cliente);
      const usuario = randomUUID();
      await cliente.query(
        `
        INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
        VALUES ($1, $2, 'Coordenador sintético', 'hash-sintetico', 'coordenador', false)
      `,
        [usuario, `COORD-TESTE-${usuario}`],
      );
      const regra = randomUUID();
      const templateDof = randomUUID();
      const templateDtc = randomUUID();
      const templateComissionado = randomUUID();
      const dof = randomUUID();
      const dtc = randomUUID();
      const comissionado = randomUUID();
      const conteudo = randomBytes(48);
      await cliente.query(
        `
        INSERT INTO documentos.regra_versao (id, codigo, versao, configuracao, evidencia, vigente_de)
        VALUES ($1, 'regra-sintetica', '1', '{}', 'inferido', '2024-01-01');
      `,
        [regra],
      );
      await cliente.query(
        `
        INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de)
        VALUES ($1, 'DOF', '1', '<p>Modelo sintético</p>', '', '2024-01-01'),
               ($2, 'DTC_INSS', '1', '<p>Modelo sintético</p>', '', '2024-01-01'),
               ($3, 'DTC_COMISSIONADO', '1', '<p>Modelo sintético</p>', '', '2024-01-01')
      `,
        [templateDof, templateDtc, templateComissionado],
      );
      const inserirDocumento = `
        INSERT INTO documentos.documento (
          id, tipo, pessoa_id, vinculo_id, entrada_cifrada, template_versao_id,
          regra_versao_id, criado_por, atualizado_por
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
      `;
      await rejeitarSql(
        cliente,
        inserirDocumento,
        [randomUUID(), 'DOF', pessoa, outra.vinculo, conteudo, templateDof, regra, usuario],
        '23503',
      );
      await rejeitarSql(
        cliente,
        inserirDocumento,
        [randomUUID(), 'DOF', pessoa, vinculo, conteudo, templateDtc, regra, usuario],
        '23503',
      );
      await cliente.query(inserirDocumento, [dof, 'DOF', pessoa, vinculo, conteudo, templateDof, regra, usuario]);
      await cliente.query(inserirDocumento, [dtc, 'DTC_INSS', pessoa, vinculo, conteudo, templateDtc, regra, usuario]);
      await cliente.query(inserirDocumento, [
        comissionado,
        'DTC_COMISSIONADO',
        pessoa,
        vinculo,
        conteudo,
        templateComissionado,
        regra,
        usuario,
      ]);
      await rejeitarSql(
        cliente,
        `
        UPDATE documentos.documento SET status = 'conferido', conferido_por = $2, conferido_em = now() WHERE id = $1
      `,
        [dof, usuario],
        '23514',
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 2, '2020-01-01', '2020-12-31')
      `,
        [dof],
        '23514',
      );
      await cliente.query(
        `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 1, '2020-01-01', '2020-12-31')
      `,
        [dof],
      );
      await cliente.query(
        `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 1, '2000-01-01', '2000-12-31')
      `,
        [dtc],
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 2, '2000-12-31', '2001-12-31')
      `,
        [dtc],
        '23514',
      );
      await cliente.query(
        `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 2, '2001-01-01', '2001-12-31'),
               ($1, 3, '2002-01-01', '2002-12-31'),
               ($1, 4, '2003-01-01', '2003-12-31')
      `,
        [dtc],
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 5, '2004-01-01', '2004-12-31')
      `,
        [dtc],
        '23514',
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO documentos.documento_cargo_comissionado (
          documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio
        ) VALUES ($1, 1, 'Cargo sintético', 'Decreto', 'Publicação', '2020-01-01')
      `,
        [dtc],
        '23514',
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO documentos.documento_cargo_comissionado (
          documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio, decreto_exoneracao
        ) VALUES ($1, 1, 'Cargo sintético', 'Decreto', 'Publicação', '2020-01-01', 'Exoneração')
      `,
        [comissionado],
        '23514',
      );
      await cliente.query(
        `
        INSERT INTO documentos.documento_cargo_comissionado (
          documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio
        ) VALUES ($1, 1, 'Cargo 1', 'Decreto', 'Publicação', '2020-01-01'),
                 ($1, 2, 'Cargo 2', 'Decreto', 'Publicação', '2021-01-01'),
                 ($1, 3, 'Cargo 3', 'Decreto', 'Publicação', '2022-01-01')
      `,
        [comissionado],
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO documentos.documento_cargo_comissionado (
          documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio
        ) VALUES ($1, 4, 'Cargo 4', 'Decreto', 'Publicação', '2023-01-01')
      `,
        [comissionado],
        '23514',
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO documentos.ajuste_campo (documento_id, campo, valor_novo_cifrado, motivo_cifrado, usuario_id)
        VALUES ($1, 'cargo', $2, $3, $4)
      `,
        [dof, conteudo, Buffer.alloc(0), usuario],
        '23514',
      );
      await cliente.query(
        `
        INSERT INTO documentos.ajuste_campo (documento_id, campo, valor_novo_cifrado, motivo_cifrado, usuario_id)
        VALUES ($1, 'cargo', $2, $2, $3)
      `,
        [dof, conteudo, usuario],
      );
      await rejeitarSql(cliente, "UPDATE documentos.documento SET status = 'emitido' WHERE id = $1", [dof], '23514');
      await rejeitarSql(
        cliente,
        `
        UPDATE documentos.documento SET status = 'conferido', conferido_por = $2, conferido_em = now(),
          atualizado_por = $2, revisao = revisao + 1 WHERE id = $1
      `,
        [dof, usuario],
        '23514',
      );
      const primeiraConferencia = await conferirSqlSintetico(cliente, dof, usuario);
      await rejeitarSql(
        cliente,
        'UPDATE documentos.documento SET confirmacao_inicio_cifrada = $2 WHERE id = $1',
        [dof, conteudo],
        '55000',
      );
      await rejeitarSql(
        cliente,
        `
        UPDATE documentos.documento SET status = 'rascunho', conferido_por = NULL, conferido_em = NULL,
          atualizado_por = $2, revisao = revisao + 1 WHERE id = $1
      `,
        [dof, usuario],
        '23514',
      );
      await cliente.query(
        `
        INSERT INTO documentos.devolucao_conferido_dof
          (id, documento_id, conferencia_id, devolvido_por, motivo_cifrado)
        VALUES ($1, $2, $3, $4, $5)
      `,
        [randomUUID(), dof, primeiraConferencia, usuario, conteudo],
      );
      await cliente.query(
        `
        UPDATE documentos.documento SET status = 'rascunho', conferido_por = NULL, conferido_em = NULL,
          atualizado_por = $2, revisao = revisao + 1 WHERE id = $1
      `,
        [dof, usuario],
      );
      await cliente.query('UPDATE documentos.documento SET entrada_cifrada = $2 WHERE id = $1', [dof, conteudo]);
      await conferirSqlSintetico(cliente, dof, usuario);
      await rejeitarSql(
        cliente,
        `
        UPDATE documentos.documento SET entrada_cifrada = $2 WHERE id = $1
      `,
        [dof, randomBytes(48)],
        '55000',
      );
      await rejeitarSql(
        cliente,
        `
        UPDATE documentos.documento_periodo SET fim = '2020-12-30' WHERE documento_id = $1
      `,
        [dof],
        '55000',
      );
      await rejeitarSql(
        cliente,
        `
        INSERT INTO documentos.ajuste_campo (documento_id, campo, valor_novo_cifrado, motivo_cifrado, usuario_id)
        VALUES ($1, 'cargo', $2, $2, $3)
      `,
        [dof, conteudo, usuario],
        '55000',
      );
      await rejeitarSql(cliente, "UPDATE documentos.documento SET status = 'emitido' WHERE id = $1", [dof], '23514');
      const emissao = randomUUID();
      await cliente.query(
        `
        INSERT INTO documentos.emissao (
          id, documento_id, tipo, ano, numero, numero_formatado, chave_idempotencia, snapshot_cifrado, emitido_por
        ) VALUES ($1, $2, 'DOF', 2024, 1, '1/2024', 'idempotencia-sintetica', $3, $4)
      `,
        [emissao, dof, conteudo, usuario],
      );
      await cliente.query("UPDATE documentos.documento SET status = 'emitido' WHERE id = $1", [dof]);
      await rejeitarSql(
        cliente,
        'UPDATE documentos.emissao SET snapshot_cifrado = $2 WHERE id = $1',
        [emissao, randomBytes(48)],
        '55000',
      );
      await rejeitarSql(cliente, 'DELETE FROM documentos.emissao WHERE id = $1', [emissao], '55000');
      await rejeitarSql(cliente, "UPDATE documentos.regra_versao SET versao = '2' WHERE id = $1", [regra], '55000');
      await cliente.query("INSERT INTO seguranca.auditoria (acao, entidade) VALUES ('teste', 'sintetico')");
      await rejeitarSql(cliente, "UPDATE seguranca.auditoria SET acao = 'alterada'", [], '55000');
      await rejeitarSql(cliente, 'DELETE FROM seguranca.auditoria', [], '55000');
      await rejeitarSql(cliente, 'TRUNCATE seguranca.auditoria', [], '55000');
      await cliente.query(
        `
        UPDATE documentos.documento SET status = 'cancelado', cancelado_por = $2, cancelado_em = now(),
          motivo_cancelamento_cifrado = $3 WHERE id = $1
      `,
        [dof, usuario, conteudo],
      );
      await rejeitarSql(cliente, "UPDATE documentos.documento SET status = 'rascunho' WHERE id = $1", [dof], '55000');
      expect(
        (await cliente.query('SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1', [emissao])).rows[0]
          .snapshot_cifrado,
      ).toEqual(conteudo);
    } finally {
      await cliente.query('ROLLBACK');
      await cliente.end();
    }
  });

  // Fatia 3 da 002 (contracts/bloqueio-banco.md; research R3, R4, R14): gatilhos da emissão pelo analista autor,
  // do encaminhamento da DTC, dos cargos protegidos e da devolução por qualquer coordenador, sem o admin (D1).
  // Os gatilhos não dependem do papel do banco; o caminho pelo papel do aplicativo é coberto pelos testes de API.
  describe('gatilhos da fatia 3 (analista emite; DTC encaminhada)', () => {
    type Contexto = {
      cliente: Client;
      pessoa: string;
      vinculo: string;
      regra: string;
      templates: Record<'DOF' | 'DTC_INSS' | 'DTC_COMISSIONADO', string>;
      usuario: (papel: 'analista' | 'coordenador' | 'admin') => Promise<string>;
      documento: (tipo: 'DOF' | 'DTC_INSS' | 'DTC_COMISSIONADO', autor: string) => Promise<string>;
    };

    /** Abre uma transação (sempre desfeita) com fonte, regra, modelos e fábricas de usuário e documento. */
    async function emTransacao(corpo: (contexto: Contexto) => Promise<void>): Promise<void> {
      const cliente = new Client({
        host: '127.0.0.1',
        port: portaBanco,
        database: opcoes.banco.nome,
        user: 'sisdoc_migrador',
        password: senhaMigrador,
      });
      await cliente.connect();
      await cliente.query('BEGIN');
      try {
        const { pessoa, vinculo } = await inserirPessoaEVinculo(cliente);
        const regra = randomUUID();
        await cliente.query(
          `
          INSERT INTO documentos.regra_versao (id, codigo, versao, configuracao, evidencia, vigente_de)
          VALUES ($1, $2, '1', '{}', 'inferido', '2024-01-01')
        `,
          [regra, `regra-fatia3-${regra}`],
        );
        const templates = { DOF: randomUUID(), DTC_INSS: randomUUID(), DTC_COMISSIONADO: randomUUID() };
        for (const [tipo, id] of Object.entries(templates)) {
          await cliente.query(
            `
            INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de)
            VALUES ($1, $2, $3, '<p>Modelo sintético</p>', '', '2024-01-01')
          `,
            [id, tipo, `fatia3-${id}`],
          );
        }
        const usuario = async (papel: 'analista' | 'coordenador' | 'admin') => {
          const id = randomUUID();
          await cliente.query(
            `
            INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
            VALUES ($1, $2, $3, 'hash-sintetico', $4, false)
          `,
            [id, `F3-${id}`, `Usuário sintético ${papel}`, papel],
          );
          return id;
        };
        const documento = async (tipo: 'DOF' | 'DTC_INSS' | 'DTC_COMISSIONADO', autor: string) => {
          const id = randomUUID();
          await cliente.query(
            `
            INSERT INTO documentos.documento (
              id, tipo, pessoa_id, vinculo_id, entrada_cifrada, template_versao_id, regra_versao_id, criado_por, atualizado_por
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
          `,
            [id, tipo, pessoa, vinculo, randomBytes(48), templates[tipo], regra, autor],
          );
          await cliente.query(
            `
            INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
            VALUES ($1, 1, '2020-01-01', '2020-12-31')
          `,
            [id],
          );
          return id;
        };
        await corpo({ cliente, pessoa, vinculo, regra, templates, usuario, documento });
      } finally {
        await cliente.query('ROLLBACK');
        await cliente.end();
      }
    }

    /** Conferência sintética da DTC (evento + transição), como a API grava. */
    async function conferirDtcSintetico(cliente: Client, documentoId: string, usuarioId: string): Promise<string> {
      const conferenciaId = randomUUID();
      await cliente.query(
        `
        INSERT INTO documentos.conferencia_dtc
          (id, documento_id, revisao_documento, revisao_pessoa, revisao_vinculo, conferido_por, avisos)
        SELECT $1, d.id, d.revisao + 1, p.revisao_fonte, v.revisao_fonte, $3, ARRAY[]::text[]
        FROM documentos.documento d JOIN nucleo.pessoa p ON p.id = d.pessoa_id
        JOIN nucleo.vinculo v ON v.id = d.vinculo_id WHERE d.id = $2
      `,
        [conferenciaId, documentoId, usuarioId],
      );
      await cliente.query(
        `
        UPDATE documentos.documento SET status = 'conferido', conferido_por = $2,
          conferido_em = (SELECT conferido_em FROM documentos.conferencia_dtc WHERE id = $3),
          atualizado_por = $2, revisao = revisao + 1 WHERE id = $1
      `,
        [documentoId, usuarioId, conferenciaId],
      );
      return conferenciaId;
    }

    it('emissão: o banco aceita o analista autor e recusa o analista não autor e o admin (23514)', async () => {
      await emTransacao(async ({ cliente, regra, templates, usuario, documento }) => {
        const analista = await usuario('analista');
        const outroAnalista = await usuario('analista');
        const coordenador = await usuario('coordenador');
        const admin = await usuario('admin');
        const aprovacao = randomUUID();
        await cliente.query(
          `
          INSERT INTO documentos.aprovacao_modelo (id, tipo, regra_versao_id, template_versao_id, aprovado_por, referencia_decisao)
          VALUES ($1, 'DOF', $2, $3, 'Aprovador sintético', 'Decisão sintética')
        `,
          [aprovacao, regra, templates.DOF],
        );
        let numero = 0;
        /** Documento conferido com a emissão gravada pelo emitente informado; devolve o id da emissão. */
        const emitida = async (autor: string, conferente: string, emitente: string) => {
          const id = await documento('DOF', autor);
          await conferirSqlSintetico(cliente, id, conferente);
          const emissao = randomUUID();
          numero += 1;
          await cliente.query(
            `
            INSERT INTO documentos.emissao (
              id, documento_id, tipo, ano, numero, numero_formatado, chave_idempotencia, snapshot_cifrado, emitido_por
            ) VALUES ($1, $2, 'DOF', 2099, $3, $4, $5, $6, $7)
          `,
            [emissao, id, numero, `${numero}/2099`, `fatia3-${emissao}`, randomBytes(48), emitente],
          );
          return emissao;
        };
        const vincular =
          "INSERT INTO documentos.emissao_aprovacao (emissao_id, aprovacao_id, tipo) VALUES ($1, $2, 'DOF')";
        // Analista autor que conferiu e emite o próprio documento: aceito (B1).
        await cliente.query(vincular, [await emitida(analista, analista, analista), aprovacao]);
        // Analista que não é o autor: recusado, mesmo com o documento conferido por um coordenador.
        await rejeitarSql(
          cliente,
          vincular,
          [await emitida(coordenador, coordenador, outroAnalista), aprovacao],
          '23514',
        );
        // Admin (D1): recusado.
        await rejeitarSql(cliente, vincular, [await emitida(coordenador, coordenador, admin), aprovacao], '23514');
        // Coordenador continua aceito.
        const doCoordenador = await emitida(analista, analista, coordenador);
        await cliente.query(vincular, [doCoordenador, aprovacao]);
        // Emissões antigas não são revalidadas: a trigger só roda no INSERT.
        const eventos = await cliente.query<{ evento: string }>(`
          SELECT event_manipulation AS evento FROM information_schema.triggers
          WHERE event_object_schema = 'documentos' AND event_object_table = 'emissao_aprovacao'
            AND trigger_name = 'emissao_aprovacao_valida'
        `);
        expect(eventos.rows.map((linha) => linha.evento)).toEqual(['INSERT']);
        await cliente.query('UPDATE seguranca.usuario SET ativo = false WHERE id = $1', [coordenador]);
        expect(
          (await cliente.query('SELECT 1 FROM documentos.emissao_aprovacao WHERE emissao_id = $1', [doCoordenador]))
            .rowCount,
        ).toBe(1);
      });
    });

    it('encaminhamento: o banco aceita a DTC, recusa documento sem tipo e o admin, e protege os cargos', async () => {
      await emTransacao(async ({ cliente, usuario, documento }) => {
        const analista = await usuario('analista');
        const coordenador = await usuario('coordenador');
        const admin = await usuario('admin');
        const encaminhar = `
          INSERT INTO documentos.encaminhamento_dof (id, documento_id, encaminhado_por, destinatario_id)
          VALUES ($1, $2, $3, $4)
        `;
        const dtc = await documento('DTC_COMISSIONADO', analista);
        const inserirCargo = `
          INSERT INTO documentos.documento_cargo_comissionado (
            documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio
          ) VALUES ($1, $2, 'Cargo sintético', 'Decreto', 'Publicação', '2020-01-01')
        `;
        await cliente.query(inserirCargo, [dtc, 1]);
        // Documento inexistente (sem tipo): recusado.
        await rejeitarSql(cliente, encaminhar, [randomUUID(), randomUUID(), analista, coordenador], '23514');
        // Admin não encaminha documento de outro autor.
        await rejeitarSql(cliente, encaminhar, [randomUUID(), dtc, admin, coordenador], '23514');
        // DTC em rascunho, pelo autor, a um coordenador ativo: aceita (B2).
        const encaminhamento = randomUUID();
        await cliente.query(encaminhar, [encaminhamento, dtc, analista, coordenador]);
        // Com o encaminhamento aberto, os cargos ficam protegidos (trigger cargo_encaminhado).
        await rejeitarSql(cliente, inserirCargo, [dtc, 2], '55000');
        await rejeitarSql(
          cliente,
          "UPDATE documentos.documento_cargo_comissionado SET cargo = 'Cargo alterado' WHERE documento_id = $1",
          [dtc],
          '55000',
        );
        await rejeitarSql(
          cliente,
          'DELETE FROM documentos.documento_cargo_comissionado WHERE documento_id = $1',
          [dtc],
          '55000',
        );
        // Admin não encerra o encaminhamento.
        const encerrar = `
          UPDATE documentos.encaminhamento_dof SET recolhido_por = $2, recolhido_em = now(), motivo_cifrado = $3 WHERE id = $1
        `;
        await rejeitarSql(cliente, encerrar, [encaminhamento, admin, randomBytes(16)], '55000');
        // O destinatário devolve; depois disso os cargos voltam a ser editáveis.
        await cliente.query(encerrar, [encaminhamento, coordenador, randomBytes(16)]);
        await cliente.query(inserirCargo, [dtc, 2]);
        // A DOF continua aceita.
        const dof = await documento('DOF', analista);
        await cliente.query(encaminhar, [randomUUID(), dof, analista, coordenador]);
      });
    });

    it('conferência e devolução: qualquer coordenador devolve a DOF conferida e o admin é recusado', async () => {
      await emTransacao(async ({ cliente, usuario, documento }) => {
        const analista = await usuario('analista');
        const coordenador = await usuario('coordenador');
        const admin = await usuario('admin');
        // DOF conferida pelo próprio autor analista, sem encaminhamento: qualquer coordenador ativo devolve (R14).
        const dof = await documento('DOF', analista);
        const conferencia = await conferirSqlSintetico(cliente, dof, analista);
        const devolverDof = `
          INSERT INTO documentos.devolucao_conferido_dof (id, documento_id, conferencia_id, devolvido_por, motivo_cifrado)
          VALUES ($1, $2, $3, $4, $5)
        `;
        await rejeitarSql(cliente, devolverDof, [randomUUID(), dof, conferencia, admin, randomBytes(16)], '23514');
        await cliente.query(devolverDof, [randomUUID(), dof, conferencia, coordenador, randomBytes(16)]);
        // Admin não confere DOF nem DTC.
        const outraDof = await documento('DOF', analista);
        await rejeitarSql(
          cliente,
          `
          INSERT INTO documentos.conferencia_dof
            (id, documento_id, revisao_documento, revisao_pessoa, revisao_vinculo, conferido_por, avisos)
          SELECT $1, d.id, d.revisao + 1, p.revisao_fonte, v.revisao_fonte, $3, ARRAY[]::text[]
          FROM documentos.documento d JOIN nucleo.pessoa p ON p.id = d.pessoa_id
          JOIN nucleo.vinculo v ON v.id = d.vinculo_id WHERE d.id = $2
        `,
          [randomUUID(), outraDof, admin],
          '23514',
        );
        const dtc = await documento('DTC_INSS', analista);
        await rejeitarSql(
          cliente,
          `
          INSERT INTO documentos.conferencia_dtc
            (id, documento_id, revisao_documento, revisao_pessoa, revisao_vinculo, conferido_por, avisos)
          SELECT $1, d.id, d.revisao + 1, p.revisao_fonte, v.revisao_fonte, $3, ARRAY[]::text[]
          FROM documentos.documento d JOIN nucleo.pessoa p ON p.id = d.pessoa_id
          JOIN nucleo.vinculo v ON v.id = d.vinculo_id WHERE d.id = $2
        `,
          [randomUUID(), dtc, admin],
          '23514',
        );
        // Admin não devolve DTC conferida; o coordenador devolve.
        const conferenciaDtc = await conferirDtcSintetico(cliente, dtc, coordenador);
        const devolverDtc = `
          INSERT INTO documentos.devolucao_conferido_dtc (id, documento_id, conferencia_id, devolvido_por, motivo_cifrado)
          VALUES ($1, $2, $3, $4, $5)
        `;
        await rejeitarSql(cliente, devolverDtc, [randomUUID(), dtc, conferenciaDtc, admin, randomBytes(16)], '23514');
        await cliente.query(devolverDtc, [randomUUID(), dtc, conferenciaDtc, coordenador, randomBytes(16)]);
      });
    });
  });

  it('impede períodos sobrepostos em transações concorrentes', async () => {
    const parametros = {
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    };
    const preparador = new Client(parametros);
    const primeiro = new Client(parametros);
    const segundo = new Client(parametros);
    await Promise.all([preparador.connect(), primeiro.connect(), segundo.connect()]);
    try {
      const { pessoa, vinculo } = await inserirPessoaEVinculo(preparador);
      const usuario = (await preparador.query<{ id: string }>('SELECT id FROM seguranca.usuario LIMIT 1')).rows[0].id;
      const regra = randomUUID();
      const template = randomUUID();
      const documento = randomUUID();
      await preparador.query(
        `
        INSERT INTO documentos.regra_versao (id, codigo, versao, configuracao, evidencia, vigente_de)
        VALUES ($1, $2, '1', '{}', 'inferido', '2024-01-01')
      `,
        [regra, `regra-${regra}`],
      );
      await preparador.query(
        `
        INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de)
        VALUES ($1, 'DTC_INSS', $2, '<p>Modelo sintético</p>', '', '2024-01-01')
      `,
        [template, `versao-${template}`],
      );
      await preparador.query(
        `
        INSERT INTO documentos.documento (
          id, tipo, pessoa_id, vinculo_id, entrada_cifrada, template_versao_id, regra_versao_id, criado_por, atualizado_por
        ) VALUES ($1, 'DTC_INSS', $2, $3, $4, $5, $6, $7, $7)
      `,
        [documento, pessoa, vinculo, randomBytes(48), template, regra, usuario],
      );
      await Promise.all([primeiro.query('BEGIN'), segundo.query('BEGIN')]);
      await primeiro.query(
        `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 1, '2000-01-01', '2000-12-31')
      `,
        [documento],
      );
      let terminou = false;
      const concorrente = segundo
        .query(
          `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 2, '2000-12-31', '2001-12-31')
      `,
          [documento],
        )
        .then(
          () => {
            terminou = true;
            return undefined;
          },
          (erro: unknown) => {
            terminou = true;
            return erro;
          },
        );
      await delay(200);
      expect(terminou).toBe(false);
      await primeiro.query('COMMIT');
      expect(await concorrente).toMatchObject({ code: '23514' });
    } finally {
      await Promise.all([primeiro.query('ROLLBACK'), segundo.query('ROLLBACK')]);
      await Promise.all([preparador.end(), primeiro.end(), segundo.end()]);
    }
  });

  it('inicia npm start em HTTP loopback para o proxy, com health e página inicial', async () => {
    const encerrar = await iniciarServico(portaHttps, caPem, arquivoConfig);
    try {
      const health = await requisitar(portaHttps, caPem);
      expect(health.status).toBe(200);
      expect(JSON.parse(health.corpo)).toEqual({ status: 'ok' });
      expect(health.headers['cache-control']).toBe('no-store');
      expect(health.headers['content-security-policy']).toContain("default-src 'self'");
      expect(health.headers['strict-transport-security']).toContain('max-age=');
      const pagina = await requisitar(portaHttps, caPem, '', '/');
      expect(pagina.status).toBe(200);
      expect(pagina.corpo).toContain('<title>SisDoc</title>');
      expect((await requisitar(portaHttps, caPem, '', '/api/v1/servidores')).status).toBe(401);
    } finally {
      await encerrar();
    }
  });

  it('autentica por HTTPS, exige CSRF e revoga a sessão ao trocar a senha ou sair', async () => {
    const encerrar = await iniciarServico(portaHttps, caPem, arquivoConfig);
    const formatoSessao = z.object({
      csrf: z.string(),
      usuario: z.object({ id: z.uuid(), matricula: z.string(), papel: z.string(), trocaSenhaObrigatoria: z.boolean() }),
    });
    try {
      const semSessao = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/auth/me' });
      expect(semSessao.status).toBe(401);
      expect(semSessao.headers['content-type']).toContain('application/problem+json');
      const origemInvalida = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        origem: 'https://outro.local',
        corpo: { matricula: administradorTeste.matricula, senha: senhaAdmin },
      });
      expect(origemInvalida.status).toBe(403);
      const inexistente = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        corpo: { matricula: 'INEXISTENTE-SINTETICA', senha: senhaAdmin },
      });
      const incorreta = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        corpo: { matricula: administradorTeste.matricula, senha: 'SenhaErradaFicticia!12345' },
      });
      expect(inexistente.status).toBe(401);
      expect(incorreta.status).toBe(401);
      expect(inexistente.corpo).toBe(incorreta.corpo);
      const login = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        corpo: { matricula: administradorTeste.matricula, senha: senhaAdmin },
      });
      expect(login.status).toBe(200);
      const dados = formatoSessao.parse(JSON.parse(login.corpo));
      expect(dados.usuario.trocaSenhaObrigatoria).toBe(true);
      expect(login.corpo).not.toContain(senhaAdmin);
      const cookieCompleto = login.headers['set-cookie']?.[0];
      if (!cookieCompleto) throw new Error('Cookie de sessão ausente.');
      expect(cookieCompleto).toContain('Path=/; HttpOnly; Secure; SameSite=Lax');
      expect(cookieCompleto).not.toContain('Domain=');
      const cookie = cookieCompleto.split(';')[0];
      const token = cookie.slice(cookie.indexOf('=') + 1);
      expect(login.corpo).not.toContain(token);
      const cliente = new Client({
        host: '127.0.0.1',
        port: portaBanco,
        database: opcoes.banco.nome,
        user: 'sisdoc_migrador',
        password: senhaMigrador,
      });
      await cliente.connect();
      try {
        const sessao = await cliente.query<{ id_hash: Buffer; duracao: number }>(
          'SELECT id_hash, extract(epoch FROM expira_em - criada_em)::integer AS duracao FROM seguranca.sessao WHERE usuario_id = $1',
          [dados.usuario.id],
        );
        expect(sessao.rows[0].id_hash).toEqual(createHash('sha256').update(Buffer.from(token, 'base64url')).digest());
        expect(sessao.rows[0].id_hash).not.toEqual(Buffer.from(token, 'base64url'));
        expect(sessao.rows[0].duracao).toBe(8 * 60 * 60);
      } finally {
        await cliente.end();
      }
      const me = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/auth/me', cookie });
      expect(me.status).toBe(200);
      expect(formatoSessao.parse(JSON.parse(me.corpo)).csrf).toBe(dados.csrf);
      expect(
        (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/admin/usuarios', cookie })).status,
      ).toBe(403);
      const semCsrf = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/trocar-senha',
        cookie,
        corpo: { senhaAtual: senhaAdmin, senhaNova: senhaAdminNova },
      });
      expect(semCsrf.status).toBe(403);
      const outraOrigem = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/trocar-senha',
        cookie,
        csrf: dados.csrf,
        origem: 'https://outro.local',
        corpo: { senhaAtual: senhaAdmin, senhaNova: senhaAdminNova },
      });
      expect(outraOrigem.status).toBe(403);
      const senhaComumResposta = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/trocar-senha',
        cookie,
        csrf: dados.csrf,
        corpo: { senhaAtual: senhaAdmin, senhaNova: senhaComum },
      });
      expect(senhaComumResposta.status).toBe(400);
      expect(senhaComumResposta.corpo).toContain('lista local de senhas comuns');
      const mesmaSenha = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/trocar-senha',
        cookie,
        csrf: dados.csrf,
        corpo: { senhaAtual: senhaAdmin, senhaNova: senhaAdmin },
      });
      expect(mesmaSenha.status).toBe(400);
      const troca = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/trocar-senha',
        cookie,
        csrf: dados.csrf,
        corpo: { senhaAtual: senhaAdmin, senhaNova: senhaAdminNova },
      });
      expect(troca.status).toBe(200);
      expect(troca.headers['set-cookie']?.[0]).toContain('Max-Age=0');
      expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/auth/me', cookie })).status).toBe(
        401,
      );
      const novoLogin = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        corpo: { matricula: administradorTeste.matricula, senha: senhaAdminNova },
      });
      expect(novoLogin.status).toBe(200);
      const novaSessao = formatoSessao.parse(JSON.parse(novoLogin.corpo));
      expect(novaSessao.usuario.trocaSenhaObrigatoria).toBe(false);
      const novoCookie = novoLogin.headers['set-cookie']?.[0].split(';')[0];
      if (!novoCookie) throw new Error('Novo cookie ausente.');
      expect(novoCookie).not.toBe(cookie);
      const rotacao = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        cookie: novoCookie,
        corpo: { matricula: administradorTeste.matricula, senha: senhaAdminNova },
      });
      expect(rotacao.status).toBe(200);
      const sessaoRotacionada = formatoSessao.parse(JSON.parse(rotacao.corpo));
      const cookieRotacionado = rotacao.headers['set-cookie']?.[0].split(';')[0];
      if (!cookieRotacionado) throw new Error('Cookie rotacionado ausente.');
      expect(cookieRotacionado).not.toBe(novoCookie);
      expect(
        (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/auth/me', cookie: novoCookie })).status,
      ).toBe(401);
      expect(
        (
          await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/logout',
            cookie: cookieRotacionado,
            csrf: 'invalido',
          })
        ).status,
      ).toBe(403);
      const logout = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/logout',
        cookie: cookieRotacionado,
        csrf: sessaoRotacionada.csrf,
      });
      expect(logout.status).toBe(200);
      expect(
        (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/auth/me', cookie: cookieRotacionado }))
          .status,
      ).toBe(401);
    } finally {
      await encerrar();
    }
  });

  it('administra usuários com perfis isolados, auditoria, expiração e proteção do último admin', async () => {
    const encerrar = await iniciarServico(portaHttps, caPem, arquivoConfig);
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    const senhaInicial = 'SenhaInicialSintetica!12345';
    const senhaAlterada = 'SenhaAlteradaSintetica!12345';
    const senhaRedefinida = 'SenhaRedefinidaSintetica!12345';
    type SessaoTeste = { cookie: string; csrf: string; usuario: z.infer<typeof respostaSessaoSchema>['usuario'] };
    const entrar = async (matricula: string, senha: string): Promise<SessaoTeste> => {
      const resposta = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        corpo: { matricula, senha },
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      const dados = respostaSessaoSchema.parse(JSON.parse(resposta.corpo));
      const cookie = resposta.headers['set-cookie']?.[0].split(';')[0];
      if (!cookie) throw new Error('Cookie de sessão ausente.');
      return { cookie, ...dados };
    };
    const chamada = (sessao: SessaoTeste, metodo: 'GET' | 'POST' | 'PATCH', rota: string, corpo?: unknown) =>
      requisitarApi(portaHttps, caPem, { metodo, rota, corpo, cookie: sessao.cookie, csrf: sessao.csrf });
    const criar = async (sessao: SessaoTeste, matricula: string, papel: string) => {
      const resposta = await chamada(sessao, 'POST', '/api/v1/admin/usuarios', {
        matricula,
        nome: `Usuário sintético ${matricula}`,
        papel,
        senha: senhaInicial,
      });
      expect(resposta.status, resposta.corpo).toBe(201);
      expect(resposta.corpo).not.toContain(senhaInicial);
      return usuarioAdministrativoSchema.parse(JSON.parse(resposta.corpo));
    };
    const completarTroca = async (matricula: string): Promise<SessaoTeste> => {
      const primeira = await entrar(matricula, senhaInicial);
      expect(primeira.usuario.trocaSenhaObrigatoria).toBe(true);
      const troca = await chamada(primeira, 'POST', '/api/v1/auth/trocar-senha', {
        senhaAtual: senhaInicial,
        senhaNova: senhaAlterada,
      });
      expect(troca.status, troca.corpo).toBe(200);
      return entrar(matricula, senhaAlterada);
    };
    const hashCookie = (sessao: SessaoTeste) =>
      createHash('sha256')
        .update(Buffer.from(sessao.cookie.slice(sessao.cookie.indexOf('=') + 1), 'base64url'))
        .digest();
    try {
      const admin = await entrar(administradorTeste.matricula, senhaAdminNova);
      expect((await chamada(admin, 'GET', '/api/v1/admin/usuarios?limite=51')).status).toBe(400);
      expect((await chamada(admin, 'GET', '/api/v1/admin/usuarios?cursor=invalido')).status).toBe(400);
      expect(
        (await chamada(admin, 'PATCH', `/api/v1/admin/usuarios/${admin.usuario.id}`, { ativo: false })).status,
      ).toBe(409);
      expect(
        (await chamada(admin, 'PATCH', `/api/v1/admin/usuarios/${admin.usuario.id}`, { papel: 'analista' })).status,
      ).toBe(409);
      const analista = await criar(admin, 'ANALISTA-SINTETICO', 'analista');
      await criar(admin, 'COORDENADOR-SINTETICO', 'coordenador');
      const perfilRemovido = await chamada(admin, 'POST', '/api/v1/admin/usuarios', {
        matricula: 'PERFIL-REMOVIDO-SINTETICO',
        nome: 'Perfil removido sintético',
        papel: 'secretario_adjunto',
        senha: senhaInicial,
      });
      expect(perfilRemovido.status, perfilRemovido.corpo).toBe(400);
      const duplicado = await chamada(admin, 'POST', '/api/v1/admin/usuarios', {
        matricula: ' analista-sintetico ',
        nome: 'Outro sintético',
        papel: 'analista',
        senha: senhaInicial,
      });
      expect(duplicado.status, duplicado.corpo).toBe(409);
      expect(
        (
          await chamada(admin, 'POST', '/api/v1/admin/usuarios', {
            matricula: 'SENHA-COMUM',
            nome: 'Usuário sintético',
            papel: 'analista',
            senha: senhaComum,
          })
        ).status,
      ).toBe(400);

      const ids = new Set<string>();
      let cursor: string | null = null;
      do {
        const consulta: string = `/api/v1/admin/usuarios?limite=2${cursor ? `&cursor=${cursor}` : ''}`;
        const resposta = await chamada(admin, 'GET', consulta);
        expect(resposta.status, resposta.corpo).toBe(200);
        const pagina = paginaUsuariosSchema.parse(JSON.parse(resposta.corpo));
        expect(pagina.itens.length).toBeLessThanOrEqual(2);
        for (const usuario of pagina.itens) {
          expect(ids.has(usuario.id)).toBe(false);
          ids.add(usuario.id);
        }
        cursor = pagina.proximoCursor;
      } while (cursor);
      // Admin inicial, analista e coordenador; o perfil removido (decisão 030) é recusado acima.
      expect(ids.size).toBe(3);
      expect(ids.has(analista.id)).toBe(true);

      const sessaoAnalista = await completarTroca('ANALISTA-SINTETICO');
      const sessaoCoordenador = await completarTroca('COORDENADOR-SINTETICO');
      // O perfil secretário adjunto deixou de existir (decisão 030); só os perfis ativos são verificados.
      for (const sessao of [sessaoAnalista, sessaoCoordenador]) {
        expect((await chamada(sessao, 'GET', '/api/v1/admin/usuarios')).status).toBe(403);
        expect(
          (
            await chamada(sessao, 'POST', '/api/v1/admin/usuarios', {
              matricula: 'NEGADO-SINTETICO',
              nome: 'Usuário sintético',
              papel: 'admin',
              senha: senhaInicial,
            })
          ).status,
        ).toBe(403);
      }
      for (const sessao of [sessaoAnalista, sessaoCoordenador]) {
        expect((await chamada(sessao, 'GET', '/api/v1/admin/auditoria')).status).toBe(403);
      }
      for (const sessao of [admin]) {
        const resposta = await chamada(sessao, 'GET', '/api/v1/admin/auditoria?limite=2');
        expect(resposta.status, resposta.corpo).toBe(200);
        const pagina = paginaAuditoriaSchema.parse(JSON.parse(resposta.corpo));
        expect(pagina.itens).toHaveLength(2);
        expect(pagina.proximoCursor).not.toBeNull();
        const seguinte = await chamada(
          sessao,
          'GET',
          `/api/v1/admin/auditoria?limite=2&cursor=${pagina.proximoCursor}`,
        );
        const proximaPagina = paginaAuditoriaSchema.parse(JSON.parse(seguinte.corpo));
        expect(proximaPagina.itens.every((evento) => !pagina.itens.some((primeiro) => primeiro.id === evento.id))).toBe(
          true,
        );
      }
      const consultaAuditoria = await chamada(admin, 'GET', '/api/v1/admin/auditoria?limite=50');
      const registros = paginaAuditoriaSchema.parse(JSON.parse(consultaAuditoria.corpo));
      expect(
        registros.itens.some((evento) => evento.acao === 'usuario_criado' && evento.entidadeId === analista.id),
      ).toBe(true);
      const reset = await chamada(admin, 'POST', `/api/v1/admin/usuarios/${analista.id}/redefinir-senha`, {
        senha: senhaRedefinida,
      });
      expect(reset.status, reset.corpo).toBe(200);
      expect((await chamada(sessaoAnalista, 'GET', '/api/v1/auth/me')).status).toBe(401);
      const aposReset = await entrar('ANALISTA-SINTETICO', senhaRedefinida);
      expect(aposReset.usuario.trocaSenhaObrigatoria).toBe(true);
      const atualizado = await chamada(admin, 'PATCH', `/api/v1/admin/usuarios/${analista.id}`, {
        nome: 'Analista sintético atualizado',
        papel: 'coordenador',
        email: 'sintetico@example.invalid',
      });
      expect(atualizado.status, atualizado.corpo).toBe(200);
      expect(usuarioAdministrativoSchema.parse(JSON.parse(atualizado.corpo)).papel).toBe('coordenador');
      expect((await chamada(aposReset, 'GET', '/api/v1/auth/me')).status).toBe(401);
      const aposAtualizar = await entrar('ANALISTA-SINTETICO', senhaRedefinida);
      expect(aposAtualizar.usuario.papel).toBe('coordenador');
      await cliente.query("UPDATE seguranca.sessao SET ultimo_uso = now() - interval '31 minutes' WHERE id_hash = $1", [
        hashCookie(aposAtualizar),
      ]);
      expect((await chamada(aposAtualizar, 'GET', '/api/v1/auth/me')).status).toBe(401);
      const outraSessao = await entrar('ANALISTA-SINTETICO', senhaRedefinida);
      await cliente.query(
        `
        UPDATE seguranca.sessao SET criada_em = now() - interval '9 hours', expira_em = now() - interval '1 minute'
        WHERE id_hash = $1
      `,
        [hashCookie(outraSessao)],
      );
      expect((await chamada(outraSessao, 'GET', '/api/v1/auth/me')).status).toBe(401);

      const bloqueado = await criar(admin, 'BLOQUEIO-SINTETICO', 'analista');
      const falhas = await Promise.all(
        Array.from({ length: 5 }, () =>
          requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/login',
            corpo: { matricula: 'BLOQUEIO-SINTETICO', senha: 'SenhaErradaFicticia!12345' },
          }),
        ),
      );
      expect(falhas.every((resposta) => resposta.status === 401)).toBe(true);
      const estadoBloqueio = await cliente.query<{ tentativas_falhas: number; bloqueado: boolean }>(
        `
        SELECT tentativas_falhas, bloqueado_ate > now() AS bloqueado FROM seguranca.usuario WHERE id = $1
      `,
        [bloqueado.id],
      );
      expect(estadoBloqueio.rows[0]).toEqual({ tentativas_falhas: 5, bloqueado: true });
      expect(
        (
          await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/login',
            corpo: { matricula: 'BLOQUEIO-SINTETICO', senha: senhaInicial },
          })
        ).status,
      ).toBe(401);
      await cliente.query("UPDATE seguranca.usuario SET bloqueado_ate = now() - interval '1 second' WHERE id = $1", [
        bloqueado.id,
      ]);
      await cliente.query(`
        UPDATE seguranca.limite_login SET bloqueado_ate = now() - interval '1 second'
        WHERE escopo = 'matricula' AND bloqueado_ate IS NOT NULL
      `);
      expect((await entrar('BLOQUEIO-SINTETICO', senhaInicial)).usuario.id).toBe(bloqueado.id);

      await cliente.query(
        "UPDATE seguranca.limite_login SET falhas = 0, bloqueado_ate = NULL, janela_inicio = now() WHERE escopo = 'ip'",
      );
      const falhasIp = await Promise.all(
        Array.from({ length: 20 }, (_, indice) =>
          requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/login',
            corpo: { matricula: `IP-INVALIDO-SINTETICO-${indice}`, senha: senhaInicial },
          }),
        ),
      );
      expect(falhasIp.every((resposta) => resposta.status === 401)).toBe(true);
      const estadoIp = await cliente.query<{ falhas: number; bloqueado: boolean }>(
        "SELECT falhas, bloqueado_ate > now() AS bloqueado FROM seguranca.limite_login WHERE escopo = 'ip'",
      );
      expect(estadoIp.rows).toEqual([{ falhas: 20, bloqueado: true }]);
      expect(
        (
          await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/login',
            corpo: { matricula: administradorTeste.matricula, senha: senhaAdminNova },
          })
        ).status,
      ).toBe(401);
      await cliente.query(
        "UPDATE seguranca.limite_login SET falhas = 0, bloqueado_ate = NULL, janela_inicio = now() WHERE escopo = 'ip'",
      );

      const saidaCli = await executarInterativo(
        'npm run usuario -- criar',
        [
          { texto: 'Matrícula do administrador: ', resposta: administradorTeste.matricula },
          { texto: 'Senha do administrador: ', resposta: senhaAdminNova },
          { texto: 'Matrícula do novo usuário: ', resposta: 'USUARIO-CLI-SINTETICO' },
          { texto: 'Nome do novo usuário: ', resposta: 'Usuário de linha de comando sintético' },
          { texto: 'E-mail do novo usuário (opcional): ', resposta: '' },
          { texto: 'Perfil (analista, coordenador ou admin): ', resposta: 'analista' },
          { texto: 'Senha inicial do novo usuário: ', resposta: senhaInicial },
          { texto: 'Confirme a senha inicial: ', resposta: senhaInicial },
          { texto: 'Digite CRIAR para confirmar: ', resposta: 'CRIAR' },
        ],
        { SISDOC_CONFIG: arquivoConfig },
        [senhaAdminNova, senhaInicial],
      );
      expect(saidaCli).toContain('Usuário criado.');
      expect(saidaCli).not.toContain(senhaAdminNova);
      expect(saidaCli).not.toContain(senhaInicial);
      const usuarioCli = await cliente.query<{ senha_hash: string; papel: string; troca_senha_obrigatoria: boolean }>(
        "SELECT senha_hash, papel, troca_senha_obrigatoria FROM seguranca.usuario WHERE matricula = 'USUARIO-CLI-SINTETICO'",
      );
      expect(usuarioCli.rows).toHaveLength(1);
      expect(usuarioCli.rows[0].papel).toBe('analista');
      expect(usuarioCli.rows[0].troca_senha_obrigatoria).toBe(true);
      expect(await verify(usuarioCli.rows[0].senha_hash, senhaInicial)).toBe(true);

      const semLista = await carregarConfiguracao(arquivoConfig);
      delete semLista.seguranca;
      semLista.porta = await portaLivre();
      const arquivoSemLista = path.join(temporario, 'configuracao-sem-lista.json');
      await writeFile(arquivoSemLista, JSON.stringify(semLista), 'utf8');
      const encerrarSemLista = await iniciarServico(semLista.porta, caPem, arquivoSemLista);
      try {
        const loginSemLista = await requisitarApi(semLista.porta, caPem, {
          metodo: 'POST',
          rota: '/api/v1/auth/login',
          corpo: { matricula: administradorTeste.matricula, senha: senhaAdminNova },
        });
        expect(loginSemLista.status).toBe(200);
        const dadosSemLista = respostaSessaoSchema.parse(JSON.parse(loginSemLista.corpo));
        const cookieSemLista = loginSemLista.headers['set-cookie']?.[0].split(';')[0];
        if (!cookieSemLista) throw new Error('Cookie da configuração sem lista ausente.');
        const falhaLista = await requisitarApi(semLista.porta, caPem, {
          metodo: 'POST',
          rota: '/api/v1/admin/usuarios',
          cookie: cookieSemLista,
          csrf: dadosSemLista.csrf,
          corpo: {
            matricula: 'SEM-LISTA-SINTETICO',
            nome: 'Usuário sintético',
            papel: 'analista',
            senha: senhaInicial,
          },
        });
        expect(falhaLista.status).toBe(503);
        expect(falhaLista.corpo).toContain('Configure a lista local de senhas comuns');
        expect(
          (
            await requisitarApi(semLista.porta, caPem, {
              metodo: 'GET',
              rota: '/api/v1/auth/me',
              cookie: cookieSemLista,
            })
          ).status,
        ).toBe(200);
      } finally {
        await encerrarSemLista();
      }

      const credencialInvalida = await criar(admin, 'HASH-INVALIDO-SINTETICO', 'analista');
      await cliente.query("UPDATE seguranca.usuario SET senha_hash = 'hash-ficticio-invalido' WHERE id = $1", [
        credencialInvalida.id,
      ]);
      const erroHash = await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/auth/login',
        corpo: { matricula: 'HASH-INVALIDO-SINTETICO', senha: senhaInicial },
      });
      expect(erroHash.status).toBe(503);
      expect(erroHash.corpo).toContain('Não foi possível verificar a credencial');
      await cliente.query('REVOKE SELECT ON seguranca.usuario FROM sisdoc_aplicativo');
      try {
        const falhaBanco = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/auth/login',
          corpo: { matricula: administradorTeste.matricula, senha: senhaAdminNova },
        });
        expect(falhaBanco.status).toBe(500);
        expect(falhaBanco.corpo).not.toContain(senhaAdminNova);
      } finally {
        await cliente.query('GRANT SELECT ON seguranca.usuario TO sisdoc_aplicativo');
      }

      const adminNovo = await criar(admin, 'ADMIN-SECUNDARIO-SINTETICO', 'admin');
      const sessaoAdminNovo = await completarTroca('ADMIN-SECUNDARIO-SINTETICO');
      const respostas = await Promise.all([
        chamada(admin, 'PATCH', `/api/v1/admin/usuarios/${admin.usuario.id}`, { ativo: false }),
        chamada(sessaoAdminNovo, 'PATCH', `/api/v1/admin/usuarios/${adminNovo.id}`, { ativo: false }),
      ]);
      expect(respostas.map((resposta) => resposta.status).sort()).toEqual([200, 409]);
      const administradores = await cliente.query<{ total: string }>(
        "SELECT count(*) AS total FROM seguranca.usuario WHERE papel = 'admin' AND ativo",
      );
      expect(administradores.rows[0].total).toBe('1');
      const eventos = await cliente.query<{ acao: string; registro: unknown }>(
        'SELECT acao, row_to_json(a) AS registro FROM seguranca.auditoria a ORDER BY id',
      );
      const acoes = eventos.rows.map((evento) => evento.acao);
      for (const acao of [
        'login',
        'logout',
        'troca_senha',
        'usuario_criado',
        'usuario_atualizado',
        'senha_redefinida',
        'acesso_negado',
        'auditoria_consultada',
      ]) {
        expect(acoes).toContain(acao);
      }
      const auditoria = JSON.stringify(eventos.rows);
      for (const segredo of [
        senhaAdmin,
        senhaAdminNova,
        senhaInicial,
        senhaAlterada,
        senhaRedefinida,
        admin.cookie,
        admin.csrf,
      ]) {
        expect(auditoria).not.toContain(segredo);
      }
    } finally {
      await cliente.end();
      await encerrar();
    }
  });

  it('busca por CPF, matrícula e nome, lista matrículas e vínculos e consulta históricos em menos de um segundo', async () => {
    const config = await carregarConfiguracao(arquivoConfig);
    const protetor = new ProtetorDados(config.chaves);
    // ~35 mil pessoas fictícias; a cada 7, segunda matrícula; a cada 5, matrícula com dois vínculos.
    const volume = gerarPacoteSintetico({ pessoas: 35_000, inicio: 2_000_000, historicosPorVinculo: 0 });
    const alvo = gerarPacoteSintetico({ pessoas: 1, inicio: 35, historicosPorVinculo: 3 });
    alvo.matricula[1] = { ...alvo.matricula[1], matricula_2: 'ALT-35' };
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    const senhaBusca = 'SenhaBuscaSintetica!12345';
    const hashSenha = await gerarHashSenha(senhaBusca);
    const perfis = ['analista', 'coordenador', 'admin'] as const;
    try {
      for (const pacote of [volume, alvo]) {
        await cliente.query('BEGIN');
        const carga = await processarCargaNucleo(
          cliente,
          protetor,
          {
            pessoa: pacote.pessoa.map((dado, i) => ({ posicao: i + 2, dado })),
            matricula: pacote.matricula.map((dado, i) => ({ posicao: i + 2, dado })),
            vinculo: pacote.vinculo.map((dado, i) => ({ posicao: i + 2, dado })),
            dependente: pacote.dependente.map((dado, i) => ({ posicao: i + 2, dado })),
            historico_funcional: pacote.historico_funcional.map((dado, i) => ({ posicao: i + 2, dado })),
            historico_financeiro: pacote.historico_financeiro.map((dado, i) => ({ posicao: i + 2, dado })),
          },
          {
            canal: 'arquivo',
            modo: 'incremental',
            gravar: true,
            hashPacote: 'e'.repeat(64),
            usuarioId: (
              await cliente.query<{ id: string }>(
                "SELECT id::text FROM seguranca.usuario WHERE papel = 'admin' ORDER BY criado_em LIMIT 1",
              )
            ).rows[0].id,
            tabelas: ['pessoa', 'matricula', 'vinculo', 'dependente', 'historico_funcional', 'historico_financeiro'],
            ocorrenciasLeitura: [],
          },
        ).catch(async (erro: unknown) => {
          await cliente.query('ROLLBACK');
          throw erro;
        });
        expect(carga.relatorio.ocorrencias).toEqual([]);
        await cliente.query('COMMIT');
      }
      for (const papel of perfis) {
        await cliente.query(
          `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, 'Operador de busca sintético', $3, $4, false)`,
          [randomUUID(), `BUSCA-${papel.toUpperCase()}-SINTETICA`, hashSenha, papel],
        );
      }
      expect(
        (await cliente.query<{ total: number }>('SELECT count(*)::int AS total FROM nucleo.pessoa')).rows[0].total,
      ).toBeGreaterThanOrEqual(35_001);
      const pessoaAlvo = alvo.pessoa[0];
      const [matriculaA, matriculaB] = alvo.matricula.map((m) => m.matricula);
      const vinculosAlvo = alvo.vinculo.map((v) => `${v.matricula}/${v.numero_vinculo}`);
      expect(alvo.matricula).toHaveLength(2);
      expect(vinculosAlvo).toHaveLength(4);
      const encerrar = await iniciarServico(portaHttps, caPem, arquivoConfig);
      try {
        const sessoes = new Map<string, { cookie: string; csrf: string }>();
        for (const papel of perfis) {
          const login = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/login',
            corpo: { matricula: `BUSCA-${papel.toUpperCase()}-SINTETICA`, senha: senhaBusca },
          });
          expect(login.status, login.corpo).toBe(200);
          const cookie = login.headers['set-cookie']?.[0].split(';')[0];
          if (!cookie) throw new Error('Cookie da busca sintética ausente.');
          sessoes.set(papel, { cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf });
        }
        const analista = sessoes.get('analista');
        if (!analista) throw new Error('Sessão sintética ausente.');
        expect(
          (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/servidores?q=pessoa&tipo=nome' }))
            .status,
        ).toBe(401);
        const duracoes = { nome: 0, cpf: 0, matricula: 0 };
        const consultar = async (q: string, tipo: 'nome' | 'cpf' | 'matricula') => {
          const inicio = performance.now();
          const resposta = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `/api/v1/servidores?tipo=${tipo}&q=${encodeURIComponent(q)}`,
            cookie: analista.cookie,
          });
          const duracao = performance.now() - inicio;
          duracoes[tipo] = Math.max(duracoes[tipo], duracao);
          expect(resposta.status, resposta.corpo).toBe(200);
          expect(duracao, `${tipo}: ${duracao.toFixed(1)} ms`).toBeLessThan(limiteTempo(1000));
          return paginaBuscaServidoresSchema.parse(JSON.parse(resposta.corpo));
        };
        for (let repeticao = 0; repeticao < 3; repeticao += 1) {
          // Pelo CPF: todas as matrículas da pessoa, uma linha por vínculo, em ordem de matrícula e número.
          const porCpf = await consultar(pessoaAlvo.cpf, 'cpf');
          expect(porCpf.itens.map((item) => `${item.matricula}/${item.numeroVinculo}`)).toEqual(
            [...vinculosAlvo].sort(),
          );
          expect(new Set(porCpf.itens.map((item) => item.matricula))).toEqual(new Set([matriculaA, matriculaB]));
          // Pela matrícula: só os vínculos daquela matrícula; matrícula 2 também encontra.
          const porMatricula = await consultar(matriculaA, 'matricula');
          expect(
            porMatricula.itens.every(
              (item) => item.matricula === matriculaA && item.pessoaId === porCpf.itens[0].pessoaId,
            ),
          ).toBe(true);
          expect((await consultar('ALT-35', 'matricula')).itens.every((item) => item.matricula === matriculaB)).toBe(
            true,
          );
          expect(
            (await consultar(pessoaAlvo.nome, 'nome')).itens.some((item) => item.pessoaId === porCpf.itens[0].pessoaId),
          ).toBe(true);
          // A busca nunca devolve o CPF completo: só a máscara ***.ddd.ddd-** (D8; o CPF completo fica na ficha).
          const mascaraAlvo = `***.${pessoaAlvo.cpf.slice(3, 6)}.${pessoaAlvo.cpf.slice(6, 9)}-**`;
          for (const resposta of [porCpf, porMatricula]) {
            for (const item of resposta.itens) {
              expect(item.cpfMascarado).toBe(mascaraAlvo);
              expect(item).not.toHaveProperty('cpf');
            }
          }
        }
        const brutoComTermo = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/servidores?tipo=cpf&q=${pessoaAlvo.cpf}`,
          cookie: analista.cookie,
        });
        expect(brutoComTermo.status).toBe(200);
        expect(brutoComTermo.corpo).not.toContain(pessoaAlvo.cpf);
        expect(brutoComTermo.corpo).not.toContain('"cpf"');
        const cpfMascarado = `${pessoaAlvo.cpf.slice(0, 3)}.${pessoaAlvo.cpf.slice(3, 6)}.${pessoaAlvo.cpf.slice(6, 9)}-${pessoaAlvo.cpf.slice(9)}`;
        expect((await consultar(cpfMascarado, 'cpf')).itens).toHaveLength(4);
        for (const rota of [
          '/api/v1/servidores?q=ab&tipo=nome',
          '/api/v1/servidores?q=%00abc&tipo=nome',
          '/api/v1/servidores?q=00000000000&tipo=cpf',
          '/api/v1/servidores?q=nome&tipo=nome&limite=51',
          '/api/v1/servidores?q=nome&tipo=nome&cursor=invalido',
          '/api/v1/servidores?q=nome&tipo=nome&outro=1',
          '/api/v1/servidores/invalido',
        ]) {
          expect(
            (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: analista.cookie })).status,
          ).toBe(400);
        }
        expect((await consultar('%__', 'nome')).itens).toHaveLength(0);
        const vinculoAleatorio = randomUUID();
        // Sem termo não há lista de pessoas (FR-005, SC-005): 400 com a mensagem própria e sem `itens`,
        // inclusive com paginação; sem sessão, 401 antes da validação.
        for (const query of [
          '',
          '?limite=50',
          `?cursor=${vinculoAleatorio}`,
          `?limite=50&cursor=${vinculoAleatorio}`,
        ]) {
          const semTermo = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `/api/v1/servidores${query}`,
            cookie: analista.cookie,
          });
          expect(semTermo.status, `${query}: ${semTermo.corpo}`).toBe(400);
          const corpo = JSON.parse(semTermo.corpo) as Record<string, unknown>;
          expect(corpo).not.toHaveProperty('itens');
          expect(JSON.stringify(corpo)).toContain('Informe o termo de busca.');
          expect(
            (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: `/api/v1/servidores${query}` })).status,
          ).toBe(401);
        }
        // Paginação com termo: ordem estável por matrícula e número, sem repetição entre páginas.
        const listar = async (query: string) =>
          paginaBuscaServidoresSchema.parse(
            JSON.parse(
              (
                await requisitarApi(portaHttps, caPem, {
                  metodo: 'GET',
                  rota: `/api/v1/servidores?tipo=nome&q=${encodeURIComponent('PESSOA FICTICIA')}${query}`,
                  cookie: analista.cookie,
                })
              ).corpo,
            ),
          );
        const primeira = await listar('&limite=50');
        expect(primeira.itens).toHaveLength(50);
        const segunda = await listar(`&limite=50&cursor=${primeira.proximoCursor}`);
        const chaves = [...primeira.itens, ...segunda.itens].map(
          (item) => [item.matricula, item.numeroVinculo] as const,
        );
        expect(new Set(chaves.map(([m, n]) => `${m}/${n}`)).size).toBe(100);
        const ordenadas = [...chaves].sort(([ma, na], [mb, nb]) => (ma < mb ? -1 : ma > mb ? 1 : na - nb));
        expect(chaves).toEqual(ordenadas);

        const pessoaId = (await consultar(pessoaAlvo.cpf, 'cpf')).itens[0].pessoaId;
        for (const papel of perfis) {
          const sessao = sessoes.get(papel);
          if (!sessao) throw new Error('Sessão funcional sintética ausente.');
          const detalhe = detalheServidorSchema.parse(
            JSON.parse(
              (
                await requisitarApi(portaHttps, caPem, {
                  metodo: 'GET',
                  rota: `/api/v1/servidores/${pessoaId}`,
                  cookie: sessao.cookie,
                })
              ).corpo,
            ),
          );
          expect(detalhe.pessoa.cpf).toBe(pessoaAlvo.cpf);
          expect(
            detalhe.matriculas.map((m) => [m.matricula, m.matricula2, m.vinculos.map((v) => v.numeroVinculo)]),
          ).toEqual(
            [
              [matriculaA, null, [1, 2]],
              [matriculaB, 'ALT-35', [1, 2]],
            ].sort(),
          );
          const ficha = fichaServidorSchema.parse(
            JSON.parse(
              (
                await requisitarApi(portaHttps, caPem, {
                  metodo: 'GET',
                  rota: `/api/v1/servidores/${pessoaId}/ficha`,
                  cookie: sessao.cookie,
                })
              ).corpo,
            ),
          );
          expect(ficha.totalVinculos).toBe(4);
          expect(ficha.totalHistoricoFuncional).toBe(alvo.historico_funcional.length);
          expect(ficha.dependentes.map((d) => [d.nome, d.cpf, d.parentesco])).toEqual(
            alvo.dependente.map((d) => [d.nome, d.cpf_dependente, d.parentesco]),
          );
        }
        const vinculoId = detalheServidorSchema.parse(
          JSON.parse(
            (
              await requisitarApi(portaHttps, caPem, {
                metodo: 'GET',
                rota: `/api/v1/servidores/${pessoaId}`,
                cookie: analista.cookie,
              })
            ).corpo,
          ),
        ).matriculas[0].vinculos[0].id;
        const referencia = async (query: string) => {
          const resposta = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `/api/v1/servidores/${pessoaId}/referencias?vinculoId=${vinculoId}&${query}`,
            cookie: analista.cookie,
          });
          expect(resposta.status, resposta.corpo).toBe(200);
          return referenciaServidorSchema.parse(JSON.parse(resposta.corpo));
        };
        const funcional = await referencia('tipo=historico_funcional&limite=2');
        expect(funcional.cadastro).toMatchObject({
          cpf: pessoaAlvo.cpf,
          matricula: matriculaA,
          numeroVinculo: 1,
          nomeMae: pessoaAlvo.nome_mae,
        });
        const doVinculo = alvo.historico_funcional.filter((h) => h.matricula === matriculaA && h.numero_vinculo === 1);
        expect(funcional.registros.map((r) => r.id)).toEqual(doVinculo.slice(0, 2).map((h) => String(h.id)));
        const resto = await referencia(`tipo=historico_funcional&limite=2&cursor=${funcional.proximoCursor}`);
        expect([...funcional.registros, ...resto.registros].map((r) => r.campos.data_inicio)).toEqual(
          doVinculo.map((h) => h.data_inicio),
        );
        expect(
          (await referencia('tipo=historico_funcional&tipoRegistro=FERIAS&limite=50')).registros.every(
            (r) => r.campos.tipo === 'FERIAS',
          ),
        ).toBe(true);
        const financeiro = await referencia('tipo=historico_financeiro&limite=50');
        expect(financeiro.registros.map((r) => r.campos.valor)).toEqual(
          alvo.historico_financeiro
            .filter((h) => h.matricula === matriculaA && h.numero_vinculo === 1)
            .map((h) => h.valor),
        );
        const dependentes = await referencia('tipo=dependentes&limite=50');
        expect(dependentes.registros.map((r) => r.campos.nome)).toEqual(alvo.dependente.map((d) => d.nome));
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: `/api/v1/servidores/${randomUUID()}/referencias?vinculoId=${vinculoId}`,
              cookie: analista.cookie,
            })
          ).status,
        ).toBe(404);
        // Não há mais edição local do cadastro (R7).
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: `/api/v1/servidores/${pessoaId}`,
              corpo: {},
              cookie: sessoes.get('admin')?.cookie,
              csrf: sessoes.get('admin')?.csrf,
            })
          ).status,
        ).toBe(404);
        const auditoria = await cliente.query<{ acao: string; pessoa_id: string | null; detalhes: unknown }>(`
          SELECT acao, pessoa_id, detalhes FROM seguranca.auditoria
          WHERE acao IN ('servidores_pesquisados', 'servidor_consultado', 'ficha_servidor_consultada', 'referencias_consultadas')`);
        expect(auditoria.rows.some((evento) => evento.acao === 'servidores_pesquisados')).toBe(true);
        expect(
          auditoria.rows.some((evento) => evento.acao === 'servidor_consultado' && evento.pessoa_id === pessoaId),
        ).toBe(true);
        expect(
          auditoria.rows.some((evento) => evento.acao === 'referencias_consultadas' && evento.pessoa_id === pessoaId),
        ).toBe(true);
        expect(JSON.stringify(auditoria.rows)).not.toContain(pessoaAlvo.cpf);
        process.stdout.write(
          `Busca sintética HTTPS, máximos em ms: nome=${duracoes.nome.toFixed(1)}, CPF=${duracoes.cpf.toFixed(1)}, ` +
            `matrícula=${duracoes.matricula.toFixed(1)}.\n`,
        );
      } finally {
        await encerrar();
      }
    } finally {
      await cliente.end();
    }
  }, 600_000);

  it('calcula DOF autorizada com mais de 41 anos sem alterar a fonte ou criar emissão', async () => {
    const config = await carregarConfiguracao(arquivoConfig);
    const protetor = new ProtetorDados(config.chaves);
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    const cpf = cpfSintetico(900000001);
    let pessoaId = '';
    let vinculoId = '';
    const senha = 'CalculoFicticio!12345';
    const hashSenha = await gerarHashSenha(senha);
    const perfis = ['analista', 'coordenador', 'admin'] as const;
    try {
      ({ pessoaId, vinculoId } = await inserirFonteSintetica(cliente, protetor, {
        nome: 'Pessoa DOF fictícia',
        cpf,
        matricula: 'DOF-1',
        nomeMae: null,
        nomePai: null,
        referencia: null,
        orgao: null,
      }));
      for (const papel of perfis) {
        await cliente.query(
          `
          INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, 'Operador DOF fictício', $3, $4, false)
        `,
          [randomUUID(), `CALCULO-${papel.toUpperCase()}-FICTICIO`, hashSenha, papel],
        );
      }
      const estadoAntes = await cliente.query(
        `
        SELECT (SELECT count(*) FROM documentos.documento) AS documentos,
               (SELECT count(*) FROM documentos.emissao) AS emissoes,
               (SELECT count(*) FROM nucleo.historico_funcional h JOIN nucleo.vinculo v USING (matricula, numero_vinculo)
                 WHERE v.id = $1) AS historicos,
               (SELECT to_char(data_admissao, 'YYYY-MM-DD') FROM nucleo.vinculo WHERE id = $1) AS admissao
      `,
        [vinculoId],
      );
      const encerrar = await iniciarServico(portaHttps, caPem, arquivoConfig);
      try {
        const sessoes = new Map<string, { cookie: string; csrf: string }>();
        for (const papel of perfis) {
          const login = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/login',
            corpo: { matricula: `CALCULO-${papel.toUpperCase()}-FICTICIO`, senha },
          });
          expect(login.status, login.corpo).toBe(200);
          const sessao = respostaSessaoSchema.parse(JSON.parse(login.corpo));
          const cookie = login.headers['set-cookie']?.[0].split(';')[0];
          if (!cookie) throw new Error('Cookie de cálculo sintético ausente.');
          sessoes.set(papel, { cookie, csrf: sessao.csrf });
        }
        const anos = Array.from({ length: 45 }, (_, indice) => ({
          ano: 1980 + indice,
          abrangencia: 'intervalo_declarado',
          faltas: indice === 1 ? 1 : 0,
          ts: 0,
          pf: 0,
          ip: 0,
          outros: 0,
          pb: 0,
          pv: 0,
          licencaPremio: 0,
        }));
        const entrada = { pessoaId, vinculoId, inicio: '1980-01-01', fim: '2024-12-31', anos, confirmacaoDados: true };
        const analista = sessoes.get('analista');
        const admin = sessoes.get('admin');
        if (!analista || !admin) throw new Error('Sessões de cálculo sintético ausentes.');
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: '/api/v1/calculos',
              corpo: entrada,
            })
          ).status,
        ).toBe(401);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: '/api/v1/calculos',
              corpo: entrada,
              cookie: analista.cookie,
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: '/api/v1/calculos',
              corpo: entrada,
              ...admin,
            })
          ).status,
        ).toBe(200);
        for (const papel of ['analista', 'coordenador']) {
          const sessao = sessoes.get(papel);
          if (!sessao) throw new Error('Sessão funcional sintética ausente.');
          const resposta = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/calculos',
            corpo: entrada,
            ...sessao,
          });
          expect(resposta.status, resposta.corpo).toBe(200);
          expect(resposta.corpo).not.toContain(cpf);
          const resultado = resultadoCalculoDofSchema.parse(JSON.parse(resposta.corpo));
          expect(resultado.periodo.linhas).toHaveLength(45);
          expect(resultado.periodo.linhas.at(-1)?.ano).toBe(2024);
          expect(resultado.admissaoConsiderada).toBe('1980-01-01');
          expect(resultado.totais).toMatchObject({
            diasBrutos: 16437,
            contribuicaoMunicipio: 16436,
            efetivoExercicio: 16436,
          });
          expect(resultado.regra.classificacao).toBe('provisoria');
          expect(resultado.avisos.map((aviso) => aviso.codigo)).toContain('regra_provisoria');
        }
        for (const invalida of [
          { ...entrada, confirmacaoDados: false },
          { ...entrada, posse: '1900-01-01' },
          { ...entrada, regras: { classificacao: 'oficial' } },
          { ...entrada, anos: anos.slice(1) },
          { ...entrada, anos: [{ ...anos[0], faltas: 999 }, ...anos.slice(1)] },
          { ...entrada, inicio: '2000-01-01', fim: '2000-12-31', anos: [anos[20]] },
        ]) {
          const resposta = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/calculos',
            corpo: invalida,
            ...analista,
          });
          expect(resposta.status, resposta.corpo).toBe(400);
        }
        const naoRelacionado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/calculos',
          corpo: { ...entrada, pessoaId: randomUUID() },
          ...analista,
        });
        expect(naoRelacionado.status).toBe(404);
        const inicioAnterior = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/calculos',
          corpo: { ...entrada, inicio: '1979-01-01' },
          ...analista,
        });
        expect(inicioAnterior.status, inicioAnterior.corpo).toBe(200);
        expect(
          resultadoCalculoDofSchema.parse(JSON.parse(inicioAnterior.corpo)).avisos.map((aviso) => aviso.codigo),
        ).toContain('inicio_ajustado_posse');
        const comAcumulado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/calculos',
          corpo: {
            ...entrada,
            inicio: '2000-01-01',
            fim: '2000-12-31',
            anos: [anos[20]],
            acumuladoAnterior: { ts: 0, pf: 0, origem: 'Conferência sintética' },
          },
          ...analista,
        });
        expect(comAcumulado.status, comAcumulado.corpo).toBe(200);
        const auditoria = await cliente.query<{ detalhes: unknown }>(
          `
          SELECT detalhes FROM seguranca.auditoria WHERE acao = 'calculo_solicitado' AND pessoa_id = $1
        `,
          [pessoaId],
        );
        expect(auditoria.rowCount).toBeGreaterThanOrEqual(7);
        expect(JSON.stringify(auditoria.rows)).not.toContain(cpf);
        const estadoDepois = await cliente.query(
          `
          SELECT (SELECT count(*) FROM documentos.documento) AS documentos,
                 (SELECT count(*) FROM documentos.emissao) AS emissoes,
                 (SELECT count(*) FROM nucleo.historico_funcional h JOIN nucleo.vinculo v USING (matricula, numero_vinculo)
                   WHERE v.id = $1) AS historicos,
                 (SELECT to_char(data_admissao, 'YYYY-MM-DD') FROM nucleo.vinculo WHERE id = $1) AS admissao
        `,
          [vinculoId],
        );
        expect(estadoDepois.rows).toEqual(estadoAntes.rows);

        const motivo = 'Conferência fictícia das ocorrências por ano';
        const admissaoEsperada = '1980-01-01';
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: '/api/v1/documentos',
              corpo: { calculo: entrada, motivo, admissaoEsperada },
              ...admin,
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: '/api/v1/documentos',
              cookie: admin.cookie,
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: '/api/v1/documentos',
              corpo: { calculo: entrada, admissaoEsperada, motivo: ' ' },
              ...analista,
            })
          ).status,
        ).toBe(400);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: '/api/v1/documentos',
              corpo: { calculo: entrada, motivo, admissaoEsperada: '1979-01-01' },
              ...analista,
            })
          ).status,
        ).toBe(409);
        const criacao = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/documentos',
          corpo: { calculo: entrada, motivo, admissaoEsperada },
          ...analista,
        });
        expect(criacao.status, criacao.corpo).toBe(201);
        const rascunho = rascunhoDofSchema.parse(JSON.parse(criacao.corpo));
        expect(rascunho).toMatchObject({
          pessoaId,
          vinculoId,
          status: 'rascunho',
          revisao: 1,
          entrada: { inicio: '1980-01-01', fim: '2024-12-31' },
        });
        expect(rascunho.resultado.periodo.linhas).toHaveLength(45);
        expect(criacao.corpo).not.toContain(cpf);
        expect(criacao.corpo).not.toContain(motivo);
        const listagem = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: '/api/v1/documentos',
          cookie: analista.cookie,
        });
        expect(paginaRascunhosDofSchema.parse(JSON.parse(listagem.corpo)).itens.map((item) => item.id)).toContain(
          rascunho.id,
        );
        const abertura = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${rascunho.id}`,
          cookie: analista.cookie,
        });
        expect(abertura.status, abertura.corpo).toBe(200);
        expect(rascunhoDofSchema.parse(JSON.parse(abertura.corpo)).entrada.anos).toHaveLength(45);
        const coordenador = sessoes.get('coordenador');
        if (!coordenador) throw new Error('Sessão sintética de coordenador ausente.');
        // Decisão 030: rascunhos são consultáveis e editáveis por qualquer perfil; a revisão continua protegida.
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: `/api/v1/documentos/${rascunho.id}`,
              cookie: coordenador.cookie,
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: `/api/v1/documentos/${rascunho.id}`,
              corpo: { calculo: entrada, motivo, admissaoEsperada, revisao: 999 },
              ...coordenador,
            })
          ).status,
        ).toBe(409);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: `/api/v1/documentos/${rascunho.id}`,
              cookie: admin.cookie,
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: `/api/v1/documentos/${rascunho.id}`,
              corpo: { calculo: entrada, motivo, admissaoEsperada, revisao: 1 },
              cookie: analista.cookie,
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: `/api/v1/documentos/${rascunho.id}`,
              corpo: { calculo: entrada, motivo, admissaoEsperada, revisao: 1, status: 'emitido' },
              ...analista,
            })
          ).status,
        ).toBe(400);

        const alterada = {
          ...entrada,
          anos: anos.map((item, indice) => (indice === 1 ? { ...item, faltas: 2 } : item)),
        };
        const fonteOcupada = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await fonteOcupada.connect();
        try {
          await fonteOcupada.query('BEGIN');
          await fonteOcupada.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
          const antes = await cliente.query<{ total: string }>('SELECT count(*) AS total FROM documentos.documento');
          const criacaoOcupada = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/documentos',
            corpo: { calculo: entrada, motivo, admissaoEsperada },
            ...analista,
          });
          expect(criacaoOcupada.status, criacaoOcupada.corpo).toBe(409);
          expect(criacaoOcupada.corpo).toContain('fonte está sendo atualizada');
          const edicaoOcupada = await requisitarApi(portaHttps, caPem, {
            metodo: 'PATCH',
            rota: `/api/v1/documentos/${rascunho.id}`,
            corpo: { calculo: alterada, admissaoEsperada, motivo: 'Correção sintética', revisao: 1 },
            ...analista,
          });
          expect(edicaoOcupada.status, edicaoOcupada.corpo).toBe(409);
          expect(edicaoOcupada.corpo).toContain('fonte está sendo atualizada');
          const pessoaInexistente = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/documentos',
            corpo: {
              calculo: { ...entrada, pessoaId: randomUUID(), vinculoId: randomUUID() },
              motivo,
              admissaoEsperada,
            },
            ...analista,
          });
          expect(pessoaInexistente.status, pessoaInexistente.corpo).toBe(409);
          expect(
            (await cliente.query<{ total: string }>('SELECT count(*) AS total FROM documentos.documento')).rows,
          ).toEqual(antes.rows);
          expect(
            (await cliente.query('SELECT revisao FROM documentos.documento WHERE id = $1', [rascunho.id])).rows[0]
              .revisao,
          ).toBe(1);
        } finally {
          await fonteOcupada.query('ROLLBACK');
          await fonteOcupada.end();
        }

        async function verificarEscritaDuranteGravacao(
          tabela: 'documentos.documento' | 'documentos.documento_periodo',
          requisitarGravacao: () => ReturnType<typeof requisitarApi>,
        ) {
          const bloqueador = new Client({
            host: '127.0.0.1',
            port: portaBanco,
            database: opcoes.banco.nome,
            user: 'sisdoc_migrador',
            password: senhaMigrador,
          });
          const escritor = new Client({
            host: '127.0.0.1',
            port: portaBanco,
            database: opcoes.banco.nome,
            user: 'sisdoc_migrador',
            password: senhaMigrador,
          });
          await bloqueador.connect();
          await escritor.connect();
          let transacaoAberta = false;
          let pedido: ReturnType<typeof requisitarApi> | undefined;
          let escrita: Promise<unknown> | undefined;
          try {
            await bloqueador.query('BEGIN');
            transacaoAberta = true;
            await bloqueador.query(`LOCK TABLE ${tabela} IN SHARE MODE`);
            pedido = requisitarGravacao();
            void pedido.catch(() => {});
            await expect
              .poll(
                async () => {
                  const locks = await cliente.query<{ quantidade: number }>(
                    `
                SELECT count(*)::integer AS quantidade FROM pg_locks
                WHERE locktype = 'advisory' AND classid = $1::oid AND objid = $2::oid
                  AND objsubid = 2 AND mode = 'ShareLock' AND granted
              `,
                    [...CHAVE_BLOQUEIO_FONTE_DOF],
                  );
                  return locks.rows[0].quantidade;
                },
                { timeout: 3000, interval: 25 },
              )
              .toBeGreaterThan(0);
            let escritaConcluida = false;
            escrita = escritor.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [
              vinculoId,
            ]);
            void escrita.then(
              () => {
                escritaConcluida = true;
              },
              () => {
                escritaConcluida = true;
              },
            );
            await delay(200);
            expect(escritaConcluida).toBe(false);
            await bloqueador.query('COMMIT');
            transacaoAberta = false;
            const resposta = await pedido;
            await escrita;
            return resposta;
          } finally {
            if (transacaoAberta) await bloqueador.query('ROLLBACK');
            await Promise.allSettled([...(pedido ? [pedido] : []), ...(escrita ? [escrita] : [])]);
            await escritor.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
            await bloqueador.end();
            await escritor.end();
          }
        }
        const criacaoConcorrente = await verificarEscritaDuranteGravacao('documentos.documento', () =>
          requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/documentos',
            corpo: { calculo: entrada, motivo, admissaoEsperada },
            ...analista,
          }),
        );
        expect(criacaoConcorrente.status, criacaoConcorrente.corpo).toBe(201);
        const extraConcorrente = rascunhoDofSchema.parse(JSON.parse(criacaoConcorrente.corpo));
        expect(extraConcorrente.resultado.admissaoConsiderada).toBe('1980-01-01');
        const edicaoConcorrente = await verificarEscritaDuranteGravacao('documentos.documento_periodo', () =>
          requisitarApi(portaHttps, caPem, {
            metodo: 'PATCH',
            rota: `/api/v1/documentos/${extraConcorrente.id}`,
            corpo: { calculo: alterada, admissaoEsperada, motivo: 'Correção sintética', revisao: 1 },
            ...analista,
          }),
        );
        expect(edicaoConcorrente.status, edicaoConcorrente.corpo).toBe(200);
        expect(rascunhoDofSchema.parse(JSON.parse(edicaoConcorrente.corpo))).toMatchObject({
          revisao: 2,
          admissao: '1980-01-01',
          resultado: { admissaoConsiderada: '1980-01-01' },
        });
        const auditoriaFonte = await cliente.query<{ entidade: string; pessoa_id: string | null }>(`
          SELECT entidade, pessoa_id FROM seguranca.auditoria WHERE acao = 'rascunho_fonte_ocupada'
        `);
        expect(auditoriaFonte.rows).toEqual(
          expect.arrayContaining([
            { entidade: 'documento', pessoa_id: pessoaId },
            { entidade: 'vinculo', pessoa_id: null },
          ]),
        );

        const edicao = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: `/api/v1/documentos/${rascunho.id}`,
          corpo: { calculo: alterada, admissaoEsperada, motivo: 'Correção sintética', revisao: 1 },
          ...analista,
        });
        expect(edicao.status, edicao.corpo).toBe(200);
        const revisado = rascunhoDofSchema.parse(JSON.parse(edicao.corpo));
        expect(revisado.revisao).toBe(2);
        expect(revisado.resultado.totais.contribuicaoMunicipio).toBe(16435);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: `/api/v1/documentos/${rascunho.id}`,
              corpo: { calculo: entrada, motivo, admissaoEsperada, revisao: 1 },
              ...analista,
            })
          ).status,
        ).toBe(409);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: `/api/v1/documentos/${rascunho.id}`,
              corpo: { calculo: entrada, motivo, admissaoEsperada: '1979-01-01', revisao: 2 },
              ...analista,
            })
          ).status,
        ).toBe(409);
        await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
        try {
          const fonteAlterada = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `/api/v1/documentos/${rascunho.id}`,
            cookie: analista.cookie,
          });
          const abertoComFonteAlterada = rascunhoDofSchema.parse(JSON.parse(fonteAlterada.corpo));
          expect(abertoComFonteAlterada.admissao).toBe('1981-01-01');
          expect(abertoComFonteAlterada.resultado.admissaoConsiderada).toBe('1980-01-01');
          const conflitoAdmissao = await requisitarApi(portaHttps, caPem, {
            metodo: 'PATCH',
            rota: `/api/v1/documentos/${rascunho.id}`,
            corpo: { calculo: entrada, motivo, admissaoEsperada, revisao: 2 },
            ...analista,
          });
          expect(conflitoAdmissao.status, conflitoAdmissao.corpo).toBe(409);
        } finally {
          await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
        }
        const entradaPosterior = {
          ...entrada,
          inicio: '2000-01-01',
          fim: '2000-12-31',
          anos: [anos[20]],
          acumuladoAnterior: { ts: 0, pf: 0, origem: 'Conferência sintética' },
        };
        const criadoPosterior = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/documentos',
          corpo: { calculo: entradaPosterior, motivo, admissaoEsperada },
          ...analista,
        });
        expect(criadoPosterior.status, criadoPosterior.corpo).toBe(201);
        const rascunhoPosterior = rascunhoDofSchema.parse(JSON.parse(criadoPosterior.corpo));
        await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
        try {
          const atualizacaoAdmissao = await requisitarApi(portaHttps, caPem, {
            metodo: 'PATCH',
            rota: `/api/v1/documentos/${rascunhoPosterior.id}`,
            corpo: {
              calculo: entradaPosterior,
              motivo: 'Revisão da admissão fictícia',
              admissaoEsperada: '1981-01-01',
              revisao: 1,
            },
            ...coordenador,
          });
          expect(atualizacaoAdmissao.status, atualizacaoAdmissao.corpo).toBe(200);
          const atualizado = rascunhoDofSchema.parse(JSON.parse(atualizacaoAdmissao.corpo));
          expect(atualizado.revisao).toBe(2);
          expect(atualizado.resultado.admissaoConsiderada).toBe('1981-01-01');
          const ajusteAdmissao = await cliente.query<{ valor_original_cifrado: Buffer; valor_novo_cifrado: Buffer }>(
            `
            SELECT valor_original_cifrado, valor_novo_cifrado FROM documentos.ajuste_campo
            WHERE documento_id = $1 AND campo = 'admissao_considerada'
          `,
            [rascunhoPosterior.id],
          );
          expect(ajusteAdmissao.rowCount).toBe(1);
          expect(ajusteAdmissao.rows[0].valor_original_cifrado.includes(Buffer.from('1980-01-01'))).toBe(false);
          expect(ajusteAdmissao.rows[0].valor_novo_cifrado.includes(Buffer.from('1981-01-01'))).toBe(false);
        } finally {
          await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
        }
        const simultaneas = await Promise.all(
          [3, 4].map((faltas) =>
            requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: `/api/v1/documentos/${rascunho.id}`,
              corpo: {
                calculo: { ...entrada, anos: anos.map((item, indice) => (indice === 1 ? { ...item, faltas } : item)) },
                motivo: 'Concorrência sintética',
                admissaoEsperada,
                revisao: 2,
              },
              ...analista,
            }),
          ),
        );
        expect(simultaneas.map((resposta) => resposta.status).sort()).toEqual([200, 409]);
        const persistido = await cliente.query<{
          status: string;
          revisao: number;
          entrada_cifrada: Buffer;
          resultado_calculo_cifrado: Buffer;
        }>(
          `
          SELECT status, revisao, entrada_cifrada, resultado_calculo_cifrado
          FROM documentos.documento WHERE id = $1
        `,
          [rascunho.id],
        );
        expect(persistido.rows[0]).toMatchObject({ status: 'rascunho', revisao: 3 });
        expect(persistido.rows[0].entrada_cifrada.includes(Buffer.from('faltas'))).toBe(false);
        expect(persistido.rows[0].resultado_calculo_cifrado.includes(Buffer.from('contribuicaoMunicipio'))).toBe(false);
        const ajustes = await cliente.query<{ id: string; campo: string; motivo_cifrado: Buffer }>(
          `
          SELECT id, campo, motivo_cifrado FROM documentos.ajuste_campo WHERE documento_id = $1
        `,
          [rascunho.id],
        );
        expect(ajustes.rows.filter((item) => item.campo.startsWith('anos.'))).toHaveLength(47);
        const ajusteInicial = ajustes.rows.find((item) => item.campo === 'periodo.inicio');
        if (!ajusteInicial) throw new Error('Ajuste inicial sintético ausente.');
        expect(ajusteInicial.motivo_cifrado.includes(Buffer.from(motivo))).toBe(false);
        const motivoDecifrado = protetor
          .decifrar(ajusteInicial.motivo_cifrado, {
            schema: 'documentos',
            tabela: 'ajuste_campo',
            registroId: ajusteInicial.id,
            campo: 'motivo_cifrado',
          })
          .toString('utf8');
        expect(JSON.parse(motivoDecifrado)).toBe(motivo);
        expect((await cliente.query('SELECT count(*) FROM documentos.emissao')).rows[0].count).toBe(
          estadoAntes.rows[0].emissoes,
        );

        const ultimo = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${rascunho.id}`,
          cookie: analista.cookie,
        });
        const antesDaReducao = rascunhoDofSchema.parse(JSON.parse(ultimo.corpo));
        const reduzida = {
          ...antesDaReducao.entrada,
          fim: '2023-12-31',
          anos: antesDaReducao.entrada.anos.filter((ano) => ano.ano !== 2024),
        };
        for (const confirmados of [undefined, [2023]]) {
          const semConfirmacao = await requisitarApi(portaHttps, caPem, {
            metodo: 'PATCH',
            rota: `/api/v1/documentos/${rascunho.id}`,
            corpo: {
              calculo: reduzida,
              motivo: 'Redução fictícia do intervalo',
              admissaoEsperada,
              revisao: 3,
              ...(confirmados ? { anosRemovidosConfirmados: confirmados } : {}),
            },
            ...analista,
          });
          expect(semConfirmacao.status, semConfirmacao.corpo).toBe(400);
        }
        const reducao = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: `/api/v1/documentos/${rascunho.id}`,
          corpo: {
            calculo: reduzida,
            motivo: 'Redução fictícia do intervalo',
            admissaoEsperada,
            revisao: 3,
            anosRemovidosConfirmados: [2024],
          },
          ...analista,
        });
        expect(reducao.status, reducao.corpo).toBe(200);
        const rascunhoAtual = rascunhoDofSchema.parse(JSON.parse(reducao.corpo));
        expect(rascunhoAtual.revisao).toBe(4);
        expect(rascunhoAtual.entrada.anos).toHaveLength(44);
        const anoRemovido = await cliente.query<{
          id: string;
          valor_original_cifrado: Buffer;
          valor_novo_cifrado: Buffer;
        }>(
          `
          SELECT id, valor_original_cifrado, valor_novo_cifrado FROM documentos.ajuste_campo
          WHERE documento_id = $1 AND campo = 'anos.2024' AND valor_original_cifrado IS NOT NULL
        `,
          [rascunho.id],
        );
        expect(anoRemovido.rowCount).toBe(1);
        const registroRemovido = anoRemovido.rows[0];
        const decifrarAjuste = (campo: string, valor: Buffer): unknown =>
          JSON.parse(
            protetor
              .decifrar(valor, {
                schema: 'documentos',
                tabela: 'ajuste_campo',
                registroId: registroRemovido.id,
                campo,
              })
              .toString('utf8'),
          );
        expect(decifrarAjuste('valor_original_cifrado', registroRemovido.valor_original_cifrado)).toEqual(
          antesDaReducao.entrada.anos.find((ano) => ano.ano === 2024),
        );
        expect(decifrarAjuste('valor_novo_cifrado', registroRemovido.valor_novo_cifrado)).toBeNull();
        const periodoReduzido = await cliente.query<{ fim: string }>(
          `
          SELECT to_char(fim, 'YYYY-MM-DD') AS fim FROM documentos.documento_periodo WHERE documento_id = $1
        `,
          [rascunho.id],
        );
        expect(periodoReduzido.rows).toEqual([{ fim: '2023-12-31' }]);
        const regraAntigaId = randomUUID();
        const versaoAntiga = `anterior-ficticia-${randomUUID()}`;
        await cliente.query(
          `
          INSERT INTO documentos.regra_versao (id, codigo, versao, configuracao, evidencia, vigente_de)
          SELECT $1, r.codigo, $2, r.configuracao, r.evidencia, r.vigente_de
          FROM documentos.regra_versao r
          JOIN documentos.documento d ON d.regra_versao_id = r.id WHERE d.id = $3
        `,
          [regraAntigaId, versaoAntiga, rascunho.id],
        );
        const resultadoAntigo = {
          ...rascunhoAtual.resultado,
          regra: { ...rascunhoAtual.resultado.regra, versao: versaoAntiga },
        };
        const resultadoCifrado = protetor.cifrar(Buffer.from(JSON.stringify(resultadoAntigo)), {
          schema: 'documentos',
          tabela: 'documento',
          registroId: rascunho.id,
          campo: 'resultado_calculo_cifrado',
        });
        await cliente.query(
          'UPDATE documentos.documento SET regra_versao_id = $1, resultado_calculo_cifrado = $2 WHERE id = $3',
          [regraAntigaId, resultadoCifrado, rascunho.id],
        );
        const aberturaAntiga = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${rascunho.id}`,
          cookie: analista.cookie,
        });
        expect(rascunhoDofSchema.parse(JSON.parse(aberturaAntiga.corpo)).resultado.regra.versao).toBe(versaoAntiga);
        const edicaoRegraAntiga = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: `/api/v1/documentos/${rascunho.id}`,
          corpo: { calculo: alterada, motivo, admissaoEsperada, revisao: 4 },
          ...analista,
        });
        expect(edicaoRegraAntiga.status, edicaoRegraAntiga.corpo).toBe(409);
        expect(edicaoRegraAntiga.corpo).toContain('versão de regra');
        const aposBloqueio = await cliente.query<{
          revisao: number;
          regra_versao_id: string;
          resultado_calculo_cifrado: Buffer;
        }>('SELECT revisao, regra_versao_id, resultado_calculo_cifrado FROM documentos.documento WHERE id = $1', [
          rascunho.id,
        ]);
        expect(aposBloqueio.rows[0]).toMatchObject({
          revisao: 4,
          regra_versao_id: regraAntigaId,
          resultado_calculo_cifrado: resultadoCifrado,
        });
        const acoes = await cliente.query<{ acao: string }>(
          'SELECT acao FROM seguranca.auditoria WHERE entidade_id = $1',
          [rascunho.id],
        );
        expect(acoes.rows.map((item) => item.acao)).toEqual(
          expect.arrayContaining([
            'rascunho_criado',
            'rascunho_aberto',
            'rascunho_editado',
            'rascunho_conflito',
            'rascunho_regra_incompativel',
            'rascunho_admissao_alterada',
          ]),
        );

        const criacaoBlocos = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/documentos',
          corpo: { calculo: entrada, motivo, admissaoEsperada },
          ...analista,
        });
        expect(criacaoBlocos.status, criacaoBlocos.corpo).toBe(201);
        const rascunhoBlocos = rascunhoDofSchema.parse(JSON.parse(criacaoBlocos.corpo));
        expect(rascunhoBlocos.blocos).toEqual([]);
        const rotaBlocos = `/api/v1/documentos/${rascunhoBlocos.id}/blocos`;
        const rotaPrevia = `/api/v1/documentos/${rascunhoBlocos.id}/previa`;
        const rotaDadosPrevia = `/api/v1/documentos/${rascunhoBlocos.id}/dados-previa`;
        const nomeMaePrevia = 'Mãe fictícia <script>não executar</script>';
        const cifraMaePrevia = protetor.cifrar(Buffer.from(nomeMaePrevia, 'utf8'), {
          schema: 'nucleo',
          tabela: 'pessoa',
          registroId: pessoaId,
          campo: 'nome_mae_cifrado',
        });
        await cliente.query(
          "UPDATE nucleo.pessoa SET data_nascimento = '1960-05-04', nome_mae_cifrado = $1 WHERE id = $2",
          [cifraMaePrevia, pessoaId],
        );
        await cliente.query(
          `
          UPDATE nucleo.vinculo SET regime_juridico = 'Regime fictício', cargo_descricao = 'Cargo <b>fictício</b>',
            referencia = 'UNICA', orgao = 'Órgão & fictício' WHERE id = $1
        `,
          [vinculoId],
        );
        const primeiroBloco = {
          id: randomUUID(),
          codigo: 'contratacao',
          ativo: true,
          texto: 'Texto contratual fictício',
        };
        const segundoBloco = {
          id: randomUUID(),
          codigo: 'progressao',
          ativo: true,
          texto:
            '<script>window.top.intrusao=1</script> {{nome}} {{cpf}} {{nascimento}} {{nome_mae}} ' +
            '{{regime_juridico}} {{cargo}} {{referencia}} {{orgao}}',
        };
        const motivoBlocos = 'Motivo sintético dos blocos';
        const proposta = { revisao: 1, motivo: motivoBlocos, blocos: [primeiroBloco, segundoBloco] };
        expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaPrevia })).status).toBe(401);
        expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaDadosPrevia })).status).toBe(401);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: rotaPrevia,
              cookie: coordenador.cookie,
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: rotaDadosPrevia,
              cookie: coordenador.cookie,
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaBlocos,
              corpo: proposta,
              cookie: analista.cookie,
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaBlocos,
              corpo: proposta,
              ...analista,
              origem: 'https://origem-invalida.local',
            })
          ).status,
        ).toBe(403);
        for (const invalido of [
          { ...proposta, motivo: ' ' },
          { ...proposta, blocos: [primeiroBloco, primeiroBloco] },
          { ...proposta, blocos: [{ ...primeiroBloco, texto: 'inválido\u0000' }] },
          { ...proposta, status: 'emitido' },
        ]) {
          expect(
            (
              await requisitarApi(portaHttps, caPem, {
                metodo: 'PATCH',
                rota: rotaBlocos,
                corpo: invalido,
                ...analista,
              })
            ).status,
          ).toBe(400);
        }
        const blocosCriados = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: rotaBlocos,
          corpo: proposta,
          ...analista,
        });
        expect(blocosCriados.status, blocosCriados.corpo).toBe(200);
        const comBlocos = rascunhoDofSchema.parse(JSON.parse(blocosCriados.corpo));
        expect(comBlocos.revisao).toBe(2);
        expect(comBlocos.blocos).toEqual([primeiroBloco, segundoBloco]);
        const protegidos = await cliente.query<{ id: string; texto_final_cifrado: Buffer }>(
          `
          SELECT id, texto_final_cifrado FROM documentos.documento_bloco WHERE documento_id = $1 ORDER BY ordem
        `,
          [rascunhoBlocos.id],
        );
        expect(protegidos.rows).toHaveLength(2);
        for (const [indice, protegido] of protegidos.rows.entries()) {
          const esperado = proposta.blocos[indice];
          expect(protegido.texto_final_cifrado.includes(Buffer.from(esperado.texto))).toBe(false);
          expect(
            JSON.parse(
              protetor
                .decifrar(protegido.texto_final_cifrado, {
                  schema: 'documentos',
                  tabela: 'documento_bloco',
                  registroId: protegido.id,
                  campo: 'texto_final_cifrado',
                })
                .toString('utf8'),
            ),
          ).toBe(esperado.texto);
        }
        const ajustesBlocos = await cliente.query<{
          id: string;
          campo: string;
          valor_novo_cifrado: Buffer;
          motivo_cifrado: Buffer;
        }>(
          `
          SELECT id, campo, valor_novo_cifrado, motivo_cifrado FROM documentos.ajuste_campo
          WHERE documento_id = $1 AND campo LIKE 'blocos.%'
        `,
          [rascunhoBlocos.id],
        );
        expect(ajustesBlocos.rows).toHaveLength(2);
        for (const ajuste of ajustesBlocos.rows) {
          expect(ajuste.motivo_cifrado.includes(Buffer.from(motivoBlocos))).toBe(false);
          expect(ajuste.valor_novo_cifrado.includes(Buffer.from('texto'))).toBe(false);
          expect(
            JSON.parse(
              protetor
                .decifrar(ajuste.motivo_cifrado, {
                  schema: 'documentos',
                  tabela: 'ajuste_campo',
                  registroId: ajuste.id,
                  campo: 'motivo_cifrado',
                })
                .toString('utf8'),
            ),
          ).toBe(motivoBlocos);
        }
        const reordenados = [segundoBloco, { ...primeiroBloco, ativo: false }];
        const reordenacao = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: rotaBlocos,
          corpo: { revisao: 2, motivo: motivoBlocos, blocos: reordenados },
          ...analista,
        });
        expect(reordenacao.status, reordenacao.corpo).toBe(200);
        expect(rascunhoDofSchema.parse(JSON.parse(reordenacao.corpo))).toMatchObject({
          revisao: 3,
          blocos: reordenados,
        });
        for (const invalido of [
          { revisao: 3, motivo: motivoBlocos, blocos: [segundoBloco] },
          { revisao: 3, motivo: motivoBlocos, blocos: [{ ...segundoBloco, codigo: 'complementares' }, reordenados[1]] },
        ]) {
          expect(
            (
              await requisitarApi(portaHttps, caPem, {
                metodo: 'PATCH',
                rota: rotaBlocos,
                corpo: invalido,
                ...analista,
              })
            ).status,
          ).toBe(400);
        }
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaBlocos,
              corpo: { ...proposta, revisao: 2 },
              ...analista,
            })
          ).status,
        ).toBe(409);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaBlocos,
              corpo: { revisao: 3, motivo: motivoBlocos, blocos: reordenados },
              ...analista,
            })
          ).status,
        ).toBe(409);
        const lotacao = {
          revisao: 999,
          motivo: '界'.repeat(2000),
          blocos: Array.from({ length: 200 }, (_, indice) => ({
            id: randomUUID(),
            codigo: 'complementares',
            ativo: true,
            texto: '界'.repeat(indice === 0 || indice === 1 ? 7000 : indice === 2 ? 6000 : 0),
          })),
        };
        expect(Buffer.byteLength(JSON.stringify(lotacao), 'utf8')).toBeLessThan(100 * 1024);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaBlocos,
              corpo: lotacao,
              ...analista,
            })
          ).status,
        ).toBe(409);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: `/api/v1/documentos/${rascunhoPosterior.id}/blocos`,
              corpo: { revisao: 2, motivo: motivoBlocos, blocos: [primeiroBloco] },
              ...analista,
            })
          ).status,
        ).toBe(409);
        const inicioPrevia = performance.now();
        const previa = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: rotaPrevia,
          cookie: analista.cookie,
        });
        const duracaoPrevia = performance.now() - inicioPrevia;
        expect(duracaoPrevia).toBeLessThan(limiteTempo(1000));
        process.stdout.write(`Prévia sintética HTTPS de 45 anos: abertura em ${duracaoPrevia.toFixed(1)} ms.\n`);
        expect(previa.status, previa.corpo).toBe(200);
        expect(previa.headers['content-type']).toContain('text/html');
        expect(previa.headers['content-security-policy']).toContain("default-src 'none'");
        expect(previa.headers['content-security-policy']).toContain("frame-ancestors 'self'");
        expect(previa.headers['content-security-policy']).toContain('sandbox');
        expect(previa.headers['cache-control']).toBe('no-store');
        expect(previa.headers['x-sisdoc-revisao']).toBe('3');
        expect(previa.corpo).toContain('PRÉVIA PROVISÓRIA — SEM VALIDADE OFICIAL');
        expect(previa.corpo).toContain('&lt;script&gt;window.top.intrusao=1&lt;/script&gt;');
        expect(previa.corpo).toContain('Pessoa DOF fictícia');
        expect(previa.corpo).toContain('Mãe fictícia &lt;script&gt;não executar&lt;/script&gt;');
        expect(previa.corpo).toContain('Cargo &lt;b&gt;fictício&lt;/b&gt;');
        expect(previa.corpo).toContain('Órgão &amp; fictício');
        expect(previa.corpo).toContain('04/05/1960');
        expect(previa.corpo).toContain(cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'));
        expect(previa.corpo).toContain('Referência sem hífen; confira o nível.');
        expect(previa.corpo).not.toContain('Variável não disponível: cargo');
        expect(previa.corpo).not.toContain('<script>');
        expect(previa.corpo).not.toContain(primeiroBloco.texto);
        const frequencia = previa.corpo.match(/<table class="frequencia">[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/)?.[1];
        expect(frequencia).toBeDefined();
        expect(frequencia?.match(/<tr>/g)).toHaveLength(46);

        const dadosPrevia = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: rotaDadosPrevia,
          cookie: analista.cookie,
        });
        expect(dadosPrevia.status, dadosPrevia.corpo).toBe(200);
        expect(dadosPrevia.headers['cache-control']).toBe('no-store');
        expect(dadosPrevia.headers['content-type']).toContain('application/json');
        expect(dadosFontePreviaDofSchema.parse(JSON.parse(dadosPrevia.corpo))).toMatchObject({
          documentoId: rascunhoBlocos.id,
          revisao: 3,
          cpf,
          nascimento: '1960-05-04',
          nomeMae: nomeMaePrevia,
          cargo: 'Cargo <b>fictício</b>',
          nivel: null,
          avisoNivel: 'Referência sem hífen; confira o nível.',
          admissao: '1980-01-01',
        });
        const pendenciasPrevia = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${rascunhoBlocos.id}/preconferencia`,
          cookie: analista.cookie,
        });
        expect(pendenciasPrevia.status, pendenciasPrevia.corpo).toBe(200);
        const relatorioPrevia = preconferenciaDofSchema.parse(JSON.parse(pendenciasPrevia.corpo));
        expect(relatorioPrevia.bloqueios.map((item) => item.codigo)).not.toContain('variaveis_ausentes');
        expect(relatorioPrevia.avisos.map((item) => item.codigo)).toContain('nivel_referencia');
        expect(pendenciasPrevia.corpo).not.toContain(nomeMaePrevia);
        expect(pendenciasPrevia.corpo).not.toContain(cpf);
        try {
          await cliente.query('UPDATE nucleo.pessoa SET nome_mae_cifrado = $1 WHERE id = $2', [
            Buffer.from('corrompido'),
            pessoaId,
          ]);
          for (const rota of [rotaPrevia, rotaDadosPrevia]) {
            const identidadeInvalida = await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota,
              cookie: analista.cookie,
            });
            expect(identidadeInvalida.status, identidadeInvalida.corpo).toBe(409);
            expect(identidadeInvalida.corpo).toContain('identidade protegida');
            expect(identidadeInvalida.corpo).not.toContain(cpf);
            expect(identidadeInvalida.corpo).not.toContain(nomeMaePrevia);
          }
        } finally {
          await cliente.query('UPDATE nucleo.pessoa SET nome_mae_cifrado = $1 WHERE id = $2', [
            cifraMaePrevia,
            pessoaId,
          ]);
        }
        const escritorPrevia = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await escritorPrevia.connect();
        try {
          await escritorPrevia.query('BEGIN');
          await escritorPrevia.query('UPDATE nucleo.vinculo SET cargo_descricao = cargo_descricao WHERE id = $1', [
            vinculoId,
          ]);
          for (const rota of [rotaPrevia, rotaDadosPrevia]) {
            const ocupada = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: analista.cookie });
            expect(ocupada.status, ocupada.corpo).toBe(409);
            expect(ocupada.corpo).toContain('fonte está sendo atualizada');
          }
        } finally {
          await escritorPrevia.query('ROLLBACK');
          await escritorPrevia.end();
        }

        const concorrentes = await Promise.all(
          ['A', 'B'].map((valor) =>
            requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaBlocos,
              corpo: {
                revisao: 3,
                motivo: motivoBlocos,
                blocos: [{ ...segundoBloco, texto: `Alteração concorrente ${valor}` }, reordenados[1]],
              },
              ...analista,
            }),
          ),
        );
        expect(concorrentes.map((resposta) => resposta.status).sort()).toEqual([200, 409]);
        const abertoBlocos = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${rascunhoBlocos.id}`,
          cookie: analista.cookie,
        });
        const aposConcorrencia = rascunhoDofSchema.parse(JSON.parse(abertoBlocos.corpo));
        expect(aposConcorrencia.revisao).toBe(4);
        expect(aposConcorrencia.blocos[0].texto).toMatch(/^Alteração concorrente [AB]$/);
        const bloqueador = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await bloqueador.connect();
        let confirmado = false;
        try {
          await bloqueador.query('BEGIN');
          await bloqueador.query('SELECT id FROM documentos.documento WHERE id = $1 FOR UPDATE', [rascunhoBlocos.id]);
          let leituraFinalizada = false;
          const leituraBloqueada = requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: rotaPrevia,
            cookie: analista.cookie,
          });
          void leituraBloqueada.then(
            () => {
              leituraFinalizada = true;
            },
            () => {
              leituraFinalizada = true;
            },
          );
          await delay(200);
          expect(leituraFinalizada).toBe(false);
          const textoConcorrente = 'Conteúdo sintético da revisão cinco';
          const textoProtegido = protetor.cifrar(Buffer.from(JSON.stringify(textoConcorrente)), {
            schema: 'documentos',
            tabela: 'documento_bloco',
            registroId: segundoBloco.id,
            campo: 'texto_final_cifrado',
          });
          await bloqueador.query('UPDATE documentos.documento_bloco SET texto_final_cifrado = $1 WHERE id = $2', [
            textoProtegido,
            segundoBloco.id,
          ]);
          await bloqueador.query('UPDATE documentos.documento SET revisao = 5 WHERE id = $1', [rascunhoBlocos.id]);
          await bloqueador.query(
            "UPDATE nucleo.vinculo SET cargo_descricao = 'Cargo atualizado após espera' WHERE id = $1",
            [vinculoId],
          );
          await bloqueador.query('COMMIT');
          confirmado = true;
          const leituraCoerente = await leituraBloqueada;
          expect(leituraCoerente.status, leituraCoerente.corpo).toBe(200);
          expect(leituraCoerente.headers['x-sisdoc-revisao']).toBe('5');
          expect(leituraCoerente.corpo).toContain(textoConcorrente);
          expect(leituraCoerente.corpo).toContain('Cargo atualizado após espera');
        } finally {
          if (!confirmado) await bloqueador.query('ROLLBACK');
          await bloqueador.end();
        }
        const eventosBlocos = await cliente.query<{ acao: string; detalhes: unknown }>(
          `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1
        `,
          [rascunhoBlocos.id],
        );
        expect(eventosBlocos.rows.map((evento) => evento.acao)).toEqual(
          expect.arrayContaining([
            'rascunho_blocos_editados',
            'previa_dof_aberta',
            'rascunho_conflito',
            'previa_identidade_invalida',
            'previa_fonte_ocupada',
          ]),
        );
        expect(JSON.stringify(eventosBlocos.rows)).not.toContain(motivoBlocos);
        expect(JSON.stringify(eventosBlocos.rows)).not.toContain(segundoBloco.texto);
        expect(JSON.stringify(eventosBlocos.rows)).not.toContain(nomeMaePrevia);
        expect(JSON.stringify(eventosBlocos.rows)).not.toContain(cpf);

        const rotaProcesso = `/api/v1/documentos/${rascunhoBlocos.id}/processo`;
        const pedidoProcesso = { revisao: 5, processo: '1234/5678', motivo: 'Processo fictício informado' };
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaProcesso,
              corpo: pedidoProcesso,
              cookie: analista.cookie,
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaProcesso,
              corpo: { ...pedidoProcesso, processo: '12345678' },
              ...coordenador,
            })
          ).status,
        ).toBe(400);
        for (const invalido of [
          { ...pedidoProcesso, processo: '12345678' },
          { ...pedidoProcesso, processo: '<script>' },
          { ...pedidoProcesso, motivo: ' ' },
          { ...pedidoProcesso, processo: '1234/5678', status: 'conferido' },
        ]) {
          expect(
            (
              await requisitarApi(portaHttps, caPem, {
                metodo: 'PATCH',
                rota: rotaProcesso,
                corpo: invalido,
                ...analista,
              })
            ).status,
          ).toBe(400);
        }
        const salvoProcesso = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: rotaProcesso,
          corpo: pedidoProcesso,
          ...coordenador,
        });
        expect(salvoProcesso.status, salvoProcesso.corpo).toBe(200);
        const documentoComProcesso = rascunhoDofSchema.parse(JSON.parse(salvoProcesso.corpo));
        expect(documentoComProcesso).toMatchObject({
          revisao: 6,
          processo: '1234/5678',
          mascarasProcesso: ['####/####'],
        });
        const protegidoProcesso = await cliente.query<{
          processo_cifrado: Buffer;
          processo_numero: string | null;
        }>('SELECT processo_cifrado, processo_numero FROM documentos.documento WHERE id = $1', [rascunhoBlocos.id]);
        expect(protegidoProcesso.rows[0].processo_numero).toBeNull();
        expect(protegidoProcesso.rows[0].processo_cifrado.includes(Buffer.from(pedidoProcesso.processo))).toBe(false);
        expect(
          JSON.parse(
            protetor
              .decifrar(protegidoProcesso.rows[0].processo_cifrado, {
                schema: 'documentos',
                tabela: 'documento',
                registroId: rascunhoBlocos.id,
                campo: 'processo_cifrado',
              })
              .toString('utf8'),
          ),
        ).toBe(pedidoProcesso.processo);
        const ajusteProcesso = await cliente.query<{ id: string; valor_novo_cifrado: Buffer; motivo_cifrado: Buffer }>(
          `
          SELECT id, valor_novo_cifrado, motivo_cifrado FROM documentos.ajuste_campo
          WHERE documento_id = $1 AND campo = 'processo'
        `,
          [rascunhoBlocos.id],
        );
        expect(ajusteProcesso.rows).toHaveLength(1);
        expect(ajusteProcesso.rows[0].valor_novo_cifrado.includes(Buffer.from(pedidoProcesso.processo))).toBe(false);
        expect(ajusteProcesso.rows[0].motivo_cifrado.includes(Buffer.from(pedidoProcesso.motivo))).toBe(false);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaProcesso,
              corpo: pedidoProcesso,
              ...analista,
            })
          ).status,
        ).toBe(409);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaProcesso,
              corpo: { ...pedidoProcesso, revisao: 6 },
              ...analista,
            })
          ).status,
        ).toBe(409);
        const previaComProcesso = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: rotaPrevia,
          cookie: analista.cookie,
        });
        expect(previaComProcesso.status, previaComProcesso.corpo).toBe(200);
        expect(previaComProcesso.corpo).toContain(
          `<span class="rotulo">Processo nº</span><span class="valor">${pedidoProcesso.processo}</span>`,
        );
        const alteracoesProcesso = await Promise.all(
          ['1111/1111', '2222/2222'].map((processo) =>
            requisitarApi(portaHttps, caPem, {
              metodo: 'PATCH',
              rota: rotaProcesso,
              corpo: { revisao: 6, processo, motivo: pedidoProcesso.motivo },
              ...analista,
            }),
          ),
        );
        expect(alteracoesProcesso.map((resposta) => resposta.status).sort()).toEqual([200, 409]);
        const eventosProcesso = await cliente.query<{ acao: string; detalhes: unknown }>(
          `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1 AND acao = 'rascunho_processo_editado'
        `,
          [rascunhoBlocos.id],
        );
        expect(eventosProcesso.rows).toHaveLength(2);
        expect(JSON.stringify(eventosProcesso.rows)).not.toContain(pedidoProcesso.processo);
        const portaSemMascara = await portaLivre();
        const arquivoSemMascara = path.join(temporario, 'config-sem-mascara-ficticia.json');
        await writeFile(arquivoSemMascara, JSON.stringify({ ...config, porta: portaSemMascara, processos: undefined }));
        const encerrarSemMascara = await iniciarServico(portaSemMascara, caPem, arquivoSemMascara);
        try {
          const loginSemMascara = await requisitarApi(portaSemMascara, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/login',
            corpo: { matricula: 'CALCULO-ANALISTA-FICTICIO', senha },
          });
          expect(loginSemMascara.status, loginSemMascara.corpo).toBe(200);
          const sessaoSemMascara = respostaSessaoSchema.parse(JSON.parse(loginSemMascara.corpo));
          const cookieSemMascara = loginSemMascara.headers['set-cookie']?.[0].split(';')[0];
          if (!cookieSemMascara) throw new Error('Cookie da sessão sintética sem máscara ausente.');
          const semMascara = await requisitarApi(portaSemMascara, caPem, {
            metodo: 'PATCH',
            rota: rotaProcesso,
            corpo: { revisao: 7, processo: '3333/3333', motivo: pedidoProcesso.motivo },
            cookie: cookieSemMascara,
            csrf: sessaoSemMascara.csrf,
          });
          expect(semMascara.status, semMascara.corpo).toBe(503);
          expect(semMascara.corpo).toContain('Nenhuma máscara de processo foi configurada');
          const remocaoSemConfirmacao = await requisitarApi(portaSemMascara, caPem, {
            metodo: 'PATCH',
            rota: rotaProcesso,
            corpo: { revisao: 7, processo: null, motivo: 'Remoção fictícia' },
            cookie: cookieSemMascara,
            csrf: sessaoSemMascara.csrf,
          });
          expect(remocaoSemConfirmacao.status).toBe(400);
          const remocao = await requisitarApi(portaSemMascara, caPem, {
            metodo: 'PATCH',
            rota: rotaProcesso,
            corpo: { revisao: 7, processo: null, motivo: 'Remoção fictícia', confirmarRemocao: true },
            cookie: cookieSemMascara,
            csrf: sessaoSemMascara.csrf,
          });
          expect(remocao.status, remocao.corpo).toBe(200);
          expect(rascunhoDofSchema.parse(JSON.parse(remocao.corpo))).toMatchObject({
            revisao: 8,
            processo: null,
            mascarasProcesso: [],
          });
          const ultimoAjuste = await cliente.query<{
            id: string;
            valor_original_cifrado: Buffer;
            valor_novo_cifrado: Buffer;
          }>(
            `
            SELECT id, valor_original_cifrado, valor_novo_cifrado FROM documentos.ajuste_campo
            WHERE documento_id = $1 AND campo = 'processo' ORDER BY em DESC, id DESC LIMIT 1
          `,
            [rascunhoBlocos.id],
          );
          const ajusteRemocao = ultimoAjuste.rows[0];
          expect(
            JSON.parse(
              protetor
                .decifrar(ajusteRemocao.valor_novo_cifrado, {
                  schema: 'documentos',
                  tabela: 'ajuste_campo',
                  registroId: ajusteRemocao.id,
                  campo: 'valor_novo_cifrado',
                })
                .toString('utf8'),
            ),
          ).toBeNull();
          expect(
            JSON.parse(
              protetor
                .decifrar(ajusteRemocao.valor_original_cifrado, {
                  schema: 'documentos',
                  tabela: 'ajuste_campo',
                  registroId: ajusteRemocao.id,
                  campo: 'valor_original_cifrado',
                })
                .toString('utf8'),
            ),
          ).toMatch(/^(1111\/1111|2222\/2222)$/);
        } finally {
          await encerrarSemMascara();
        }
        await cliente.query('BEGIN');
        try {
          const autor = await cliente.query<{ criado_por: string }>(
            'SELECT criado_por FROM documentos.documento WHERE id = $1',
            [rascunhoBlocos.id],
          );
          await conferirSqlSintetico(cliente, rascunhoBlocos.id, autor.rows[0].criado_por);
          await rejeitarSql(
            cliente,
            'UPDATE documentos.documento SET processo_cifrado = $1 WHERE id = $2',
            [Buffer.from('alteração fictícia'), rascunhoBlocos.id],
            '55000',
          );
        } finally {
          await cliente.query('ROLLBACK');
        }
        expect((await cliente.query('SELECT count(*) FROM documentos.emissao')).rows[0].count).toBe(
          estadoAntes.rows[0].emissoes,
        );
      } finally {
        await encerrar();
      }
    } finally {
      await cliente.end();
    }
  });

  it('encaminha, recolhe ou devolve DOF com acesso e concorrência controlados', async () => {
    const config = await carregarConfiguracao(arquivoConfig);
    const protetor = new ProtetorDados(config.chaves);
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    const cpf = cpfSintetico(900000002);
    let pessoaId = '';
    let vinculoId = '';
    const senha = 'EncaminhamentoFicticio!12345';
    const hashSenha = await gerarHashSenha(senha);
    const usuarios = [
      { chave: 'autor', papel: 'analista' },
      { chave: 'outro-analista', papel: 'analista' },
      { chave: 'primeiro-coordenador', papel: 'coordenador' },
      { chave: 'segundo-coordenador', papel: 'coordenador' },
      { chave: 'administrador', papel: 'admin' },
    ].map((usuario) => ({ ...usuario, id: randomUUID(), matricula: `ENC-${usuario.chave.toUpperCase()}` }));
    try {
      ({ pessoaId, vinculoId } = await inserirFonteSintetica(cliente, protetor, {
        nome: 'Pessoa encaminhada fictícia',
        cpf,
        matricula: 'ENC-1',
        nomeMae: null,
        nomePai: null,
        referencia: null,
        orgao: null,
      }));
      for (const usuario of usuarios) {
        await cliente.query(
          `
          INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, $3, $4, $5, false)
        `,
          [usuario.id, usuario.matricula, `Usuário fictício ${usuario.chave}`, hashSenha, usuario.papel],
        );
      }
      const porChave = (chave: string) => {
        const usuario = usuarios.find((item) => item.chave === chave);
        if (!usuario) throw new Error('Usuário sintético ausente.');
        return usuario;
      };
      const encerrar = await iniciarServico(portaHttps, caPem, arquivoConfig);
      try {
        const sessoes = new Map<string, { cookie: string; csrf: string }>();
        for (const usuario of usuarios) {
          const login = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/login',
            corpo: { matricula: usuario.matricula, senha },
          });
          expect(login.status, login.corpo).toBe(200);
          const cookie = login.headers['set-cookie']?.[0].split(';')[0];
          if (!cookie) throw new Error('Cookie sintético de encaminhamento ausente.');
          sessoes.set(usuario.chave, { cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf });
        }
        const sessao = (chave: string) => {
          const resultado = sessoes.get(chave);
          if (!resultado) throw new Error('Sessão sintética de encaminhamento ausente.');
          return resultado;
        };
        const autor = sessao('autor');
        const primeiro = sessao('primeiro-coordenador');
        const segundo = sessao('segundo-coordenador');
        const anos = Array.from({ length: 45 }, (_, indice) => ({
          ano: 1980 + indice,
          abrangencia: 'intervalo_declarado',
          faltas: 0,
          ts: 0,
          pf: 0,
          ip: 0,
          outros: 0,
          pb: 0,
          pv: 0,
          licencaPremio: 0,
        }));
        const calculo = { pessoaId, vinculoId, inicio: '1980-01-01', fim: '2024-12-31', anos, confirmacaoDados: true };
        const criado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/documentos',
          corpo: { calculo, admissaoEsperada: '1980-01-01', motivo: 'Lançamentos fictícios' },
          ...autor,
        });
        expect(criado.status, criado.corpo).toBe(201);
        const rascunho = rascunhoDofSchema.parse(JSON.parse(criado.corpo));
        expect(rascunho.encaminhamento).toBeNull();
        const bloco = {
          id: randomUUID(),
          codigo: 'complementares',
          ativo: true,
          texto: 'Bloco fictício {{nome}} {{inexistente}} {{malformada',
        };
        const blocos = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: `/api/v1/documentos/${rascunho.id}/blocos`,
          corpo: { revisao: 1, blocos: [bloco], motivo: 'Bloco fictício' },
          ...autor,
        });
        expect(blocos.status, blocos.corpo).toBe(200);
        const processo = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: `/api/v1/documentos/${rascunho.id}/processo`,
          corpo: { revisao: 2, processo: '1234/5678', motivo: 'Processo fictício' },
          ...autor,
        });
        expect(processo.status, processo.corpo).toBe(200);
        // Fatia 2 (FR-015a; contracts/permissoes-e-emissao.md §5): o admin não escreve em documento.
        // Cada recusa vem acompanhada de uma leitura do admin que continua 200 (plan.md "Riscos").
        {
          const administrador = sessao('administrador');
          const rotaDocumento = `/api/v1/documentos/${rascunho.id}`;
          const leituraAdmin = async (rotaLeitura: string) => {
            const resposta = await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: rotaLeitura,
              cookie: administrador.cookie,
            });
            expect(resposta.status, `${rotaLeitura}: ${resposta.corpo}`).toBe(200);
            return resposta;
          };
          for (const escrita of [
            {
              metodo: 'PATCH' as const,
              rota: rotaDocumento,
              corpo: { calculo, admissaoEsperada: '1980-01-01', revisao: 3, motivo: 'Edição administrativa' },
            },
            {
              metodo: 'PATCH' as const,
              rota: `${rotaDocumento}/blocos`,
              corpo: { revisao: 3, blocos: [bloco], motivo: 'Blocos administrativos' },
            },
            {
              metodo: 'PATCH' as const,
              rota: `${rotaDocumento}/processo`,
              corpo: { revisao: 3, processo: '4321/8765', motivo: 'Processo administrativo' },
            },
            {
              metodo: 'POST' as const,
              rota: `${rotaDocumento}/confirmar-inicio`,
              corpo: { revisao: 3, confirmar: true },
            },
            {
              metodo: 'PATCH' as const,
              rota: `/api/v1/dtc/${randomUUID()}`,
              corpo: { revisao: 1, motivo: 'Edição administrativa de DTC' },
            },
          ]) {
            const recusa = await requisitarApi(portaHttps, caPem, { ...escrita, ...administrador });
            expect(recusa.status, `${escrita.metodo} ${escrita.rota}: ${recusa.corpo}`).toBe(403);
            expect(JSON.parse(recusa.corpo).detail).toBe('Seu perfil não permite esta ação.');
            const lido = rascunhoDofSchema.parse(JSON.parse((await leituraAdmin(rotaDocumento)).corpo));
            expect(lido.revisao).toBe(3);
          }
          await leituraAdmin(`${rotaDocumento}/dados-previa`);
          await leituraAdmin('/api/v1/documentos/lista?grupo=DOF');
          // Confirmações de início antigas feitas por admin continuam legíveis (consulta-dof.ts, perfilConfirmante).
          const legado = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/documentos',
            corpo: {
              calculo: { ...calculo, inicio: '1979-01-01' },
              admissaoEsperada: '1980-01-01',
              motivo: 'Rascunho com confirmação antiga',
            },
            ...autor,
          });
          expect(legado.status, legado.corpo).toBe(201);
          const legadoId = rascunhoDofSchema.parse(JSON.parse(legado.corpo)).id;
          const confirmacaoAntiga = {
            inicio: '1979-01-01',
            admissao: '1980-01-01',
            confirmadoPor: porChave('administrador').id,
            confirmadoEm: new Date().toISOString(),
            perfilConfirmante: 'admin',
          };
          await cliente.query('UPDATE documentos.documento SET confirmacao_inicio_cifrada = $2 WHERE id = $1', [
            legadoId,
            protetor.cifrar(Buffer.from(JSON.stringify(confirmacaoAntiga), 'utf8'), {
              schema: 'documentos',
              tabela: 'documento',
              registroId: legadoId,
              campo: 'confirmacao_inicio_cifrada',
            }),
          ]);
          const lidoLegado = rascunhoDofSchema.parse(
            JSON.parse((await leituraAdmin(`/api/v1/documentos/${legadoId}`)).corpo),
          );
          expect(lidoLegado.inicioAjustadoConfirmado).toBe(true);
          const doAutor = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `/api/v1/documentos/${legadoId}`,
            cookie: autor.cookie,
          });
          expect(doAutor.status, doAutor.corpo).toBe(200);
          expect(rascunhoDofSchema.parse(JSON.parse(doAutor.corpo)).inicioAjustadoConfirmado).toBe(true);
          const confirmarAdmin = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: `/api/v1/documentos/${legadoId}/confirmar-inicio`,
            corpo: { revisao: lidoLegado.revisao, confirmar: true },
            ...administrador,
          });
          expect(confirmarAdmin.status, confirmarAdmin.corpo).toBe(403);
        }
        const rota = `/api/v1/documentos/${rascunho.id}`;
        const destinatarioId = porChave('primeiro-coordenador').id;
        const outroCoordenadorId = porChave('segundo-coordenador').id;
        const pedido = { revisao: 3, destinatarioId };
        const rotaPreconferencia = `${rota}/preconferencia`;
        const verificar = async (cookie = autor.cookie) => {
          const resposta = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaPreconferencia, cookie });
          expect(resposta.status, resposta.corpo).toBe(200);
          expect(resposta.corpo).not.toContain(cpf);
          expect(resposta.corpo).not.toContain(bloco.texto);
          return preconferenciaDofSchema.parse(JSON.parse(resposta.corpo));
        };
        expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaPreconferencia })).status).toBe(401);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: rotaPreconferencia,
              cookie: primeiro.cookie,
            })
          ).status,
        ).toBe(404);
        const relatorioInicial = await verificar();
        expect(relatorioInicial).toMatchObject({
          documentoId: rascunho.id,
          revisao: 3,
          status: 'nao_conferido',
          conferenciaDisponivel: true,
        });
        expect(relatorioInicial.bloqueios.map((item) => item.codigo)).toEqual(
          expect.arrayContaining(['variaveis_ausentes', 'variaveis_malformadas', 'campos_referencia_ausentes']),
        );
        for (const codigo of [
          'cpf_indisponivel',
          'cpf_invalido',
          'cpf_hash_inconsistente',
          'matricula_inconsistente',
          'admissao_ausente',
          'admissao_alterada',
          'periodo_inconsistente',
          'regra_incompativel',
          'calculo_invalido',
          'calculo_divergente',
          'processo_ausente',
          'mascaras_ausentes',
          'processo_invalido',
        ])
          expect(relatorioInicial.bloqueios.map((item) => item.codigo)).not.toContain(codigo);
        expect(relatorioInicial.avisos.map((item) => item.codigo)).toEqual(
          expect.arrayContaining(['aprovacao_modelo_nao_verificada', 'regra_provisoria', 'dados_sem_data']),
        );

        const semProcesso = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/documentos',
          corpo: { calculo, admissaoEsperada: '1980-01-01', motivo: 'Segundo rascunho fictício' },
          ...autor,
        });
        expect(semProcesso.status, semProcesso.corpo).toBe(201);
        const idSemProcesso = rascunhoDofSchema.parse(JSON.parse(semProcesso.corpo)).id;
        const relatorioSemProcesso = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${idSemProcesso}/preconferencia`,
          cookie: autor.cookie,
        });
        expect(relatorioSemProcesso.status, relatorioSemProcesso.corpo).toBe(200);
        expect(
          preconferenciaDofSchema.parse(JSON.parse(relatorioSemProcesso.corpo)).bloqueios.map((item) => item.codigo),
        ).toContain('processo_ausente');
        const ajustado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/documentos',
          corpo: {
            calculo: { ...calculo, inicio: '1979-01-01' },
            admissaoEsperada: '1980-01-01',
            motivo: 'Início fictício ajustado',
          },
          ...autor,
        });
        expect(ajustado.status, ajustado.corpo).toBe(201);
        const idAjustado = rascunhoDofSchema.parse(JSON.parse(ajustado.corpo)).id;
        const relatorioAjustado = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${idAjustado}/preconferencia`,
          cookie: autor.cookie,
        });
        expect(relatorioAjustado.status, relatorioAjustado.corpo).toBe(200);
        expect(
          preconferenciaDofSchema.parse(JSON.parse(relatorioAjustado.corpo)).bloqueios.map((item) => item.codigo),
        ).toContain('inicio_ajustado_sem_confirmacao');

        const rotaConfirmarInicio = `/api/v1/documentos/${idAjustado}/confirmar-inicio`;
        const confirmacaoInicial = { revisao: 1, confirmar: true };
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: rotaConfirmarInicio,
              corpo: confirmacaoInicial,
            })
          ).status,
        ).toBe(401);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: rotaConfirmarInicio,
              corpo: confirmacaoInicial,
              cookie: autor.cookie,
            })
          ).status,
        ).toBe(403);
        // Outros perfis podem editar o rascunho (decisão 030), mas só o autor confirma o início (decisão 012).
        for (const chave of ['outro-analista', 'primeiro-coordenador']) {
          expect(
            (
              await requisitarApi(portaHttps, caPem, {
                metodo: 'POST',
                rota: rotaConfirmarInicio,
                corpo: confirmacaoInicial,
                ...sessao(chave),
              })
            ).status,
          ).toBe(403);
        }
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: rotaConfirmarInicio,
              corpo: { revisao: 1, confirmar: false },
              ...autor,
            })
          ).status,
        ).toBe(400);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/confirmar-inicio`,
              corpo: { revisao: 3, confirmar: true },
              ...autor,
            })
          ).status,
        ).toBe(400);
        await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: rotaConfirmarInicio,
              corpo: confirmacaoInicial,
              ...autor,
            })
          ).status,
        ).toBe(409);
        await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
        const escritaDuranteConfirmacao = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await escritaDuranteConfirmacao.connect();
        try {
          await escritaDuranteConfirmacao.query('BEGIN');
          await escritaDuranteConfirmacao.query(
            'UPDATE nucleo.vinculo SET cargo_descricao = cargo_descricao WHERE id = $1',
            [vinculoId],
          );
          const ocupada = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: rotaConfirmarInicio,
            corpo: confirmacaoInicial,
            ...autor,
          });
          expect(ocupada.status, ocupada.corpo).toBe(409);
        } finally {
          await escritaDuranteConfirmacao.query('ROLLBACK');
          await escritaDuranteConfirmacao.end();
        }
        const confirmacoes = await Promise.all(
          [1, 2].map(() =>
            requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: rotaConfirmarInicio,
              corpo: confirmacaoInicial,
              ...autor,
            }),
          ),
        );
        expect(confirmacoes.map((item) => item.status).sort()).toEqual([201, 409]);
        const confirmada = confirmacoes.find((item) => item.status === 201);
        if (!confirmada) throw new Error('Confirmação sintética ausente.');
        expect(rascunhoDofSchema.parse(JSON.parse(confirmada.corpo))).toMatchObject({
          revisao: 2,
          inicioAjustadoConfirmado: true,
          status: 'rascunho',
        });
        const confirmadoJson = JSON.parse(confirmada.corpo);
        expect(rascunhoDofSchema.safeParse({ ...confirmadoJson, admissao: '1981-01-01' }).success).toBe(false);
        expect(
          rascunhoDofSchema.safeParse({
            ...confirmadoJson,
            entrada: { ...confirmadoJson.entrada, inicio: '1980-01-01' },
          }).success,
        ).toBe(false);
        const confirmacaoProtegida = await cliente.query<{ confirmacao_inicio_cifrada: Buffer }>(
          'SELECT confirmacao_inicio_cifrada FROM documentos.documento WHERE id = $1',
          [idAjustado],
        );
        const cifraInicio = confirmacaoProtegida.rows[0].confirmacao_inicio_cifrada;
        expect(cifraInicio.includes(Buffer.from('1979-01-01'))).toBe(false);
        const confirmacaoDecifrada = JSON.parse(
          protetor
            .decifrar(cifraInicio, {
              schema: 'documentos',
              tabela: 'documento',
              registroId: idAjustado,
              campo: 'confirmacao_inicio_cifrada',
            })
            .toString('utf8'),
        );
        expect(confirmacaoDecifrada).toMatchObject({
          inicio: '1979-01-01',
          admissao: '1980-01-01',
          confirmadoPor: porChave('autor').id,
        });
        try {
          const autorIncorreto = protetor.cifrar(
            Buffer.from(
              JSON.stringify({
                ...confirmacaoDecifrada,
                confirmadoPor: porChave('outro-analista').id,
              }),
            ),
            { schema: 'documentos', tabela: 'documento', registroId: idAjustado, campo: 'confirmacao_inicio_cifrada' },
          );
          await cliente.query('UPDATE documentos.documento SET confirmacao_inicio_cifrada = $1 WHERE id = $2', [
            autorIncorreto,
            idAjustado,
          ]);
          const inconsistente = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `/api/v1/documentos/${idAjustado}`,
            cookie: autor.cookie,
          });
          expect(inconsistente.status, inconsistente.corpo).toBe(500);
          expect(inconsistente.corpo).not.toContain('1979-01-01');
        } finally {
          await cliente.query('UPDATE documentos.documento SET confirmacao_inicio_cifrada = $1 WHERE id = $2', [
            cifraInicio,
            idAjustado,
          ]);
        }
        const semBloqueioInicio = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${idAjustado}/preconferencia`,
          cookie: autor.cookie,
        });
        expect(semBloqueioInicio.status, semBloqueioInicio.corpo).toBe(200);
        expect(
          preconferenciaDofSchema.parse(JSON.parse(semBloqueioInicio.corpo)).bloqueios.map((item) => item.codigo),
        ).not.toContain('inicio_ajustado_sem_confirmacao');
        await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
        const fonteDivergente = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${idAjustado}`,
          cookie: autor.cookie,
        });
        expect(rascunhoDofSchema.parse(JSON.parse(fonteDivergente.corpo)).inicioAjustadoConfirmado).toBe(false);
        await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
        const processoAjustado = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: `/api/v1/documentos/${idAjustado}/processo`,
          corpo: { revisao: 2, processo: '1234/5678', motivo: 'Processo fictício' },
          ...autor,
        });
        expect(processoAjustado.status, processoAjustado.corpo).toBe(200);
        expect(rascunhoDofSchema.parse(JSON.parse(processoAjustado.corpo)).inicioAjustadoConfirmado).toBe(true);
        const alterarAjustado = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: `/api/v1/documentos/${idAjustado}`,
          corpo: {
            revisao: 3,
            calculo: {
              ...calculo,
              inicio: '1979-01-01',
              anos: anos.map((item, indice) => (indice === 0 ? { ...item, faltas: 1 } : item)),
            },
            admissaoEsperada: '1980-01-01',
            motivo: 'Correção sintética',
          },
          ...autor,
        });
        expect(alterarAjustado.status, alterarAjustado.corpo).toBe(200);
        expect(rascunhoDofSchema.parse(JSON.parse(alterarAjustado.corpo))).toMatchObject({
          revisao: 4,
          inicioAjustadoConfirmado: false,
        });
        expect(
          (
            await cliente.query('SELECT confirmacao_inicio_cifrada FROM documentos.documento WHERE id = $1', [
              idAjustado,
            ])
          ).rows[0].confirmacao_inicio_cifrada,
        ).toBeNull();
        const aposEdicao = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${idAjustado}/preconferencia`,
          cookie: autor.cookie,
        });
        expect(
          preconferenciaDofSchema.parse(JSON.parse(aposEdicao.corpo)).bloqueios.map((item) => item.codigo),
        ).toContain('inicio_ajustado_sem_confirmacao');
        const reconfirmacao = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: rotaConfirmarInicio,
          corpo: { revisao: 4, confirmar: true },
          ...autor,
        });
        expect(reconfirmacao.status, reconfirmacao.corpo).toBe(201);
        const ajustadoEncaminhado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `/api/v1/documentos/${idAjustado}/encaminhar`,
          corpo: { revisao: 5, destinatarioId },
          ...autor,
        });
        expect(ajustadoEncaminhado.status, ajustadoEncaminhado.corpo).toBe(201);
        expect(rascunhoDofSchema.parse(JSON.parse(ajustadoEncaminhado.corpo))).toMatchObject({
          revisao: 6,
          inicioAjustadoConfirmado: true,
        });
        const recebidoAjustado = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/documentos/${idAjustado}`,
          cookie: primeiro.cookie,
        });
        expect(rascunhoDofSchema.parse(JSON.parse(recebidoAjustado.corpo)).inicioAjustadoConfirmado).toBe(true);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: rotaConfirmarInicio,
              corpo: { revisao: 6, confirmar: true },
              ...autor,
            })
          ).status,
        ).toBe(409);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: rotaConfirmarInicio,
              corpo: { revisao: 6, confirmar: true },
              ...primeiro,
            })
          ).status,
        ).toBe(403);
        const ajustadoRecolhido = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `/api/v1/documentos/${idAjustado}/recolher`,
          corpo: { revisao: 6, motivo: 'Recolhimento fictício' },
          ...autor,
        });
        expect(ajustadoRecolhido.status, ajustadoRecolhido.corpo).toBe(201);
        expect(rascunhoDofSchema.parse(JSON.parse(ajustadoRecolhido.corpo))).toMatchObject({
          revisao: 7,
          inicioAjustadoConfirmado: true,
          encaminhamento: null,
        });
        const eventosInicio = await cliente.query<{ acao: string }>(
          'SELECT acao FROM seguranca.auditoria WHERE entidade_id = $1',
          [idAjustado],
        );
        expect(eventosInicio.rows.map((item) => item.acao)).toEqual(
          expect.arrayContaining(['inicio_ajustado_confirmado', 'confirmacao_inicio_fonte_ocupada']),
        );

        const cifraCpf = protetor.cifrar(Buffer.from(cpf, 'ascii'), {
          schema: 'nucleo',
          tabela: 'pessoa',
          registroId: pessoaId,
          campo: 'cpf_cifrado',
        });
        try {
          await cliente.query('UPDATE nucleo.pessoa SET cpf_hash = $1 WHERE id = $2', [randomBytes(32), pessoaId]);
          expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('cpf_hash_inconsistente');
          await cliente.query('UPDATE nucleo.pessoa SET cpf_hash = $1, cpf_cifrado = $2 WHERE id = $3', [
            protetor.hashCpf(cpf),
            protetor.cifrar(Buffer.from('00000000000', 'ascii'), {
              schema: 'nucleo',
              tabela: 'pessoa',
              registroId: pessoaId,
              campo: 'cpf_cifrado',
            }),
            pessoaId,
          ]);
          expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('cpf_invalido');
          await cliente.query('UPDATE nucleo.pessoa SET cpf_cifrado = $1 WHERE id = $2', [
            Buffer.from('corrompido'),
            pessoaId,
          ]);
          expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('cpf_indisponivel');
        } finally {
          await cliente.query('UPDATE nucleo.pessoa SET cpf_hash = $1, cpf_cifrado = $2 WHERE id = $3', [
            protetor.hashCpf(cpf),
            cifraCpf,
            pessoaId,
          ]);
        }
        const nomeMaeFicticio = 'Filiação sintética protegida';
        const contextoMae = {
          schema: 'nucleo' as const,
          tabela: 'pessoa',
          registroId: pessoaId,
          campo: 'nome_mae_cifrado',
        };
        const cifrarMae = (valor: Buffer) => protetor.cifrar(valor, contextoMae);
        try {
          await cliente.query('UPDATE nucleo.pessoa SET nome_mae_cifrado = $1 WHERE id = $2', [
            cifrarMae(Buffer.from(nomeMaeFicticio, 'utf8')),
            pessoaId,
          ]);
          const maeValida = await verificar();
          expect(maeValida.bloqueios.map((item) => item.codigo)).not.toContain('nome_mae_indisponivel');
          expect(maeValida.bloqueios.map((item) => item.codigo)).not.toContain('nome_mae_invalido');
          expect(JSON.stringify(maeValida)).not.toContain(nomeMaeFicticio);
          expect(
            maeValida.bloqueios.find((item) => item.codigo === 'campos_referencia_ausentes')?.mensagem,
          ).not.toContain('nome da mãe');
          const casosMae = [
            { valor: Buffer.alloc(0), codigo: 'nome_mae_indisponivel' },
            {
              valor: protetor.cifrar(Buffer.from(nomeMaeFicticio), { ...contextoMae, registroId: randomUUID() }),
              codigo: 'nome_mae_indisponivel',
            },
            { valor: cifrarMae(Buffer.from([0xc3, 0x28])), codigo: 'nome_mae_invalido' },
            { valor: cifrarMae(Buffer.from('   ')), codigo: 'nome_mae_invalido' },
            { valor: cifrarMae(Buffer.from('Nome\u0000fictício')), codigo: 'nome_mae_invalido' },
            { valor: cifrarMae(Buffer.from('a'.repeat(2001))), codigo: 'nome_mae_invalido' },
          ];
          for (const caso of casosMae) {
            await cliente.query('UPDATE nucleo.pessoa SET nome_mae_cifrado = $1 WHERE id = $2', [caso.valor, pessoaId]);
            const relatorio = await verificar();
            expect(relatorio.bloqueios.map((item) => item.codigo)).toContain(caso.codigo);
            expect(
              relatorio.bloqueios.find((item) => item.codigo === 'campos_referencia_ausentes')?.mensagem,
            ).not.toContain('nome da mãe');
            expect(JSON.stringify(relatorio)).not.toContain(nomeMaeFicticio);
          }
        } finally {
          await cliente.query('UPDATE nucleo.pessoa SET nome_mae_cifrado = NULL WHERE id = $1', [pessoaId]);
        }
        expect(
          (await verificar()).bloqueios.find((item) => item.codigo === 'campos_referencia_ausentes')?.mensagem,
        ).toContain('nome da mãe');
        await cliente.query("UPDATE nucleo.pessoa SET data_nascimento = '1990-01-01' WHERE id = $1", [pessoaId]);
        expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('nascimento_inconsistente');
        await cliente.query("UPDATE nucleo.pessoa SET data_nascimento = '1958-03-02' WHERE id = $1", [pessoaId]);
        // A matrícula do rascunho vem do próprio vínculo (chave matrícula + número), então não diverge da fonte.
        await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
        expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('admissao_alterada');
        await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
        // A data da fonte é a conclusão da carga que gravou o vínculo (sem campo de origem no vínculo).
        const cargaId = randomUUID();
        await cliente.query(
          `
          INSERT INTO importacao.carga (id, canal, modo, situacao, concluida_em) VALUES ($1, 'api', 'incremental', 'gravada', now())
        `,
          [cargaId],
        );
        await cliente.query('UPDATE nucleo.vinculo SET carga_id = $1 WHERE id = $2', [cargaId, vinculoId]);
        await cliente.query("UPDATE importacao.carga SET concluida_em = now() - interval '25 hours' WHERE id = $1", [
          cargaId,
        ]);
        expect((await verificar()).avisos.map((item) => item.codigo)).toContain('dados_antigos');
        await cliente.query("UPDATE importacao.carga SET concluida_em = now() + interval '1 hour' WHERE id = $1", [
          cargaId,
        ]);
        expect((await verificar()).avisos.map((item) => item.codigo)).toContain('data_fonte_futura');
        await cliente.query('UPDATE importacao.carga SET concluida_em = now() WHERE id = $1', [cargaId]);
        expect((await verificar()).avisos.map((item) => item.codigo)).not.toContain('dados_antigos');
        await cliente.query("UPDATE documentos.documento_periodo SET fim = '2024-12-30' WHERE documento_id = $1", [
          rascunho.id,
        ]);
        expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('periodo_inconsistente');
        await cliente.query("UPDATE documentos.documento_periodo SET fim = '2024-12-31' WHERE documento_id = $1", [
          rascunho.id,
        ]);

        const protegido = await cliente.query<{ entrada_cifrada: Buffer; resultado_calculo_cifrado: Buffer }>(
          `
          SELECT entrada_cifrada, resultado_calculo_cifrado FROM documentos.documento WHERE id = $1
        `,
          [rascunho.id],
        );
        const anterior = protegido.rows[0];
        const resultadoSalvo = rascunhoDofSchema.parse(JSON.parse(processo.corpo)).resultado;
        const divergente = {
          ...resultadoSalvo,
          totais: { ...resultadoSalvo.totais, diasBrutos: resultadoSalvo.totais.diasBrutos + 1 },
        };
        try {
          await cliente.query('UPDATE documentos.documento SET resultado_calculo_cifrado = $1 WHERE id = $2', [
            protetor.cifrar(Buffer.from(JSON.stringify(divergente)), {
              schema: 'documentos',
              tabela: 'documento',
              registroId: rascunho.id,
              campo: 'resultado_calculo_cifrado',
            }),
            rascunho.id,
          ]);
          expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('calculo_divergente');
          await cliente.query(
            'UPDATE documentos.documento SET resultado_calculo_cifrado = $1, entrada_cifrada = $2 WHERE id = $3',
            [
              anterior.resultado_calculo_cifrado,
              protetor.cifrar(
                Buffer.from(
                  JSON.stringify({
                    ...calculo,
                    anos: anos.map((item, indice) => (indice === 0 ? { ...item, faltas: 999 } : item)),
                  }),
                ),
                {
                  schema: 'documentos',
                  tabela: 'documento',
                  registroId: rascunho.id,
                  campo: 'entrada_cifrada',
                },
              ),
              rascunho.id,
            ],
          );
          expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('calculo_invalido');
        } finally {
          await cliente.query(
            'UPDATE documentos.documento SET resultado_calculo_cifrado = $1, entrada_cifrada = $2 WHERE id = $3',
            [anterior.resultado_calculo_cifrado, anterior.entrada_cifrada, rascunho.id],
          );
        }

        const regraAnterior = await cliente.query<{ id: string }>(
          `
          INSERT INTO documentos.regra_versao (codigo, versao, configuracao, evidencia, vigente_de)
          VALUES ($1, 'versao-sintetica-antiga', '{}'::jsonb, 'formula', CURRENT_DATE) RETURNING id
        `,
          [resultadoSalvo.regra.codigo],
        );
        const regraOriginal = await cliente.query<{ regra_versao_id: string }>(
          'SELECT regra_versao_id FROM documentos.documento WHERE id = $1',
          [rascunho.id],
        );
        try {
          const resultadoAntigo = {
            ...resultadoSalvo,
            regra: { ...resultadoSalvo.regra, versao: 'versao-sintetica-antiga' },
          };
          await cliente.query(
            'UPDATE documentos.documento SET regra_versao_id = $1, resultado_calculo_cifrado = $2 WHERE id = $3',
            [
              regraAnterior.rows[0].id,
              protetor.cifrar(Buffer.from(JSON.stringify(resultadoAntigo)), {
                schema: 'documentos',
                tabela: 'documento',
                registroId: rascunho.id,
                campo: 'resultado_calculo_cifrado',
              }),
              rascunho.id,
            ],
          );
          expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('regra_incompativel');
        } finally {
          await cliente.query(
            'UPDATE documentos.documento SET regra_versao_id = $1, resultado_calculo_cifrado = $2 WHERE id = $3',
            [regraOriginal.rows[0].regra_versao_id, anterior.resultado_calculo_cifrado, rascunho.id],
          );
        }

        const escritorFonte = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await escritorFonte.connect();
        try {
          await escritorFonte.query('BEGIN');
          await escritorFonte.query('UPDATE nucleo.vinculo SET cargo_descricao = cargo_descricao WHERE id = $1', [
            vinculoId,
          ]);
          const ocupada = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: rotaPreconferencia,
            cookie: autor.cookie,
          });
          expect(ocupada.status, ocupada.corpo).toBe(409);
          expect(ocupada.corpo).toContain('fonte está sendo atualizada');
        } finally {
          await escritorFonte.query('ROLLBACK');
          await escritorFonte.end();
        }
        const leitorFonte = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_aplicativo',
          password: senhaAplicativo,
        });
        const inseridor = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await leitorFonte.connect();
        await inseridor.connect();
        let leitorConfirmado = false;
        try {
          await leitorFonte.query('BEGIN');
          const bloqueio = await leitorFonte.query<{ obtido: boolean }>(
            'SELECT pg_try_advisory_xact_lock_shared($1, $2) AS obtido',
            [...CHAVE_BLOQUEIO_FONTE_DOF],
          );
          expect(bloqueio.rows[0].obtido).toBe(true);
          let insercaoFinalizada = false;
          // Um segundo vínculo da mesma matrícula espera a leitura da fonte terminar.
          const insercao = inseridor.query(
            `
            INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao,
              cargo_codigo, cargo_descricao)
            VALUES ('ENC-1', 2, $1, 'ATIVO', 'Regime fictício', '2001-01-01', 'C1', 'Cargo fictício')
          `,
            [pessoaId],
          );
          void insercao.then(
            () => {
              insercaoFinalizada = true;
            },
            () => {
              insercaoFinalizada = true;
            },
          );
          await delay(200);
          expect(insercaoFinalizada).toBe(false);
          await leitorFonte.query('COMMIT');
          leitorConfirmado = true;
          await insercao;
          // O rascunho continua preso ao seu vínculo (matrícula + número); o novo vínculo não o afeta.
          expect((await verificar()).bloqueios.map((item) => item.codigo)).not.toContain('matricula_inconsistente');
        } finally {
          if (!leitorConfirmado) await leitorFonte.query('ROLLBACK');
          await leitorFonte.end();
          await inseridor.end();
        }

        for (const caso of [
          { nome: 'sem-mascara', processos: undefined, bloqueio: 'mascaras_ausentes' },
          { nome: 'mascara-incompativel', processos: { mascaras: ['##-####'] }, bloqueio: 'processo_invalido' },
        ]) {
          const portaAlternativa = await portaLivre();
          const arquivoAlternativo = path.join(temporario, `config-preconferencia-${caso.nome}.json`);
          await writeFile(
            arquivoAlternativo,
            JSON.stringify({ ...config, porta: portaAlternativa, processos: caso.processos }),
          );
          const encerrarAlternativo = await iniciarServico(portaAlternativa, caPem, arquivoAlternativo);
          try {
            const respostaAlternativa = await requisitarApi(portaAlternativa, caPem, {
              metodo: 'GET',
              rota: rotaPreconferencia,
              cookie: autor.cookie,
            });
            expect(respostaAlternativa.status, respostaAlternativa.corpo).toBe(200);
            expect(
              preconferenciaDofSchema.parse(JSON.parse(respostaAlternativa.corpo)).bloqueios.map((item) => item.codigo),
            ).toContain(caso.bloqueio);
          } finally {
            await encerrarAlternativo();
          }
        }
        expect(
          (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/documentos/encaminhados' })).status,
        ).toBe(401);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: '/api/v1/documentos/encaminhados',
              cookie: autor.cookie,
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/encaminhar`,
              corpo: pedido,
              cookie: autor.cookie,
            })
          ).status,
        ).toBe(403);
        const candidatos = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: '/api/v1/documentos/coordenadores?limite=50',
          cookie: autor.cookie,
        });
        expect(candidatos.status, candidatos.corpo).toBe(200);
        const coordenadores = paginaCoordenadoresDofSchema.parse(JSON.parse(candidatos.corpo)).itens;
        expect(coordenadores.map((item) => item.id)).toEqual(
          expect.arrayContaining([destinatarioId, outroCoordenadorId]),
        );
        expect(coordenadores.map((item) => item.id)).not.toContain(porChave('outro-analista').id);
        for (const invalido of [
          { ...pedido, destinatarioId: porChave('outro-analista').id },
          { ...pedido, destinatarioId: porChave('autor').id },
          { ...pedido, destinatarioId: randomUUID() },
          { ...pedido, status: 'conferido' },
        ]) {
          expect(
            (
              await requisitarApi(portaHttps, caPem, {
                metodo: 'POST',
                rota: `${rota}/encaminhar`,
                corpo: invalido,
                ...autor,
              })
            ).status,
          ).toBe(400);
        }
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/encaminhar`,
              corpo: pedido,
              ...sessao('outro-analista'),
            })
          ).status,
        ).toBe(404);
        const enviado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `${rota}/encaminhar`,
          corpo: pedido,
          ...autor,
        });
        expect(enviado.status, enviado.corpo).toBe(201);
        expect(rascunhoDofSchema.parse(JSON.parse(enviado.corpo))).toMatchObject({
          status: 'rascunho',
          revisao: 4,
          encaminhamento: { destinatarioId, destinatarioDisponivel: true },
        });
        const recebidos = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: '/api/v1/documentos/encaminhados',
          cookie: primeiro.cookie,
        });
        expect(
          paginaEncaminhamentosDofSchema.parse(JSON.parse(recebidos.corpo)).itens.map((item) => item.id),
        ).toContain(rascunho.id);
        const outrosRecebidos = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: '/api/v1/documentos/encaminhados',
          cookie: segundo.cookie,
        });
        expect(
          paginaEncaminhamentosDofSchema.parse(JSON.parse(outrosRecebidos.corpo)).itens.map((item) => item.id),
        ).not.toContain(rascunho.id);
        const recebido = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: primeiro.cookie });
        expect(recebido.status, recebido.corpo).toBe(200);
        expect(rascunhoDofSchema.parse(JSON.parse(recebido.corpo)).resultado.periodo.linhas).toHaveLength(45);
        expect((await verificar(primeiro.cookie)).revisao).toBe(4);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: rotaPreconferencia,
              cookie: segundo.cookie,
            })
          ).status,
        ).toBe(404);
        const previa = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `${rota}/previa`,
          cookie: primeiro.cookie,
        });
        expect(previa.status, previa.corpo).toBe(200);
        expect(previa.headers['x-sisdoc-revisao']).toBe('4');
        expect(previa.corpo).toContain('Bloco fictício');
        const dadosRecebidos = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `${rota}/dados-previa`,
          cookie: primeiro.cookie,
        });
        expect(dadosRecebidos.status, dadosRecebidos.corpo).toBe(200);
        expect(dadosFontePreviaDofSchema.parse(JSON.parse(dadosRecebidos.corpo))).toMatchObject({
          documentoId: rascunho.id,
          revisao: 4,
          cpf,
        });
        // Decisão 030: outros perfis consultam o rascunho; a edição segue bloqueada pelo encaminhamento ativo (409).
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: `${rota}/dados-previa`,
              cookie: segundo.cookie,
            })
          ).status,
        ).toBe(200);
        expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: segundo.cookie })).status).toBe(
          200,
        );
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota,
              cookie: sessao('outro-analista').cookie,
            })
          ).status,
        ).toBe(200);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/recolher`,
              corpo: { revisao: 4, motivo: 'Tentativa indevida' },
              ...primeiro,
            })
          ).status,
        ).toBe(404);
        for (const alteracao of [
          { rota, corpo: { revisao: 4, calculo, admissaoEsperada: '1980-01-01', motivo: 'Tentativa' } },
          {
            rota: `${rota}/blocos`,
            corpo: { revisao: 4, blocos: [{ ...bloco, texto: 'Alteração' }], motivo: 'Tentativa' },
          },
          { rota: `${rota}/processo`, corpo: { revisao: 4, processo: '4321/8765', motivo: 'Tentativa' } },
        ]) {
          expect((await requisitarApi(portaHttps, caPem, { metodo: 'PATCH', ...alteracao, ...autor })).status).toBe(
            409,
          );
          expect((await requisitarApi(portaHttps, caPem, { metodo: 'PATCH', ...alteracao, ...primeiro })).status).toBe(
            409,
          );
        }
        const aplicativo = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_aplicativo',
          password: senhaAplicativo,
        });
        await aplicativo.connect();
        try {
          await aplicativo.query('BEGIN');
          await rejeitarSql(
            aplicativo,
            'UPDATE documentos.documento SET entrada_cifrada = $1 WHERE id = $2',
            [Buffer.from('alteração fictícia'), rascunho.id],
            '55000',
          );
          await rejeitarSql(
            aplicativo,
            'UPDATE documentos.documento SET processo_cifrado = $1 WHERE id = $2',
            [Buffer.from('alteração fictícia'), rascunho.id],
            '55000',
          );
          await rejeitarSql(
            aplicativo,
            'UPDATE documentos.documento SET confirmacao_inicio_cifrada = $1 WHERE id = $2',
            [Buffer.from('confirmação fictícia'), rascunho.id],
            '55000',
          );
          await rejeitarSql(
            aplicativo,
            'UPDATE documentos.documento_periodo SET fim = fim WHERE documento_id = $1',
            [rascunho.id],
            '55000',
          );
          await rejeitarSql(
            aplicativo,
            'UPDATE documentos.documento_bloco SET ativo = false WHERE id = $1',
            [bloco.id],
            '55000',
          );
          await aplicativo.query('ROLLBACK');
        } finally {
          await aplicativo.end();
        }
        await cliente.query("UPDATE seguranca.usuario SET papel = 'analista' WHERE id = $1", [destinatarioId]);
        try {
          expect(
            (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: primeiro.cookie })).status,
          ).toBe(200);
          expect(
            (
              await requisitarApi(portaHttps, caPem, {
                metodo: 'GET',
                rota: rotaPreconferencia,
                cookie: primeiro.cookie,
              })
            ).status,
          ).toBe(404);
          expect(
            (
              await requisitarApi(portaHttps, caPem, {
                metodo: 'GET',
                rota: `${rota}/dados-previa`,
                cookie: primeiro.cookie,
              })
            ).status,
          ).toBe(200);
          expect(
            (
              await requisitarApi(portaHttps, caPem, {
                metodo: 'GET',
                rota: '/api/v1/documentos/encaminhados',
                cookie: primeiro.cookie,
              })
            ).status,
          ).toBe(403);
          const indisponivel = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: autor.cookie });
          expect(rascunhoDofSchema.parse(JSON.parse(indisponivel.corpo)).encaminhamento?.destinatarioDisponivel).toBe(
            false,
          );
        } finally {
          await cliente.query("UPDATE seguranca.usuario SET papel = 'coordenador' WHERE id = $1", [destinatarioId]);
        }
        const motivo = 'Necessário corrigir dados fictícios';
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/recolher`,
              corpo: { revisao: 4, motivo: ' ' },
              ...autor,
            })
          ).status,
        ).toBe(400);
        const recolhido = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `${rota}/recolher`,
          corpo: { revisao: 4, motivo },
          ...autor,
        });
        expect(recolhido.status, recolhido.corpo).toBe(201);
        expect(rascunhoDofSchema.parse(JSON.parse(recolhido.corpo))).toMatchObject({
          revisao: 5,
          encaminhamento: null,
        });
        expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: primeiro.cookie })).status).toBe(
          200,
        );
        const historico = await cliente.query<{ id: string; motivo_cifrado: Buffer }>(
          `
          SELECT id, motivo_cifrado FROM documentos.encaminhamento_dof WHERE documento_id = $1
        `,
          [rascunho.id],
        );
        expect(historico.rows).toHaveLength(1);
        expect(historico.rows[0].motivo_cifrado.includes(Buffer.from(motivo))).toBe(false);
        expect(
          JSON.parse(
            protetor
              .decifrar(historico.rows[0].motivo_cifrado, {
                schema: 'documentos',
                tabela: 'encaminhamento_dof',
                registroId: historico.rows[0].id,
                campo: 'motivo_cifrado',
              })
              .toString('utf8'),
          ),
        ).toBe(motivo);
        await cliente.query('BEGIN');
        try {
          await rejeitarSql(
            cliente,
            'UPDATE documentos.encaminhamento_dof SET motivo_cifrado = $1 WHERE id = $2',
            [Buffer.from('alteração fictícia'), historico.rows[0].id],
            '55000',
          );
          await rejeitarSql(
            cliente,
            'DELETE FROM documentos.encaminhamento_dof WHERE id = $1',
            [historico.rows[0].id],
            '55000',
          );
          await rejeitarSql(cliente, 'TRUNCATE documentos.encaminhamento_dof', [], '55000');
        } finally {
          await cliente.query('ROLLBACK');
        }
        const usuarioOcupado = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await usuarioOcupado.connect();
        try {
          await usuarioOcupado.query('BEGIN');
          await usuarioOcupado.query('SELECT id FROM seguranca.usuario WHERE id = $1 FOR UPDATE', [destinatarioId]);
          const ocupado = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: `${rota}/encaminhar`,
            corpo: { revisao: 5, destinatarioId },
            ...autor,
          });
          expect(ocupado.status, ocupado.corpo).toBe(409);
          expect(ocupado.corpo).toContain('destinatário está em outra operação');
        } finally {
          await usuarioOcupado.query('ROLLBACK');
          await usuarioOcupado.end();
        }
        const concorrentes = await Promise.all(
          [destinatarioId, outroCoordenadorId].map((destino) =>
            requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/encaminhar`,
              corpo: { revisao: 5, destinatarioId: destino },
              ...autor,
            }),
          ),
        );
        expect(concorrentes.map((resposta) => resposta.status).sort()).toEqual([201, 409]);
        const vencedor = concorrentes.find((resposta) => resposta.status === 201);
        if (!vencedor) throw new Error('Encaminhamento concorrente sintético ausente.');
        const ativo = rascunhoDofSchema.parse(JSON.parse(vencedor.corpo));
        const destinatarioAtivo = ativo.encaminhamento?.destinatarioId;
        if (!destinatarioAtivo) throw new Error('Destinatário sintético ausente.');
        const receptor = destinatarioAtivo === destinatarioId ? primeiro : segundo;
        const bloqueador = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await bloqueador.connect();
        let confirmado = false;
        try {
          await bloqueador.query('BEGIN');
          await bloqueador.query('SELECT id FROM documentos.documento WHERE id = $1 FOR UPDATE', [rascunho.id]);
          const encaminhamentoAtivo = await bloqueador.query<{ id: string }>(
            `
            SELECT id FROM documentos.encaminhamento_dof WHERE documento_id = $1 AND recolhido_em IS NULL
          `,
            [rascunho.id],
          );
          const encaminhamentoId = encaminhamentoAtivo.rows[0].id;
          await bloqueador.query(
            `
            UPDATE documentos.encaminhamento_dof SET recolhido_por = $1, recolhido_em = now(), motivo_cifrado = $2 WHERE id = $3
          `,
            [
              porChave('autor').id,
              protetor.cifrar(Buffer.from(JSON.stringify('Recolhimento concorrente fictício')), {
                schema: 'documentos',
                tabela: 'encaminhamento_dof',
                registroId: encaminhamentoId,
                campo: 'motivo_cifrado',
              }),
              encaminhamentoId,
            ],
          );
          await bloqueador.query('UPDATE documentos.documento SET revisao = revisao + 1 WHERE id = $1', [rascunho.id]);
          let leituraFinalizada = false;
          const leitura = requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: receptor.cookie });
          void leitura.then(
            () => {
              leituraFinalizada = true;
            },
            () => {
              leituraFinalizada = true;
            },
          );
          await delay(200);
          expect(leituraFinalizada).toBe(false);
          await bloqueador.query('COMMIT');
          confirmado = true;
          const resposta = await leitura;
          expect(resposta.status, resposta.corpo).toBe(200);
        } finally {
          if (!confirmado) await bloqueador.query('ROLLBACK');
          await bloqueador.end();
        }
        const eventos = await cliente.query<{ acao: string; detalhes: unknown }>(
          `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1
        `,
          [rascunho.id],
        );
        expect(eventos.rows.map((evento) => evento.acao)).toEqual(
          expect.arrayContaining([
            'rascunho_encaminhado',
            'rascunho_recolhido',
            'rascunho_aberto',
            'previa_dof_aberta',
            'preconferencia_verificada',
            'preconferencia_fonte_ocupada',
          ]),
        );
        expect(JSON.stringify(eventos.rows)).not.toContain(motivo);
        expect(JSON.stringify(eventos.rows)).not.toContain(cpf);
        expect(
          (await cliente.query('SELECT count(*) FROM documentos.emissao WHERE documento_id = $1', [rascunho.id]))
            .rows[0].count,
        ).toBe('0');

        const gravador = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_aplicativo',
          password: senhaAplicativo,
        });
        const encaminhador = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await gravador.connect();
        await encaminhador.connect();
        let encaminhamentoConfirmado = false;
        try {
          await encaminhador.query('BEGIN');
          await encaminhador.query('SELECT id FROM documentos.documento WHERE id = $1 FOR UPDATE', [rascunho.id]);
          await encaminhador.query(
            `
            INSERT INTO documentos.encaminhamento_dof (id, documento_id, encaminhado_por, destinatario_id)
            VALUES ($1, $2, $3, $4)
          `,
            [randomUUID(), rascunho.id, porChave('autor').id, destinatarioId],
          );
          let alteracaoFinalizada = false;
          const alteracao = gravador.query(
            `
            UPDATE documentos.documento_periodo SET fim = '2024-12-30' WHERE documento_id = $1
          `,
            [rascunho.id],
          );
          void alteracao.then(
            () => {
              alteracaoFinalizada = true;
            },
            () => {
              alteracaoFinalizada = true;
            },
          );
          await delay(200);
          expect(alteracaoFinalizada).toBe(false);
          await encaminhador.query('COMMIT');
          encaminhamentoConfirmado = true;
          await expect(alteracao).rejects.toMatchObject({ code: '55000' });
          expect(
            (
              await cliente.query(
                `
            SELECT to_char(fim, 'YYYY-MM-DD') AS fim FROM documentos.documento_periodo WHERE documento_id = $1
          `,
                [rascunho.id],
              )
            ).rows[0].fim,
          ).toBe('2024-12-31');
        } finally {
          if (!encaminhamentoConfirmado) await encaminhador.query('ROLLBACK');
          await gravador.end();
          await encaminhador.end();
        }
        const abertoParaDevolucao = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota,
          cookie: autor.cookie,
        });
        const antesDeDevolver = rascunhoDofSchema.parse(JSON.parse(abertoParaDevolucao.corpo));
        expect(antesDeDevolver.encaminhamento?.destinatarioId).toBe(destinatarioId);
        const rotaUltimaDevolucao = `${rota}/ultima-devolucao`;
        const semDevolucao = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: rotaUltimaDevolucao,
          cookie: autor.cookie,
        });
        expect(semDevolucao.status, semDevolucao.corpo).toBe(200);
        expect(ultimaDevolucaoDofSchema.parse(JSON.parse(semDevolucao.corpo))).toEqual({
          documentoId: rascunho.id,
          revisao: antesDeDevolver.revisao,
          devolucao: null,
        });
        expect(semDevolucao.headers['cache-control']).toContain('no-store');
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: rotaUltimaDevolucao,
              cookie: primeiro.cookie,
            })
          ).status,
        ).toBe(200);
        // Fatia 5 (contracts/dtc-encaminhamento-e-devolucao.md §2): só quem participa do documento lê o motivo;
        // o destinatário do encaminhamento participa, outro analista não.
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: rotaUltimaDevolucao,
              cookie: sessao('outro-analista').cookie,
            })
          ).status,
        ).toBe(403);
        const motivoDevolucao = 'Ajuste fictício: revisar a data e os lançamentos.';
        const pedidoDevolucao = { revisao: antesDeDevolver.revisao, motivo: motivoDevolucao };
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/devolver`,
              corpo: pedidoDevolucao,
              ...autor,
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/devolver`,
              corpo: pedidoDevolucao,
              ...segundo,
            })
          ).status,
        ).toBe(404);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/devolver`,
              corpo: pedidoDevolucao,
              cookie: primeiro.cookie,
            })
          ).status,
        ).toBe(403);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/devolver`,
              corpo: { ...pedidoDevolucao, motivo: ' ' },
              ...primeiro,
            })
          ).status,
        ).toBe(400);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/devolver`,
              corpo: { ...pedidoDevolucao, revisao: antesDeDevolver.revisao - 1 },
              ...primeiro,
            })
          ).status,
        ).toBe(409);

        const encaminhamentoParaDevolver = await cliente.query<{ id: string }>(
          `
          SELECT id FROM documentos.encaminhamento_dof WHERE documento_id = $1 AND recolhido_em IS NULL
        `,
          [rascunho.id],
        );
        const idEncaminhamento = encaminhamentoParaDevolver.rows[0].id;
        const tentativaSql = `
          UPDATE documentos.encaminhamento_dof
          SET recolhido_por = $1, recolhido_em = now(), motivo_cifrado = $2 WHERE id = $3
        `;
        await cliente.query('BEGIN');
        try {
          await rejeitarSql(
            cliente,
            tentativaSql,
            [outroCoordenadorId, Buffer.from('teste'), idEncaminhamento],
            '55000',
          );
          await cliente.query("UPDATE seguranca.usuario SET papel = 'analista' WHERE id = $1", [destinatarioId]);
          await rejeitarSql(cliente, tentativaSql, [destinatarioId, Buffer.from('teste'), idEncaminhamento], '23514');
        } finally {
          await cliente.query('ROLLBACK');
        }

        const devolvido = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `${rota}/devolver`,
          corpo: pedidoDevolucao,
          ...primeiro,
        });
        expect(devolvido.status, devolvido.corpo).toBe(201);
        expect(resultadoDevolucaoDofSchema.parse(JSON.parse(devolvido.corpo))).toMatchObject({
          documentoId: rascunho.id,
          revisao: antesDeDevolver.revisao + 1,
        });
        expect(devolvido.corpo).not.toContain(motivoDevolucao);
        expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: primeiro.cookie })).status).toBe(
          200,
        );
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/devolver`,
              corpo: pedidoDevolucao,
              ...primeiro,
            })
          ).status,
        ).toBe(404);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/recolher`,
              corpo: { revisao: antesDeDevolver.revisao + 1, motivo: 'Recolhimento tardio fictício' },
              ...autor,
            })
          ).status,
        ).toBe(409);
        const consultaDevolucao = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: rotaUltimaDevolucao,
          cookie: autor.cookie,
        });
        expect(consultaDevolucao.status, consultaDevolucao.corpo).toBe(200);
        expect(ultimaDevolucaoDofSchema.parse(JSON.parse(consultaDevolucao.corpo))).toMatchObject({
          documentoId: rascunho.id,
          revisao: antesDeDevolver.revisao + 1,
          devolucao: { coordenadorNome: 'Usuário fictício primeiro-coordenador', motivo: motivoDevolucao },
        });
        const registroDevolucao = await cliente.query<{
          recolhido_por: string;
          motivo_cifrado: Buffer;
        }>('SELECT recolhido_por, motivo_cifrado FROM documentos.encaminhamento_dof WHERE id = $1', [idEncaminhamento]);
        expect(registroDevolucao.rows[0].recolhido_por).toBe(destinatarioId);
        expect(registroDevolucao.rows[0].motivo_cifrado.includes(Buffer.from(motivoDevolucao))).toBe(false);
        expect(
          JSON.parse(
            protetor
              .decifrar(registroDevolucao.rows[0].motivo_cifrado, {
                schema: 'documentos',
                tabela: 'encaminhamento_dof',
                registroId: idEncaminhamento,
                campo: 'motivo_cifrado',
              })
              .toString('utf8'),
          ),
        ).toBe(motivoDevolucao);
        await cliente.query('BEGIN');
        try {
          await rejeitarSql(cliente, tentativaSql, [destinatarioId, Buffer.from('novo'), idEncaminhamento], '55000');
        } finally {
          await cliente.query('ROLLBACK');
        }
        const rascunhoDevolvido = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: autor.cookie });
        expect(rascunhoDofSchema.parse(JSON.parse(rascunhoDevolvido.corpo))).toMatchObject({
          revisao: antesDeDevolver.revisao + 1,
          status: 'rascunho',
          encaminhamento: null,
        });
        const alteradoDepois = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: `${rota}/processo`,
          corpo: { revisao: antesDeDevolver.revisao + 1, processo: '4321/8765', motivo: 'Ajuste fictício solicitado' },
          ...autor,
        });
        expect(alteradoDepois.status, alteradoDepois.corpo).toBe(200);
        const depoisDoAjuste = rascunhoDofSchema.parse(JSON.parse(alteradoDepois.corpo));
        const reencaminhado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `${rota}/encaminhar`,
          corpo: { revisao: depoisDoAjuste.revisao, destinatarioId },
          ...autor,
        });
        expect(reencaminhado.status, reencaminhado.corpo).toBe(201);
        const paraCorrida = rascunhoDofSchema.parse(JSON.parse(reencaminhado.corpo));
        const bloqueadorDevolucao = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await bloqueadorDevolucao.connect();
        let recolhimentoConfirmado = false;
        try {
          await bloqueadorDevolucao.query('BEGIN');
          await bloqueadorDevolucao.query('SELECT id FROM documentos.documento WHERE id = $1 FOR UPDATE', [
            rascunho.id,
          ]);
          const atual = await bloqueadorDevolucao.query<{ id: string }>(
            `
            SELECT id FROM documentos.encaminhamento_dof WHERE documento_id = $1 AND recolhido_em IS NULL
          `,
            [rascunho.id],
          );
          await bloqueadorDevolucao.query(tentativaSql, [
            porChave('autor').id,
            protetor.cifrar(Buffer.from(JSON.stringify('Recolhimento concorrente')), {
              schema: 'documentos',
              tabela: 'encaminhamento_dof',
              registroId: atual.rows[0].id,
              campo: 'motivo_cifrado',
            }),
            atual.rows[0].id,
          ]);
          await bloqueadorDevolucao.query('UPDATE documentos.documento SET revisao = revisao + 1 WHERE id = $1', [
            rascunho.id,
          ]);
          let finalizada = false;
          const devolucaoConcorrente = requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: `${rota}/devolver`,
            corpo: { revisao: paraCorrida.revisao, motivo: 'Devolução concorrente fictícia' },
            ...primeiro,
          });
          void devolucaoConcorrente.then(
            () => {
              finalizada = true;
            },
            () => {
              finalizada = true;
            },
          );
          await delay(200);
          expect(finalizada).toBe(false);
          await bloqueadorDevolucao.query('COMMIT');
          recolhimentoConfirmado = true;
          expect((await devolucaoConcorrente).status).toBe(404);
        } finally {
          if (!recolhimentoConfirmado) await bloqueadorDevolucao.query('ROLLBACK');
          await bloqueadorDevolucao.end();
        }
        for (const defeito of ['cifra', 'texto'] as const) {
          const antes = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: autor.cookie });
          const atual = rascunhoDofSchema.parse(JSON.parse(antes.corpo));
          const novoEncaminhamento = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: `${rota}/encaminhar`,
            corpo: { revisao: atual.revisao, destinatarioId },
            ...autor,
          });
          expect(novoEncaminhamento.status, novoEncaminhamento.corpo).toBe(201);
          await cliente.query('BEGIN');
          try {
            const registro = await cliente.query<{ id: string }>(
              `
              SELECT id FROM documentos.encaminhamento_dof WHERE documento_id = $1 AND recolhido_em IS NULL
            `,
              [rascunho.id],
            );
            const registroId = registro.rows[0].id;
            const conteudo =
              defeito === 'cifra'
                ? Buffer.from('cifra sintética inválida')
                : protetor.cifrar(Buffer.from(JSON.stringify(' ')), {
                    schema: 'documentos',
                    tabela: 'encaminhamento_dof',
                    registroId,
                    campo: 'motivo_cifrado',
                  });
            await cliente.query(tentativaSql, [destinatarioId, conteudo, registroId]);
            await cliente.query('UPDATE documentos.documento SET revisao = revisao + 1 WHERE id = $1', [rascunho.id]);
            await cliente.query('COMMIT');
          } catch (erro) {
            await cliente.query('ROLLBACK');
            throw erro;
          }
          const invalida = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: rotaUltimaDevolucao,
            cookie: autor.cookie,
          });
          expect(invalida.status, invalida.corpo).toBe(409);
          expect(invalida.corpo).toContain('integridade');
        }
        const eventosDevolucao = await cliente.query<{ acao: string; detalhes: unknown }>(
          `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1
        `,
          [rascunho.id],
        );
        expect(eventosDevolucao.rows.map((evento) => evento.acao)).toEqual(
          expect.arrayContaining(['rascunho_devolvido', 'devolucao_dof_consultada', 'devolucao_motivo_invalido']),
        );
        expect(JSON.stringify(eventosDevolucao.rows)).not.toContain(motivoDevolucao);
        expect(JSON.stringify(eventosDevolucao.rows)).not.toContain(cpf);
        expect(
          (await cliente.query('SELECT count(*) FROM documentos.emissao WHERE documento_id = $1', [rascunho.id]))
            .rows[0].count,
        ).toBe('0');

        const proprioCoordenador = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/documentos',
          corpo: { calculo, admissaoEsperada: '1980-01-01', motivo: 'Rascunho fictício do coordenador' },
          ...primeiro,
        });
        expect(proprioCoordenador.status, proprioCoordenador.corpo).toBe(201);
        const outroDocumento = rascunhoDofSchema.parse(JSON.parse(proprioCoordenador.corpo));
        const outraRota = `/api/v1/documentos/${outroDocumento.id}`;
        const enviadoOutro = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `${outraRota}/encaminhar`,
          corpo: { revisao: outroDocumento.revisao, destinatarioId: outroCoordenadorId },
          ...primeiro,
        });
        expect(enviadoOutro.status, enviadoOutro.corpo).toBe(201);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${outraRota}/devolver`,
              corpo: { revisao: outroDocumento.revisao + 1, motivo: 'Não sou o destinatário' },
              ...primeiro,
            })
          ).status,
        ).toBe(404);
        const segundaDevolucao = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `${outraRota}/devolver`,
          corpo: { revisao: outroDocumento.revisao + 1, motivo: 'Ajuste ao autor coordenador' },
          ...segundo,
        });
        expect(segundaDevolucao.status, segundaDevolucao.corpo).toBe(201);
        const motivoAoCoordenador = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `${outraRota}/ultima-devolucao`,
          cookie: primeiro.cookie,
        });
        expect(motivoAoCoordenador.status, motivoAoCoordenador.corpo).toBe(200);
        expect(ultimaDevolucaoDofSchema.parse(JSON.parse(motivoAoCoordenador.corpo)).devolucao?.motivo).toBe(
          'Ajuste ao autor coordenador',
        );
      } finally {
        await encerrar();
      }
    } finally {
      await cliente.end();
    }
  });

  it('vincula a pré-conferência à revisão da fonte mostrada na prévia', async () => {
    const config = await carregarConfiguracao(arquivoConfig);
    const protetor = new ProtetorDados(config.chaves);
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    const pessoaId = randomUUID();
    const vinculoId = randomUUID();
    const cpf = cpfSintetico(900000003);
    const senha = 'RevisaoFonteFicticia!12345';
    const senhaHash = await gerarHashSenha(senha);
    const usuarios = [
      { chave: 'autor', papel: 'analista' },
      { chave: 'destinatario', papel: 'coordenador' },
      { chave: 'outro', papel: 'coordenador' },
    ].map((usuario) => ({
      ...usuario,
      id: randomUUID(),
      matricula: `REVISAO-${usuario.chave.toUpperCase()}`,
    }));
    try {
      await cliente.query(
        `
        INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento, revisao_fonte)
        VALUES ($1, $2, $3, 'Pessoa de revisão fictícia', 'pessoa de revisao ficticia', '1980-01-01', 99)
      `,
        [
          pessoaId,
          protetor.cifrar(Buffer.from(cpf, 'ascii'), {
            schema: 'nucleo',
            tabela: 'pessoa',
            registroId: pessoaId,
            campo: 'cpf_cifrado',
          }),
          protetor.hashCpf(cpf),
        ],
      );
      await cliente.query("INSERT INTO nucleo.matricula (matricula, pessoa_id) VALUES ('REVISAO-1', $1)", [pessoaId]);
      await cliente.query(
        `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, id, pessoa_id, situacao, regime_juridico, data_admissao,
          cargo_codigo, cargo_descricao, referencia, revisao_fonte)
        VALUES ('REVISAO-1', 1, $1, $2, 'ATIVO', 'Regime fictício', '2020-01-01', 'C1', 'Cargo fictício', 'PNS-A', 99)
      `,
        [vinculoId, pessoaId],
      );
      for (const usuario of usuarios) {
        await cliente.query(
          `
          INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, $3, $4, $5, false)
        `,
          [usuario.id, usuario.matricula, `Usuário sintético ${usuario.chave}`, senhaHash, usuario.papel],
        );
      }
      const versoesIniciais = await cliente.query<{ pessoa: string; vinculo: string }>(
        `
        SELECT p.revisao_fonte::text AS pessoa, v.revisao_fonte::text AS vinculo
        FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id WHERE p.id = $1 AND v.id = $2
      `,
        [pessoaId, vinculoId],
      );
      expect(versoesIniciais.rows[0]).toEqual({ pessoa: '1', vinculo: '1' });
      const encerrar = await iniciarServico(portaHttps, caPem, arquivoConfig);
      try {
        const sessoes = new Map<string, { cookie: string; csrf: string }>();
        for (const usuario of usuarios) {
          const login = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/login',
            corpo: { matricula: usuario.matricula, senha },
          });
          expect(login.status, login.corpo).toBe(200);
          const cookie = login.headers['set-cookie']?.[0].split(';')[0];
          if (!cookie) throw new Error('Cookie sintético da revisão de fonte ausente.');
          sessoes.set(usuario.chave, { cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf });
        }
        const sessao = (chave: string) => {
          const resultado = sessoes.get(chave);
          if (!resultado) throw new Error('Sessão sintética da revisão de fonte ausente.');
          return resultado;
        };
        const autor = sessao('autor');
        const destinatario = sessao('destinatario');
        const destinatarioId = usuarios.find((usuario) => usuario.chave === 'destinatario')?.id;
        if (!destinatarioId) throw new Error('Destinatário sintético ausente.');
        const calculo = {
          pessoaId,
          vinculoId,
          inicio: '2020-01-01',
          fim: '2020-12-31',
          confirmacaoDados: true,
          anos: [
            {
              ano: 2020,
              abrangencia: 'intervalo_declarado',
              faltas: 0,
              ts: 0,
              pf: 0,
              ip: 0,
              outros: 0,
              pb: 0,
              pv: 0,
              licencaPremio: 0,
            },
          ],
        };
        const criado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/documentos',
          corpo: { calculo, admissaoEsperada: '2020-01-01', motivo: 'Revisão sintética da fonte' },
          ...autor,
        });
        expect(criado.status, criado.corpo).toBe(201);
        const rascunho = rascunhoDofSchema.parse(JSON.parse(criado.corpo));
        const rota = `/api/v1/documentos/${rascunho.id}`;
        const abrir = async (cookie = autor.cookie) => {
          const resposta = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `${rota}/dados-previa`,
            cookie,
          });
          expect(resposta.status, resposta.corpo).toBe(200);
          expect(resposta.headers['cache-control']).toContain('no-store');
          return dadosFontePreviaDofSchema.parse(JSON.parse(resposta.corpo));
        };
        const verificar = (provaFonte?: string, cookie = autor.cookie) =>
          requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `${rota}/preconferencia`,
            cookie,
            provaFonte,
          });
        const previaInicial = await abrir();
        expect(previaInicial.provaFonte).toMatch(/^[0-9a-f]{64}$/);
        const semPrevia = await verificar();
        expect(semPrevia.status, semPrevia.corpo).toBe(200);
        expect(preconferenciaDofSchema.parse(JSON.parse(semPrevia.corpo)).fontePreviaValidada).toBe(false);
        const vinculada = await verificar(previaInicial.provaFonte);
        expect(vinculada.status, vinculada.corpo).toBe(200);
        expect(preconferenciaDofSchema.parse(JSON.parse(vinculada.corpo))).toMatchObject({
          fontePreviaValidada: true,
          status: 'nao_conferido',
          conferenciaDisponivel: true,
        });
        expect(vinculada.corpo).not.toContain(previaInicial.provaFonte);
        expect(vinculada.corpo).not.toContain(cpf);
        expect((await verificar('inválida')).status).toBe(400);
        const adulterada = `${previaInicial.provaFonte[0] === 'a' ? 'b' : 'a'}${previaInicial.provaFonte.slice(1)}`;
        expect((await verificar(adulterada)).status).toBe(409);
        expect((await verificar(previaInicial.provaFonte, sessao('outro').cookie)).status).toBe(404);
        const html = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `${rota}/previa`,
          cookie: autor.cookie,
        });
        expect(html.status, html.corpo).toBe(200);
        expect(html.corpo).not.toContain(previaInicial.provaFonte);

        const outraFonte = await inserirPessoaEVinculo(cliente);
        await cliente.query('UPDATE nucleo.pessoa SET nome = nome WHERE id = $1', [outraFonte.pessoa]);
        await cliente.query('UPDATE nucleo.vinculo SET cargo_descricao = cargo_descricao WHERE id = $1', [
          outraFonte.vinculo,
        ]);
        expect((await verificar(previaInicial.provaFonte)).status).toBe(200);

        await cliente.query("UPDATE nucleo.pessoa SET nome = 'Nome temporário fictício' WHERE id = $1", [pessoaId]);
        await cliente.query(
          "UPDATE nucleo.pessoa SET nome = 'Pessoa de revisão fictícia', revisao_fonte = 1 WHERE id = $1",
          [pessoaId],
        );
        expect(
          (
            await cliente.query<{ revisao: string }>(
              'SELECT revisao_fonte::text AS revisao FROM nucleo.pessoa WHERE id = $1',
              [pessoaId],
            )
          ).rows[0].revisao,
        ).toBe('3');
        const pessoaMudou = await verificar(previaInicial.provaFonte);
        expect(pessoaMudou.status, pessoaMudou.corpo).toBe(409);
        expect(pessoaMudou.corpo).toContain('Feche e reabra a prévia');
        const previaPessoaAtual = await abrir();
        expect(previaPessoaAtual.nome).toBe(previaInicial.nome);
        expect(previaPessoaAtual.provaFonte).not.toBe(previaInicial.provaFonte);
        expect((await verificar(previaPessoaAtual.provaFonte)).status).toBe(200);

        await cliente.query("UPDATE nucleo.vinculo SET referencia = 'PNS-B' WHERE id = $1", [vinculoId]);
        await cliente.query("UPDATE nucleo.vinculo SET referencia = 'PNS-A', revisao_fonte = 1 WHERE id = $1", [
          vinculoId,
        ]);
        expect(
          (
            await cliente.query<{ revisao: string }>(
              'SELECT revisao_fonte::text AS revisao FROM nucleo.vinculo WHERE id = $1',
              [vinculoId],
            )
          ).rows[0].revisao,
        ).toBe('3');
        expect((await verificar(previaPessoaAtual.provaFonte)).status).toBe(409);
        const previaVinculoAtual = await abrir();
        expect(previaVinculoAtual.referencia).toBe(previaInicial.referencia);
        expect(previaVinculoAtual.provaFonte).not.toBe(previaPessoaAtual.provaFonte);

        const processo = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: `${rota}/processo`,
          corpo: { revisao: rascunho.revisao, processo: '1122/3344', motivo: 'Processo fictício' },
          ...autor,
        });
        expect(processo.status, processo.corpo).toBe(200);
        const comProcesso = rascunhoDofSchema.parse(JSON.parse(processo.corpo));
        expect((await verificar(previaVinculoAtual.provaFonte)).status).toBe(409);
        expect(preconferenciaDofSchema.parse(JSON.parse((await verificar()).corpo)).fontePreviaValidada).toBe(false);
        const previaAtual = await abrir();
        expect(previaAtual.revisao).toBe(comProcesso.revisao);

        const bloqueador = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await bloqueador.connect();
        let confirmado = false;
        try {
          await bloqueador.query('BEGIN');
          await bloqueador.query('UPDATE nucleo.pessoa SET nome = nome WHERE id = $1', [pessoaId]);
          const ocupada = await verificar(previaAtual.provaFonte);
          expect(ocupada.status, ocupada.corpo).toBe(409);
          expect(ocupada.corpo).toContain('sendo atualizada');
          await bloqueador.query('COMMIT');
          confirmado = true;
        } finally {
          if (!confirmado) await bloqueador.query('ROLLBACK');
          await bloqueador.end();
        }
        expect((await verificar(previaAtual.provaFonte)).status).toBe(409);
        const depoisDaEscrita = await abrir();
        expect((await verificar(depoisDaEscrita.provaFonte)).status).toBe(200);

        const segundoCriado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/documentos',
          corpo: { calculo, admissaoEsperada: '2020-01-01', motivo: 'Segundo documento fictício' },
          ...autor,
        });
        expect(segundoCriado.status, segundoCriado.corpo).toBe(201);
        const segundoDocumento = rascunhoDofSchema.parse(JSON.parse(segundoCriado.corpo));
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: `/api/v1/documentos/${segundoDocumento.id}/preconferencia`,
              cookie: autor.cookie,
              provaFonte: depoisDaEscrita.provaFonte,
            })
          ).status,
        ).toBe(409);

        const encaminhado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `${rota}/encaminhar`,
          corpo: { revisao: comProcesso.revisao, destinatarioId },
          ...autor,
        });
        expect(encaminhado.status, encaminhado.corpo).toBe(201);
        expect((await verificar(depoisDaEscrita.provaFonte, destinatario.cookie)).status).toBe(409);
        const previaDestinatario = await abrir(destinatario.cookie);
        const consultaDestinatario = await verificar(previaDestinatario.provaFonte, destinatario.cookie);
        expect(consultaDestinatario.status, consultaDestinatario.corpo).toBe(200);
        expect(preconferenciaDofSchema.parse(JSON.parse(consultaDestinatario.corpo)).fontePreviaValidada).toBe(true);

        const auditoria = await cliente.query<{ acao: string; detalhes: unknown }>(
          `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1
        `,
          [rascunho.id],
        );
        expect(auditoria.rows.map((evento) => evento.acao)).toContain('preconferencia_fonte_alterada');
        expect(JSON.stringify(auditoria.rows)).not.toContain(cpf);
        expect(JSON.stringify(auditoria.rows)).not.toContain(previaInicial.provaFonte);
        expect(
          (await cliente.query('SELECT count(*) FROM documentos.emissao WHERE documento_id = $1', [rascunho.id]))
            .rows[0].count,
        ).toBe('0');
      } finally {
        await encerrar();
      }
    } finally {
      await cliente.end();
    }
  });

  it('confere e devolve DOF com fonte e relatório revalidados atomicamente', async () => {
    const config = await carregarConfiguracao(arquivoConfig);
    const protetor = new ProtetorDados(config.chaves);
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    const pessoaId = randomUUID();
    const vinculoId = randomUUID();
    const cpf = cpfSintetico(900000004);
    const senha = 'ConferenciaFicticia!12345';
    const senhaHash = await gerarHashSenha(senha);
    const usuarios = [
      { chave: 'autor', papel: 'analista' },
      { chave: 'destinatario', papel: 'coordenador' },
      { chave: 'outro', papel: 'coordenador' },
      { chave: 'administrador', papel: 'admin' },
    ].map((usuario) => ({
      ...usuario,
      id: randomUUID(),
      matricula: `CONFERENCIA-${usuario.chave.toUpperCase()}`,
    }));
    try {
      await cliente.query(
        `
        INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento, nome_mae_cifrado)
        VALUES ($1, $2, $3, 'Pessoa de conferência fictícia', 'pessoa de conferencia ficticia', '1960-05-04', $4)
      `,
        [
          pessoaId,
          protetor.cifrar(Buffer.from(cpf, 'ascii'), {
            schema: 'nucleo',
            tabela: 'pessoa',
            registroId: pessoaId,
            campo: 'cpf_cifrado',
          }),
          protetor.hashCpf(cpf),
          protetor.cifrar(Buffer.from('Filiação fictícia', 'utf8'), {
            schema: 'nucleo',
            tabela: 'pessoa',
            registroId: pessoaId,
            campo: 'nome_mae_cifrado',
          }),
        ],
      );
      await cliente.query("INSERT INTO nucleo.matricula (matricula, pessoa_id) VALUES ('CONF-1', $1)", [pessoaId]);
      await cliente.query(
        `
        INSERT INTO nucleo.vinculo (matricula, numero_vinculo, id, pessoa_id, situacao, regime_juridico, data_admissao,
          cargo_codigo, cargo_descricao, referencia, orgao)
        VALUES ('CONF-1', 1, $1, $2, 'ATIVO', 'Regime fictício', '1980-01-01', 'C1', 'Cargo fictício', 'PNS-A', 'Órgão fictício')
      `,
        [vinculoId, pessoaId],
      );
      for (const usuario of usuarios) {
        await cliente.query(
          `
          INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, $3, $4, $5, false)
        `,
          [usuario.id, usuario.matricula, `Operador sintético ${usuario.chave}`, senhaHash, usuario.papel],
        );
      }
      const encerrar = await iniciarServico(portaHttps, caPem, arquivoConfig);
      try {
        const sessoes = new Map<string, { cookie: string; csrf: string }>();
        for (const usuario of usuarios) {
          const login = await requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: '/api/v1/auth/login',
            corpo: { matricula: usuario.matricula, senha },
          });
          expect(login.status, login.corpo).toBe(200);
          const cookie = login.headers['set-cookie']?.[0].split(';')[0];
          if (!cookie) throw new Error('Cookie sintético de conferência ausente.');
          sessoes.set(usuario.chave, { cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf });
        }
        const sessao = (chave: string) => {
          const resultado = sessoes.get(chave);
          if (!resultado) throw new Error('Sessão sintética de conferência ausente.');
          return resultado;
        };
        const autor = sessao('autor');
        const destinatario = sessao('destinatario');
        const destinatarioId = usuarios.find((usuario) => usuario.chave === 'destinatario')?.id;
        if (!destinatarioId) throw new Error('Destinatário sintético ausente.');
        const calculo = {
          pessoaId,
          vinculoId,
          inicio: '1980-01-01',
          fim: '2024-12-31',
          confirmacaoDados: true,
          anos: Array.from({ length: 45 }, (_, indice) => ({
            ano: 1980 + indice,
            abrangencia: 'intervalo_declarado',
            faltas: 0,
            ts: 0,
            pf: 0,
            ip: 0,
            outros: 0,
            pb: 0,
            pv: 0,
            licencaPremio: 0,
          })),
        };
        const criado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: '/api/v1/documentos',
          corpo: { calculo, admissaoEsperada: '1980-01-01', motivo: 'Cálculo sintético de 45 anos' },
          ...autor,
        });
        expect(criado.status, criado.corpo).toBe(201);
        const rascunho = rascunhoDofSchema.parse(JSON.parse(criado.corpo));
        expect(rascunho.resultado.periodo.linhas).toHaveLength(45);
        const rota = `/api/v1/documentos/${rascunho.id}`;
        const abrir = async (usuario = autor) => {
          const resposta = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `${rota}/dados-previa`,
            cookie: usuario.cookie,
          });
          expect(resposta.status, resposta.corpo).toBe(200);
          return dadosFontePreviaDofSchema.parse(JSON.parse(resposta.corpo));
        };
        const verificar = async (prova: string, usuario = autor) => {
          const resposta = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `${rota}/preconferencia`,
            cookie: usuario.cookie,
            provaFonte: prova,
          });
          expect(resposta.status, resposta.corpo).toBe(200);
          return preconferenciaDofSchema.parse(JSON.parse(resposta.corpo));
        };
        const pedirConferencia = (
          usuario: { cookie: string; csrf: string },
          revisao: number,
          provaFonte: string,
          provaRelatorio: string,
        ) =>
          requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: `${rota}/conferir`,
            corpo: { revisao, provaFonte, provaRelatorio, confirmar: true },
            ...usuario,
          });
        const previaSemProcesso = await abrir();
        const bloqueada = await verificar(previaSemProcesso.provaFonte);
        expect(bloqueada.bloqueios.map((item) => item.codigo)).toContain('processo_ausente');
        if (!bloqueada.provaRelatorio) throw new Error('Prova sintética do relatório ausente.');
        expect((await pedirConferencia(autor, 1, previaSemProcesso.provaFonte, bloqueada.provaRelatorio)).status).toBe(
          409,
        );
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/conferir`,
              corpo: { revisao: 1, confirmar: true },
              ...autor,
            })
          ).status,
        ).toBe(400);

        const processo = await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: `${rota}/processo`,
          corpo: { revisao: 1, processo: '1234/5678', motivo: 'Processo fictício' },
          ...autor,
        });
        expect(processo.status, processo.corpo).toBe(200);
        const comProcesso = rascunhoDofSchema.parse(JSON.parse(processo.corpo));
        // Nascimento, regime jurídico e cargo são obrigatórios no modelo novo; não há como faltarem na fonte.
        const camposFonte = [
          {
            nome: 'nome da mãe',
            id: pessoaId,
            sql: 'UPDATE nucleo.pessoa SET nome_mae_cifrado = $2 WHERE id = $1',
            ausente: null,
            completo: protetor.cifrar(Buffer.from('Filiação fictícia', 'utf8'), {
              schema: 'nucleo',
              tabela: 'pessoa',
              registroId: pessoaId,
              campo: 'nome_mae_cifrado',
            }),
          },
          {
            nome: 'referência/padrão',
            id: vinculoId,
            sql: 'UPDATE nucleo.vinculo SET referencia = $2 WHERE id = $1',
            ausente: '',
            completo: 'PNS-A',
          },
          {
            nome: 'órgão de origem',
            id: vinculoId,
            sql: 'UPDATE nucleo.vinculo SET orgao = $2 WHERE id = $1',
            ausente: null,
            completo: 'Órgão fictício',
          },
        ];
        for (const campo of camposFonte) {
          await cliente.query(campo.sql, [campo.id, campo.ausente]);
          const previaIncompleta = await abrir();
          const incompleta = await verificar(previaIncompleta.provaFonte);
          expect(incompleta.bloqueios.find((item) => item.codigo === 'campos_referencia_ausentes')?.mensagem).toContain(
            campo.nome,
          );
          if (!incompleta.provaRelatorio) throw new Error('Prova sintética do relatório incompleto ausente.');
          expect(
            (await pedirConferencia(autor, comProcesso.revisao, previaIncompleta.provaFonte, incompleta.provaRelatorio))
              .status,
          ).toBe(409);
          await cliente.query(campo.sql, [campo.id, campo.completo]);
        }
        const previaAntesEnvio = await abrir();
        const relatorioAntesEnvio = await verificar(previaAntesEnvio.provaFonte);
        if (!relatorioAntesEnvio.provaRelatorio) throw new Error('Prova sintética do relatório ausente.');
        expect(
          (
            await pedirConferencia(
              destinatario,
              comProcesso.revisao,
              previaAntesEnvio.provaFonte,
              relatorioAntesEnvio.provaRelatorio,
            )
          ).status,
        ).toBe(404);
        const encaminhado = await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `${rota}/encaminhar`,
          corpo: { revisao: comProcesso.revisao, destinatarioId },
          ...autor,
        });
        expect(encaminhado.status, encaminhado.corpo).toBe(201);
        const revisao = rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao;
        let previa = await abrir(destinatario);
        let relatorio = await verificar(previa.provaFonte, destinatario);
        expect(relatorio.bloqueios).toEqual([]);
        expect(relatorio.avisos.map((item) => item.codigo)).toEqual(
          expect.arrayContaining(['aprovacao_modelo_nao_verificada', 'regra_provisoria']),
        );
        if (!relatorio.provaRelatorio) throw new Error('Prova sintética do relatório ausente.');
        const relatorioAutor = await verificar(previa.provaFonte, autor);
        if (!relatorioAutor.provaRelatorio) throw new Error('Prova sintética do autor ausente.');
        expect(relatorioAutor.provaRelatorio).not.toBe(relatorio.provaRelatorio);
        expect(
          (await pedirConferencia(destinatario, revisao, previa.provaFonte, relatorioAutor.provaRelatorio)).status,
        ).toBe(409);
        expect(
          (await pedirConferencia(destinatario, revisao - 1, previa.provaFonte, relatorio.provaRelatorio)).status,
        ).toBe(409);
        expect((await pedirConferencia(destinatario, revisao, previa.provaFonte, 'a'.repeat(64))).status).toBe(409);
        expect(
          (await pedirConferencia(sessao('outro'), revisao, previa.provaFonte, relatorio.provaRelatorio)).status,
        ).toBe(404);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'POST',
              rota: `${rota}/conferir`,
              corpo: {
                revisao,
                provaFonte: previa.provaFonte,
                provaRelatorio: relatorio.provaRelatorio,
                confirmar: true,
              },
              cookie: destinatario.cookie,
            })
          ).status,
        ).toBe(403);

        // Uma carga que esvazia um campo de referência invalida o relatório mostrado; o relatório novo traz o bloqueio
        // e também não permite conferir.
        await cliente.query('UPDATE nucleo.vinculo SET referencia = NULL WHERE id = $1', [vinculoId]);
        expect(
          (await pedirConferencia(destinatario, revisao, previa.provaFonte, relatorio.provaRelatorio)).status,
        ).toBe(409);
        const previaIncompleta = await abrir(destinatario);
        const incompleto = await verificar(previaIncompleta.provaFonte, destinatario);
        expect(incompleto.bloqueios.map((item) => item.codigo)).toContain('campos_referencia_ausentes');
        if (!incompleto.provaRelatorio) throw new Error('Prova sintética de relatório incompleto ausente.');
        expect(
          (await pedirConferencia(destinatario, revisao, previaIncompleta.provaFonte, incompleto.provaRelatorio))
            .status,
        ).toBe(409);
        await cliente.query("UPDATE nucleo.vinculo SET referencia = 'PNS-A' WHERE id = $1", [vinculoId]);
        previa = await abrir(destinatario);
        relatorio = await verificar(previa.provaFonte, destinatario);
        if (!relatorio.provaRelatorio) throw new Error('Prova sintética do relatório restaurado ausente.');

        const bloqueador = new Client({
          host: '127.0.0.1',
          port: portaBanco,
          database: opcoes.banco.nome,
          user: 'sisdoc_migrador',
          password: senhaMigrador,
        });
        await bloqueador.connect();
        let confirmado = false;
        try {
          await bloqueador.query('BEGIN');
          await bloqueador.query('UPDATE nucleo.vinculo SET cargo_descricao = cargo_descricao WHERE id = $1', [
            vinculoId,
          ]);
          const ocupada = await pedirConferencia(destinatario, revisao, previa.provaFonte, relatorio.provaRelatorio);
          expect(ocupada.status, ocupada.corpo).toBe(409);
          expect(ocupada.corpo).toContain('sendo atualizada');
          await bloqueador.query('COMMIT');
          confirmado = true;
        } finally {
          if (!confirmado) await bloqueador.query('ROLLBACK');
          await bloqueador.end();
        }
        expect(
          (await pedirConferencia(destinatario, revisao, previa.provaFonte, relatorio.provaRelatorio)).status,
        ).toBe(409);
        previa = await abrir(destinatario);
        relatorio = await verificar(previa.provaFonte, destinatario);
        const relatorioAutorAtual = await verificar(previa.provaFonte, autor);
        if (!relatorio.provaRelatorio || !relatorioAutorAtual.provaRelatorio)
          throw new Error('Provas sintéticas ausentes.');
        const fonteAoConferir = await cliente.query<{ pessoa: string; vinculo: string }>(
          `
          SELECT p.revisao_fonte::text AS pessoa, v.revisao_fonte::text AS vinculo
          FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id WHERE p.id = $1 AND v.id = $2
        `,
          [pessoaId, vinculoId],
        );
        const concorrentes = await Promise.all([
          pedirConferencia(autor, revisao, previa.provaFonte, relatorioAutorAtual.provaRelatorio),
          pedirConferencia(destinatario, revisao, previa.provaFonte, relatorio.provaRelatorio),
        ]);
        expect(concorrentes.map((item) => item.status).sort()).toEqual([201, 404]);
        const sucesso = concorrentes.find((item) => item.status === 201);
        if (!sucesso) throw new Error('Nenhuma conferência sintética foi registrada.');
        const conferido = resultadoConferenciaDofSchema.parse(JSON.parse(sucesso.corpo));
        expect(conferido).toMatchObject({ documentoId: rascunho.id, revisao: revisao + 1, status: 'conferido' });
        const eventos = await cliente.query<{
          id: string;
          avisos: string[];
          revisao_pessoa: string;
          revisao_vinculo: string;
        }>(
          'SELECT id, avisos, revisao_pessoa, revisao_vinculo FROM documentos.conferencia_dof WHERE documento_id = $1',
          [rascunho.id],
        );
        expect(eventos.rows).toHaveLength(1);
        expect(eventos.rows[0].avisos).toEqual(
          expect.arrayContaining(['aprovacao_modelo_nao_verificada', 'regra_provisoria']),
        );
        expect(eventos.rows[0].revisao_pessoa).toBe(fonteAoConferir.rows[0].pessoa);
        expect(eventos.rows[0].revisao_vinculo).toBe(fonteAoConferir.rows[0].vinculo);
        expect(
          (await pedirConferencia(destinatario, revisao, previa.provaFonte, relatorio.provaRelatorio)).status,
        ).toBe(404);
        await expect(
          cliente.query('UPDATE documentos.conferencia_dof SET avisos = $1 WHERE id = $2', [[], eventos.rows[0].id]),
        ).rejects.toMatchObject({ code: '55000' });
        await expect(
          cliente.query('DELETE FROM documentos.conferencia_dof WHERE id = $1', [eventos.rows[0].id]),
        ).rejects.toMatchObject({ code: '55000' });
        await expect(
          cliente.query('UPDATE documentos.documento SET entrada_cifrada = $2 WHERE id = $1', [
            rascunho.id,
            randomBytes(48),
          ]),
        ).rejects.toMatchObject({ code: '55000' });

        const lista = async (usuario: { cookie: string }) => {
          const resposta = await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: '/api/v1/documentos/conferidos',
            cookie: usuario.cookie,
          });
          expect(resposta.status, resposta.corpo).toBe(200);
          return paginaConferidosDofSchema.parse(JSON.parse(resposta.corpo)).itens;
        };
        expect((await lista(autor)).some((item) => item.id === rascunho.id)).toBe(true);
        expect((await lista(destinatario)).some((item) => item.id === rascunho.id)).toBe(true);
        expect((await lista(sessao('outro'))).some((item) => item.id === rascunho.id)).toBe(false);
        const rotaDadosPrevia = `${rota}/dados-previa-conferida`;
        const dadosAntesDaAlteracao = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: rotaDadosPrevia,
          cookie: destinatario.cookie,
        });
        expect(dadosAntesDaAlteracao.status, dadosAntesDaAlteracao.corpo).toBe(200);
        expect(previaConferidaDofSchema.parse(JSON.parse(dadosAntesDaAlteracao.corpo)).fonteSelecionadaAlterada).toBe(
          false,
        );
        await cliente.query("UPDATE nucleo.pessoa SET nome = 'Pessoa atualizada fictícia' WHERE id = $1", [pessoaId]);
        expect((await lista(destinatario)).find((item) => item.id === rascunho.id)?.fonteSelecionadaAlterada).toBe(
          true,
        );
        const previaConferida = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `${rota}/previa-conferida`,
          cookie: destinatario.cookie,
        });
        expect(previaConferida.status, previaConferida.corpo).toBe(200);
        expect(previaConferida.headers['content-security-policy']).toContain('sandbox');
        expect(previaConferida.headers['cache-control']).toContain('no-store');
        expect(previaConferida.corpo).not.toContain(previa.provaFonte);
        expect(previaConferida.corpo).toContain('A pessoa ou o vínculo mudou após a conferência.');
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: `${rota}/previa-conferida`,
              cookie: sessao('outro').cookie,
            })
          ).status,
        ).toBe(404);
        expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaDadosPrevia })).status).toBe(401);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: rotaDadosPrevia,
              cookie: sessao('outro').cookie,
            })
          ).status,
        ).toBe(404);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: rotaDadosPrevia,
              cookie: sessao('administrador').cookie,
            })
          ).status,
        ).toBe(200);
        const dadosPrevia = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: rotaDadosPrevia,
          cookie: destinatario.cookie,
        });
        expect(dadosPrevia.status, dadosPrevia.corpo).toBe(200);
        expect(dadosPrevia.headers['cache-control']).toContain('no-store');
        const dadosAtuais = previaConferidaDofSchema.parse(JSON.parse(dadosPrevia.corpo));
        expect(dadosAtuais).toMatchObject({
          documentoId: rascunho.id,
          revisao: conferido.revisao,
          status: 'conferido',
          nome: 'Pessoa atualizada fictícia',
          fonte: { nome: 'Pessoa atualizada fictícia' },
          fonteSelecionadaAlterada: true,
        });
        expect(dadosAtuais.resultado.periodo.linhas).toHaveLength(45);
        expect(
          previaConferidaDofSchema.safeParse({
            ...dadosAtuais,
            fonte: { ...dadosAtuais.fonte, documentoId: randomUUID() },
          }).success,
        ).toBe(false);
        expect(
          previaConferidaDofSchema.safeParse({
            ...dadosAtuais,
            fonte: { ...dadosAtuais.fonte, revisao: dadosAtuais.revisao + 1 },
          }).success,
        ).toBe(false);

        const motivo = 'Ajustar dado fictício <img src=x>';
        const devolver = (usuario: { cookie: string; csrf: string }, revisaoPedido: number, texto = motivo) =>
          requisitarApi(portaHttps, caPem, {
            metodo: 'POST',
            rota: `${rota}/devolver-conferido`,
            corpo: { revisao: revisaoPedido, motivo: texto },
            ...usuario,
          });
        expect((await devolver(autor, conferido.revisao)).status).toBe(403);
        expect((await devolver(sessao('outro'), conferido.revisao)).status).toBe(404);
        expect((await devolver(destinatario, conferido.revisao, ' ')).status).toBe(400);
        expect((await devolver(destinatario, conferido.revisao - 1)).status).toBe(409);
        const devolvido = await devolver(destinatario, conferido.revisao);
        expect(devolvido.status, devolvido.corpo).toBe(201);
        expect(resultadoDevolucaoConferidoDofSchema.parse(JSON.parse(devolvido.corpo))).toMatchObject({
          documentoId: rascunho.id,
          revisao: conferido.revisao + 1,
          status: 'rascunho',
        });
        expect((await devolver(destinatario, conferido.revisao)).status).toBe(404);
        expect(
          (await pedirConferencia(autor, revisao, previa.provaFonte, relatorioAutorAtual.provaRelatorio)).status,
        ).toBe(409);
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: rotaDadosPrevia,
              cookie: autor.cookie,
            })
          ).status,
        ).toBe(404);
        const ultima = await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `${rota}/ultima-devolucao`,
          cookie: autor.cookie,
        });
        expect(ultima.status, ultima.corpo).toBe(200);
        expect(ultimaDevolucaoDofSchema.parse(JSON.parse(ultima.corpo)).devolucao?.motivo).toBe(motivo);
        // Rascunho devolvido é consultável por outros perfis (decisão 030), inclusive por quem devolveu.
        expect(
          (
            await requisitarApi(portaHttps, caPem, {
              metodo: 'GET',
              rota: `${rota}/ultima-devolucao`,
              cookie: destinatario.cookie,
            })
          ).status,
        ).toBe(200);
        const retorno = await cliente.query<{ id: string; motivo_cifrado: Buffer }>(
          `
          SELECT id, motivo_cifrado FROM documentos.devolucao_conferido_dof WHERE documento_id = $1
        `,
          [rascunho.id],
        );
        expect(retorno.rows).toHaveLength(1);
        expect(retorno.rows[0].motivo_cifrado.includes(Buffer.from(motivo))).toBe(false);
        expect(
          JSON.parse(
            protetor
              .decifrar(retorno.rows[0].motivo_cifrado, {
                schema: 'documentos',
                tabela: 'devolucao_conferido_dof',
                registroId: retorno.rows[0].id,
                campo: 'motivo_cifrado',
              })
              .toString('utf8'),
          ),
        ).toBe(motivo);
        await expect(
          cliente.query('DELETE FROM documentos.devolucao_conferido_dof WHERE id = $1', [retorno.rows[0].id]),
        ).rejects.toMatchObject({ code: '55000' });
        await expect(
          cliente.query('UPDATE documentos.devolucao_conferido_dof SET motivo_cifrado = $2 WHERE id = $1', [
            retorno.rows[0].id,
            randomBytes(48),
          ]),
        ).rejects.toMatchObject({ code: '55000' });
        await expect(cliente.query('TRUNCATE documentos.devolucao_conferido_dof')).rejects.toMatchObject({
          code: '55000',
        });
        const auditoria = await cliente.query<{ acao: string; detalhes: unknown }>(
          `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1
        `,
          [rascunho.id],
        );
        expect(auditoria.rows.map((evento) => evento.acao)).toEqual(
          expect.arrayContaining([
            'dof_conferida',
            'dof_conferida_devolvida',
            'conferencia_dof_relatorio_alterado',
            'conferencia_dof_fonte_alterada',
            'conferencia_dof_fonte_ocupada',
            'conferencia_dof_com_pendencias',
          ]),
        );
        const detalhes = JSON.stringify(auditoria.rows);
        for (const dado of [cpf, motivo, previa.provaFonte, relatorio.provaRelatorio])
          expect(detalhes).not.toContain(dado);
        expect(
          (await cliente.query('SELECT count(*) FROM documentos.emissao WHERE documento_id = $1', [rascunho.id]))
            .rows[0].count,
        ).toBe('0');
      } finally {
        await encerrar();
      }
    } finally {
      await cliente.end();
    }
  });

  it('instala um banco novo preservando os usuários de um arquivo exportado', async () => {
    // Exporta do banco já instalado (somente leitura), como faz npm run exportar-usuarios.
    const origem = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: opcoes.banco.nome,
      user: 'sisdoc_aplicativo',
      password: senhaAplicativo,
    });
    await origem.connect();
    let exportado: Awaited<ReturnType<typeof lerUsuariosDoBanco>>;
    try {
      exportado = await lerUsuariosDoBanco(origem);
    } finally {
      await origem.end();
    }
    expect(exportado.usuarios.some((usuario) => usuario.papel === 'admin' && usuario.ativo)).toBe(true);
    const conteudo = `${JSON.stringify(exportado, null, 2)}\n`;
    const arquivoUsuarios = path.join(temporario, 'usuarios-exportados.json');
    await writeFile(arquivoUsuarios, conteudo);
    const sha = createHash('sha256').update(conteudo).digest('hex');

    if (!administradorBanco) throw new Error('Cliente administrativo do banco ausente.');
    await administradorBanco.query('CREATE DATABASE sisdoc_usuarios OWNER sisdoc_migrador');
    const semAdministrador = {
      ...opcoes,
      raiz: raizAlternativa,
      administrador: undefined,
      banco: { ...opcoes.banco, nome: 'sisdoc_usuarios' },
    };
    // SHA-256 divergente e arquivo sem administrador ativo são recusados sem criar nada.
    await expect(
      instalar({ ...semAdministrador, usuarios: { arquivo: arquivoUsuarios, sha256: '0'.repeat(64) } }),
    ).rejects.toThrow('SHA-256');
    const semAdmin = `${JSON.stringify({ ...exportado, usuarios: exportado.usuarios.map((u) => ({ ...u, papel: 'analista' })) })}\n`;
    const arquivoSemAdmin = path.join(temporario, 'usuarios-sem-admin.json');
    await writeFile(arquivoSemAdmin, semAdmin);
    await expect(
      instalar({
        ...semAdministrador,
        usuarios: { arquivo: arquivoSemAdmin, sha256: createHash('sha256').update(semAdmin).digest('hex') },
      }),
    ).rejects.toThrow('administrador ativo');
    await expect(realpath(raizAlternativa)).rejects.toMatchObject({ code: 'ENOENT' });
    // Administrador e arquivo ao mesmo tempo também são recusados.
    await expect(
      instalar({
        ...opcoes,
        raiz: raizAlternativa,
        banco: semAdministrador.banco,
        usuarios: { arquivo: arquivoUsuarios, sha256: sha },
      }),
    ).rejects.toThrow('parâmetros de instalação');

    await instalar({ ...semAdministrador, usuarios: { arquivo: arquivoUsuarios, sha256: sha } });
    const destino = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_usuarios',
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await destino.connect();
    try {
      const usuarios = await destino.query<{ matricula: string; senha_hash: string; papel: string; ativo: boolean }>(
        'SELECT matricula, senha_hash, papel, ativo FROM seguranca.usuario ORDER BY matricula',
      );
      expect(usuarios.rows.map((u) => [u.matricula, u.papel, u.ativo])).toEqual(
        exportado.usuarios.map((u) => [u.matricula, u.papel, u.ativo]),
      );
      const administrador = usuarios.rows.find((u) => u.matricula === administradorTeste.matricula);
      expect(administrador).toBeDefined();
      expect(await verify(administrador!.senha_hash, senhaAdminNova)).toBe(true);
      const servidores = await destino.query<{ total: number }>('SELECT count(*)::int AS total FROM nucleo.pessoa');
      expect(servidores.rows[0].total).toBe(0);
    } finally {
      await destino.end();
      await rm(raizAlternativa, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  it('não expõe detalhes de erro no health', async () => {
    const controller = new HealthController({
      query: async () => {
        throw new Error('detalhe interno fictício');
      },
    });
    await expect(controller.verificar()).rejects.toMatchObject({
      message: 'Banco de dados indisponível.',
      status: 503,
    });
  });

  it('não substitui a instalação ou o banco já inicializados', async () => {
    await expect(instalar(opcoes)).rejects.toThrow('raiz da nova instalação já existe');
    await expect(instalar({ ...opcoes, raiz: raizAlternativa })).rejects.toThrow('banco escolhido não está vazio');
    await expect(realpath(raizAlternativa)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(arquivoConfig, 'utf8')).toContain('"host": "127.0.0.1"');
  });
});
