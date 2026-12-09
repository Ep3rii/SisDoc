// Importação única pelo canal arquivo (spec 000-baseline, US4; contracts/layout-carga.md).
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { relatorioCargaSchema, respostaSessaoSchema, type Configuracao, type RelatorioCarga } from '@sisdoc/contratos';
import EmbeddedPostgres from 'embedded-postgres';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { criarAplicacao } from '../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../apps/api/dist/configuracao.js';
import { escreverXlsx } from '../apps/api/dist/importacao/planilhas.js';
import { ProtetorDados } from '../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../apps/api/dist/seguranca/senhas.js';
import { instalar } from '../apps/api/dist/setup/instalador.js';
import { contaServicoTeste, iniciarPostgres, origemTeste, pastaInstalacaoTeste } from './apoio/ambiente-servico';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { gerarPacoteSintetico, type PacoteSintetico } from './apoio/modelo-sintetico';
import { csvDaTabela, zipDe, zipDoPacote } from './apoio/pacote-arquivos';
import { EM_CI, limiteTempo } from './apoio/tempo.js';

// O build da API é CommonJS; um único loader mantém a identidade dos módulos internos.
const carregar = createRequire(import.meta.url);
const { processarCarga } = carregar(
  '../apps/api/dist/importacao/carga-nucleo.js',
) as typeof import('../apps/api/dist/importacao/carga-nucleo.js');
const { lerPacote } = carregar(
  '../apps/api/dist/importacao/pacote.js',
) as typeof import('../apps/api/dist/importacao/pacote.js');

const senhaMigrador = 'MigracaoImportFicticia!12345';
const senhaAplicativo = 'AplicativoImportFicticio!12345';
const senhaSuperusuario = 'SuperusuarioImportFicticio!12345';
const senhaUsuarios = 'UsuarioImportFicticio!12345';

type Sessao = { cookie: string; csrf: string };
const respostaCargaSchema = relatorioCargaSchema.extend({ cargaId: z.uuid().nullable() });
type RespostaCarga = RelatorioCarga & { cargaId: string | null };

async function portaLivre(): Promise<number> {
  const servidor = net.createServer();
  await new Promise<void>((resolve, reject) => servidor.once('error', reject).listen(0, '127.0.0.1', resolve));
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Porta temporária indisponível.');
  await new Promise<void>((resolve, reject) => servidor.close((erro) => (erro ? reject(erro) : resolve())));
  return endereco.port;
}

describe('Importação única pelo canal arquivo', () => {
  let temporario = '';
  let raiz = '';
  let postgres: EmbeddedPostgres | undefined;
  let pararPostgres: (() => Promise<void>) | undefined;
  let administradorBanco: Client | undefined;
  let migrador: Client | undefined;
  let poolAplicativo: Pool | undefined;
  let app: Awaited<ReturnType<typeof criarAplicacao>> | undefined;
  let config: Configuracao;
  let protetor: ProtetorDados;
  let portaBanco = 0;
  let portaHttps = 0;
  const usuarios = new Map<string, { id: string; sessao: Sessao }>();

  function banco(): Client {
    if (!migrador) throw new Error('Conexão de migração indisponível.');
    return migrador;
  }

  function sessao(chave = 'admin'): Sessao {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.sessao;
  }

  async function requisitar(opcoes: {
    metodo: 'GET' | 'POST';
    rota: string;
    corpo?: Buffer;
    tipoConteudo?: string;
    sessao?: Sessao;
  }): Promise<{ status: number | undefined; corpo: string; cookie?: string }> {
    return new Promise((resolve, reject) => {
      const pedido = http.request(
        {
          host: '127.0.0.1',
          port: portaHttps,
          path: `/api/v1/${opcoes.rota}`,
          method: opcoes.metodo,
          agent: false,
          timeout: 240000,
          headers: {
            Origin: origemTeste,
            ...(opcoes.corpo
              ? {
                  'Content-Type': opcoes.tipoConteudo ?? 'application/octet-stream',
                  'Content-Length': opcoes.corpo.length,
                }
              : {}),
            ...(opcoes.sessao ? { Cookie: opcoes.sessao.cookie, 'X-CSRF-Token': opcoes.sessao.csrf } : {}),
          },
        },
        (resposta) => {
          const partes: Buffer[] = [];
          resposta.on('data', (parte: Buffer) => partes.push(parte));
          resposta.on('end', () =>
            resolve({
              status: resposta.statusCode,
              corpo: Buffer.concat(partes).toString('utf8'),
              cookie: resposta.headers['set-cookie']?.[0]?.split(';')[0],
            }),
          );
          resposta.on('error', reject);
        },
      );
      pedido.once('timeout', () => pedido.destroy(new Error(`Tempo esgotado em ${opcoes.rota}.`)));
      pedido.once('error', reject);
      pedido.end(opcoes.corpo);
    });
  }

  async function criarUsuario(chave: string, papel: string): Promise<void> {
    const id = randomUUID();
    const matricula = `IMP-${chave.toUpperCase()}`;
    await banco().query(
      `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
      VALUES ($1, $2, $3, $4, $5, false)`,
      [id, matricula, `Operador sintético ${chave}`, await gerarHashSenha(senhaUsuarios), papel],
    );
    const login = await requisitar({
      metodo: 'POST',
      rota: 'auth/login',
      tipoConteudo: 'application/json',
      corpo: Buffer.from(JSON.stringify({ matricula, senha: senhaUsuarios })),
    });
    expect(login.status, login.corpo).toBe(200);
    if (!login.cookie) throw new Error('Cookie sintético ausente.');
    usuarios.set(chave, {
      id,
      sessao: { cookie: login.cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf },
    });
  }

  /** Valida e, se pedido, grava o pacote pela API (fluxo da tela). */
  async function enviar(
    conteudo: Buffer,
    opcoes: { gravar?: boolean; completa?: boolean; tabela?: string; usuario?: string } = {},
  ) {
    const parametros = new URLSearchParams({
      modo: 'validar',
      modoCarga: opcoes.completa ? 'completa' : 'incremental',
    });
    if (opcoes.tabela) parametros.set('tabela', opcoes.tabela);
    const validacao = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas?${parametros}`,
      corpo: conteudo,
      sessao: sessao(opcoes.usuario),
    });
    if (validacao.status !== 200 || !opcoes.gravar)
      return {
        status: validacao.status,
        corpo: validacao.corpo,
        relatorio: validacao.status === 200 ? respostaCargaSchema.parse(JSON.parse(validacao.corpo)) : null,
      };
    const relatorio = respostaCargaSchema.parse(JSON.parse(validacao.corpo));
    parametros.set('modo', 'gravar');
    parametros.set('validacao', relatorio.hashPacote);
    const gravacao = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas?${parametros}`,
      corpo: conteudo,
      sessao: sessao(opcoes.usuario),
    });
    return {
      status: gravacao.status,
      corpo: gravacao.corpo,
      relatorio: gravacao.status === 200 ? respostaCargaSchema.parse(JSON.parse(gravacao.corpo)) : null,
    };
  }

  async function gravar(
    conteudo: Buffer,
    opcoes: { completa?: boolean; tabela?: string } = {},
  ): Promise<RespostaCarga> {
    const resposta = await enviar(conteudo, { ...opcoes, gravar: true });
    expect(resposta.status, resposta.corpo).toBe(200);
    return resposta.relatorio as RespostaCarga;
  }

  async function contar(tabela: string): Promise<number> {
    return (await banco().query(`SELECT count(*)::int AS total FROM nucleo.${tabela}`)).rows[0].total;
  }

  beforeAll(async () => {
    const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
    temporario = await mkdtemp(path.join(temporarios, 'sisdoc-importacao-'));
    raiz = path.join(await pastaInstalacaoTeste(temporario), `SisDocVerificacao-${randomUUID()}`);
    portaBanco = await portaLivre();
    portaHttps = await portaLivre();
    const listaSenhas = path.join(temporario, 'senhas.txt');
    await (await import('node:fs/promises')).writeFile(listaSenhas, 'SenhaComumFicticia!12345\n');
    postgres = new EmbeddedPostgres({
      databaseDir: path.join(temporario, 'postgres'),
      user: 'postgres',
      password: senhaSuperusuario,
      port: portaBanco,
      persistent: true,
      authMethod: 'scram-sha-256',
      initdbFlags: ['--encoding=UTF8'],
      postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
      onLog: () => {},
    });
    await postgres.initialise();
    pararPostgres = await iniciarPostgres(postgres, path.join(temporario, 'postgres'), portaBanco);
    administradorBanco = postgres.getPgClient();
    await administradorBanco.connect();
    await administradorBanco.query(`CREATE ROLE sisdoc_migrador LOGIN PASSWORD '${senhaMigrador}'`);
    await administradorBanco.query(`CREATE ROLE sisdoc_aplicativo LOGIN PASSWORD '${senhaAplicativo}'`);
    await administradorBanco.query('CREATE DATABASE sisdoc_importacao OWNER sisdoc_migrador');
    await instalar({
      raiz,
      porta: portaHttps,
      banco: {
        porta: portaBanco,
        nome: 'sisdoc_importacao',
        migrador: 'sisdoc_migrador',
        senhaMigrador,
        usuario: 'sisdoc_aplicativo',
        senha: senhaAplicativo,
      },
      origemPublica: origemTeste,
      contaServico: contaServicoTeste,
      listaSenhas,
      processos: { mascaras: ['####/####'] },
      administrador: {
        matricula: 'ADMIN-IMPORT-FICTICIO',
        nome: 'Operador Fictício',
        senha: 'AdministradorImportFicticio!12345',
      },
    });
    config = await carregarConfiguracao(path.join(raiz, 'config', 'aplicacao.json'));
    protetor = new ProtetorDados(config.chaves);
    migrador = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_importacao',
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await migrador.connect();
    poolAplicativo = new Pool({
      host: config.banco.host,
      port: config.banco.porta,
      database: config.banco.nome,
      user: config.banco.usuario,
      password: config.banco.senha,
      max: 10,
      connectionTimeoutMillis: limiteTempo(5000),
    });
    // Como no serviço (main.ts): conexão ociosa encerrada pelo PostgreSQL ao parar o cluster não derruba o processo.
    poolAplicativo.on('error', () => {});
    app = await criarAplicacao(config, poolAplicativo);
    await app.listen(portaHttps, '127.0.0.1');
    await criarUsuario('admin', 'admin');
    await criarUsuario('analista', 'analista');
  }, 240_000);

  afterAll(async () => {
    if (app) await app.close();
    if (poolAplicativo && !poolAplicativo.ended) await poolAplicativo.end();
    if (migrador) await migrador.end();
    if (administradorBanco) await administradorBanco.end();
    if (pararPostgres) await pararPostgres();
    if (raiz && path.basename(raiz).startsWith('SisDocVerificacao-'))
      await rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    if (temporario && path.basename(temporario).startsWith('sisdoc-importacao-'))
      await rm(temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('exige perfil administrador e validação do mesmo pacote antes de gravar', async () => {
    const zip = zipDoPacote(gerarPacoteSintetico({ pessoas: 2, inicio: 1 }));
    const negado = await requisitar({
      metodo: 'POST',
      rota: 'admin/cargas?modo=validar',
      corpo: zip,
      sessao: sessao('analista'),
    });
    expect(negado.status).toBe(403);
    const semValidacao = await requisitar({
      metodo: 'POST',
      rota: 'admin/cargas?modo=gravar',
      corpo: zip,
      sessao: sessao(),
    });
    expect(semValidacao.status).toBe(409);
    const outra = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas?modo=gravar&validacao=${'a'.repeat(64)}`,
      corpo: zip,
      sessao: sessao(),
    });
    expect(outra.status).toBe(409);
    expect(await contar('pessoa')).toBe(0);
  });

  it('valida sem gravar, grava o pacote inteiro e repete sem mudar nada', async () => {
    const pacote = gerarPacoteSintetico({ pessoas: 30, inicio: 100 });
    const zip = zipDoPacote(pacote);
    const validacao = await enviar(zip);
    expect(validacao.status, validacao.corpo).toBe(200);
    expect(validacao.relatorio?.cargaId).toBeNull();
    expect(validacao.relatorio?.contagens.pessoa).toMatchObject({ linhas: 30, incluir: 30, rejeitadas: 0 });
    expect(validacao.relatorio?.contagens.vinculo?.incluir).toBe(pacote.vinculo.length);
    expect(await contar('pessoa')).toBe(0);

    const gravada = await gravar(zip);
    expect(gravada.cargaId).not.toBeNull();
    expect(await contar('pessoa')).toBe(30);
    expect(await contar('matricula')).toBe(pacote.matricula.length);
    expect(await contar('vinculo')).toBe(pacote.vinculo.length);
    expect(await contar('dependente')).toBe(pacote.dependente.length);
    expect(await contar('historico_funcional')).toBe(pacote.historico_funcional.length);
    expect(await contar('historico_financeiro')).toBe(pacote.historico_financeiro.length);
    const carga = (
      await banco().query('SELECT canal, modo, situacao FROM importacao.carga WHERE id = $1', [gravada.cargaId])
    ).rows[0];
    expect(carga).toEqual({ canal: 'arquivo', modo: 'incremental', situacao: 'gravada' });

    const repetida = await enviar(zip, { gravar: true });
    expect(repetida.status, repetida.corpo).toBe(200);
    expect(repetida.relatorio?.cargaId).toBeNull();
    expect(repetida.relatorio?.podeGravar).toBe(false);
    expect(repetida.relatorio?.contagens.pessoa).toMatchObject({ incluir: 0, alterar: 0, inalteradas: 30 });
  });

  it('grava os valores exatamente como vieram, cifra o que é pessoal e não expõe dado pessoal no relatório', async () => {
    const pacote = gerarPacoteSintetico({ pessoas: 3, inicio: 200 });
    const pessoa = pacote.pessoa[0];
    const relatorio = await gravar(zipDoPacote(pacote));
    expect(JSON.stringify(relatorio)).not.toContain(pessoa.cpf);
    const linha = (
      await banco().query(
        `SELECT id::text, cpf_cifrado, nome, to_char(data_nascimento, 'YYYY-MM-DD') AS nascimento,
      nome_mae_cifrado, end_cep_cifrado, agencia_cifrada FROM nucleo.pessoa WHERE cpf_hash = $1`,
        [protetor.hashCpf(pessoa.cpf)],
      )
    ).rows[0];
    expect(linha.nome).toBe(pessoa.nome);
    expect(linha.nascimento).toBe(pessoa.data_nascimento);
    const decifrar = (valor: Buffer, campo: string) =>
      protetor.decifrar(valor, { schema: 'nucleo', tabela: 'pessoa', registroId: linha.id, campo }).toString('utf8');
    expect(linha.cpf_cifrado.includes(Buffer.from(pessoa.cpf))).toBe(false);
    expect(decifrar(linha.cpf_cifrado, 'cpf_cifrado')).toBe(pessoa.cpf);
    expect(decifrar(linha.nome_mae_cifrado, 'nome_mae_cifrado')).toBe(pessoa.nome_mae);
    expect(decifrar(linha.end_cep_cifrado, 'end_cep_cifrado')).toBe(pessoa.end_cep);
    expect(decifrar(linha.agencia_cifrada, 'agencia_cifrada')).toBe(pessoa.agencia);
    const financeiro = pacote.historico_financeiro[0];
    const valor = (
      await banco().query('SELECT valor::text AS valor FROM nucleo.historico_financeiro WHERE id = $1', [financeiro.id])
    ).rows[0].valor;
    expect(valor).toBe(financeiro.valor);
    const vinculo = pacote.vinculo[0];
    const gravado = (
      await banco().query(
        `SELECT to_char(horario_inicio, 'HH24:MI') AS inicio, jornada_semanal FROM nucleo.vinculo
      WHERE matricula = $1 AND numero_vinculo = $2`,
        [vinculo.matricula, vinculo.numero_vinculo],
      )
    ).rows[0];
    expect(gravado).toEqual({ inicio: vinculo.horario_inicio, jornada_semanal: vinculo.jornada_semanal });
  });

  it('rejeita linhas inválidas ou sem referência com motivo, sem inventar nada', async () => {
    const pacote = gerarPacoteSintetico({ pessoas: 2, inicio: 300, segundaMatriculaACada: 0, segundoVinculoACada: 0 });
    pacote.pessoa[1] = { ...pacote.pessoa[1], cpf: '12345678900' };
    pacote.vinculo.push({ ...pacote.vinculo[0], matricula: '999999', numero_vinculo: 1 });
    pacote.historico_funcional.push({
      ...pacote.historico_funcional[0],
      id: 999_999,
      tipo: 'FALTA',
      situacao: 'GOZADAS',
    });
    pacote.historico_financeiro.push({ ...pacote.historico_financeiro[0], id: 999_998, numero_vinculo: 7 });
    pacote.dependente.push({
      cpf_titular: pacote.pessoa[0].cpf,
      seq: 9,
      nome: 'DEPENDENTE FICTICIO',
      cpf_dependente: pacote.pessoa[0].cpf,
      parentesco: 'FILHO',
      data_nascimento: '2015-01-01',
    });
    const resposta = await enviar(zipDoPacote(pacote));
    expect(resposta.status, resposta.corpo).toBe(200);
    const relatorio = resposta.relatorio as RespostaCarga;
    const motivos = relatorio.ocorrencias.map((o) => `${o.tabela}:${o.tipo}:${o.motivo}`).join('\n');
    expect(motivos).toContain('pessoa:rejeitada:CPF: informe um CPF com dígitos verificadores válidos.');
    expect(motivos).toContain('matricula:rejeitada:A pessoa (CPF) da matrícula não existe ou foi rejeitada.');
    expect(motivos).toContain('vinculo:rejeitada:A matrícula do vínculo não existe ou foi rejeitada.');
    expect(motivos).toContain(
      'historico_funcional:rejeitada:Tipo de registro: período aquisitivo, situação e terço só valem para FERIAS.',
    );
    expect(motivos).toContain(
      'historico_financeiro:rejeitada:O vínculo (matrícula + número) do histórico não existe ou foi rejeitado.',
    );
    expect(motivos).toContain(
      'dependente:rejeitada:CPF do dependente: o CPF do dependente não pode ser o CPF do titular.',
    );
    expect(motivos).not.toContain(pacote.pessoa[0].cpf);
    expect(relatorio.contagens.pessoa).toMatchObject({ incluir: 1, rejeitadas: 1 });
  });

  it('rejeita o pacote com coluna desconhecida ou tabela inexistente', async () => {
    const pacote = gerarPacoteSintetico({ pessoas: 1, inicio: 400 });
    const colunas = ['cpf', 'nome', 'data_nascimento', 'origem'];
    const comOrigem = zipDe({ 'pessoa.csv': csvDaTabela('pessoa', [{ ...pacote.pessoa[0], origem: 'X' }], colunas) });
    const resposta = await enviar(comOrigem);
    expect(resposta.status).toBe(422);
    expect(resposta.corpo).toContain('Coluna(s) desconhecida(s) em pessoa: origem');
    const tabelaErrada = zipDe({ 'afastamentos.csv': Buffer.from('a;b\n1;2\n') });
    expect((await enviar(tabelaErrada)).status).toBe(422);
  });

  it('aceita XLSX de uma tabela, datas em série do Excel e altera registros existentes', async () => {
    const pacote = gerarPacoteSintetico({
      pessoas: 1,
      inicio: 500,
      historicosPorVinculo: 0,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
    });
    await gravar(zipDoPacote(pacote));
    const pessoa = pacote.pessoa[0];
    const colunas = ['cpf', 'nome', 'data_nascimento', 'sexo'];
    // 1980-01-01 = série 29221 no Excel.
    const xlsx = escreverXlsx([colunas, [pessoa.cpf, 'PESSOA FICTICIA RENOMEADA', '29221', 'F']]);
    const relatorio = await gravar(xlsx, { tabela: 'pessoa' });
    expect(relatorio.contagens.pessoa).toMatchObject({ alterar: 1 });
    const linha = (
      await banco().query(
        `SELECT nome, to_char(data_nascimento, 'YYYY-MM-DD') AS nascimento, nome_mae_cifrado
      FROM nucleo.pessoa WHERE cpf_hash = $1`,
        [protetor.hashCpf(pessoa.cpf)],
      )
    ).rows[0];
    expect(linha.nome).toBe('PESSOA FICTICIA RENOMEADA');
    expect(linha.nascimento).toBe('1980-01-01');
    // Coluna ausente do arquivo é vazia: o sistema não preserva nem completa o valor anterior.
    expect(linha.nome_mae_cifrado).toBeNull();
  });

  it('desfaz uma carga e recusa desfazer quando carga posterior tocou os mesmos registros', async () => {
    const pacote = gerarPacoteSintetico({ pessoas: 2, inicio: 600, segundaMatriculaACada: 0, segundoVinculoACada: 0 });
    const primeira = await gravar(zipDoPacote(pacote));
    const alterado = { ...pacote, pessoa: pacote.pessoa.map((p) => ({ ...p, estado_civil: 'CASADO' })) };
    const segunda = await gravar(zipDoPacote(alterado, ['pessoa']));
    expect(segunda.contagens.pessoa?.alterar).toBe(2);
    const recusa = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas/${primeira.cargaId}/desfazer`,
      sessao: sessao(),
    });
    expect(recusa.status).toBe(409);
    expect(recusa.corpo).toContain('carga posterior');
    const desfeitaSegunda = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas/${segunda.cargaId}/desfazer`,
      sessao: sessao(),
    });
    expect(desfeitaSegunda.status, desfeitaSegunda.corpo).toBe(200);
    const estado = (
      await banco().query('SELECT estado_civil FROM nucleo.pessoa WHERE cpf_hash = $1', [
        protetor.hashCpf(pacote.pessoa[0].cpf),
      ])
    ).rows[0];
    expect(estado.estado_civil).toBeNull();
    const desfeitaPrimeira = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas/${primeira.cargaId}/desfazer`,
      sessao: sessao(),
    });
    expect(desfeitaPrimeira.status, desfeitaPrimeira.corpo).toBe(200);
    expect(
      (
        await banco().query('SELECT count(*)::int AS total FROM nucleo.pessoa WHERE cpf_hash = $1', [
          protetor.hashCpf(pacote.pessoa[0].cpf),
        ])
      ).rows[0].total,
    ).toBe(0);
    const lista = await requisitar({ metodo: 'GET', rota: 'admin/cargas?limite=5', sessao: sessao() });
    expect(lista.status).toBe(200);
    const situacoes = (JSON.parse(lista.corpo) as { itens: { id: string; situacao: string }[] }).itens;
    expect(situacoes.find((c) => c.id === primeira.cargaId)?.situacao).toBe('desfeita');
  });

  it('modo completa marca registros ausentes para conferência sem apagar nada', async () => {
    const antes = await contar('pessoa');
    const pacote = gerarPacoteSintetico({ pessoas: 1, inicio: 700, historicosPorVinculo: 0 });
    const relatorio = await gravar(zipDoPacote(pacote, ['pessoa']), { completa: true });
    const removidas = relatorio.ocorrencias.filter((o) => o.tipo === 'removida');
    expect(removidas.length + relatorio.ocorrenciasOmitidas).toBeGreaterThanOrEqual(antes);
    expect(await contar('pessoa')).toBe(antes + 1);
  });

  it('recusa matrícula que já pertence a outra pessoa como divergência', async () => {
    const primeira = gerarPacoteSintetico({
      pessoas: 1,
      inicio: 800,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 0,
    });
    await gravar(zipDoPacote(primeira));
    const outraPessoa = gerarPacoteSintetico({
      pessoas: 1,
      inicio: 801,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 0,
    });
    outraPessoa.matricula[0] = { ...outraPessoa.matricula[0], matricula: primeira.matricula[0].matricula };
    const resposta = await enviar(zipDoPacote(outraPessoa, ['pessoa', 'matricula']));
    expect(resposta.relatorio?.ocorrencias.some((o) => o.tipo === 'divergente' && o.tabela === 'matricula')).toBe(true);
  });

  /** Processa um pacote lido direto no motor, sem gravar (transação desfeita), com todas as ocorrências. */
  async function processarSemGravar(
    lido: ReturnType<typeof lerPacote>,
    opcoes: { completa?: boolean; ocorrenciasLeitura?: RelatorioCarga['ocorrencias'] } = {},
  ) {
    if (!poolAplicativo) throw new Error('Pool indisponível.');
    const cliente = await poolAplicativo.connect();
    try {
      await cliente.query('BEGIN');
      const { relatorio } = await processarCarga(cliente, protetor, lido.pacote, {
        canal: 'arquivo',
        modo: opcoes.completa ? 'completa' : 'incremental',
        usuarioId: null,
        gravar: false,
        hashPacote: 'e'.repeat(64),
        tabelas: lido.tabelas,
        ocorrenciasLeitura: opcoes.ocorrenciasLeitura ?? lido.ocorrencias,
        limiteOcorrencias: 1_000_000,
      });
      return relatorio;
    } finally {
      await cliente.query('ROLLBACK');
      cliente.release();
    }
  }

  it('matrícula 2 repetida no envio ou já usada por outra matrícula vira divergência e não derruba a carga', async () => {
    const opcoesGerador = { segundaMatriculaACada: 0, segundoVinculoACada: 0, historicosPorVinculo: 1 };
    const base = gerarPacoteSintetico({ pessoas: 1, inicio: 830, ...opcoesGerador });
    base.matricula[0] = { ...base.matricula[0], matricula_2: 'M2-830' };
    await gravar(zipDoPacote(base));

    const novo = gerarPacoteSintetico({ pessoas: 4, inicio: 831, ...opcoesGerador });
    novo.matricula[0] = { ...novo.matricula[0], matricula_2: 'M2-830' };
    novo.matricula[1] = { ...novo.matricula[1], matricula_2: 'M2-REPETIDA' };
    novo.matricula[2] = { ...novo.matricula[2], matricula_2: 'M2-REPETIDA' };
    novo.matricula[3] = { ...novo.matricula[3], matricula_2: 'M2-834' };
    // A matrícula que já tem a matrícula 2 no cadastro vem de novo, igual: não é divergência (quem diverge
    // é a outra matrícula que reivindica a mesma matrícula 2).
    for (const tabela of ['pessoa', 'matricula', 'vinculo', 'historico_funcional', 'historico_financeiro'] as const) {
      (novo[tabela] as unknown[]).push(...base[tabela]);
    }
    const relatorio = await gravar(zipDoPacote(novo));
    expect(relatorio.cargaId).not.toBeNull();
    expect(relatorio.contagens.matricula).toMatchObject({ linhas: 5, incluir: 1, inalteradas: 1, divergentes: 3 });
    const divergentes = relatorio.ocorrencias.filter((o) => o.tabela === 'matricula' && o.tipo === 'divergente');
    expect(divergentes.map((o) => o.posicao)).toEqual([2, 3, 4]);
    expect(divergentes[0].motivo).toContain('outra matrícula');
    expect(divergentes[1].motivo).toContain('mais de uma matrícula');
    expect(JSON.stringify(relatorio)).not.toContain('M2-');
    // Vínculos e históricos da matrícula divergente não são gravados; o restante da carga segue.
    expect(relatorio.contagens.vinculo).toMatchObject({ incluir: 1, inalteradas: 1, rejeitadas: 3 });
    expect(relatorio.contagens.historico_funcional).toMatchObject({ incluir: 1, inalteradas: 1, rejeitadas: 3 });
    expect(relatorio.contagens.historico_financeiro).toMatchObject({ incluir: 1, inalteradas: 1, rejeitadas: 3 });
    expect(relatorio.contagens.pessoa).toMatchObject({ incluir: 4, inalteradas: 1 });
    const gravadas = (
      await banco().query<{ matricula: string; matricula_2: string | null }>(
        'SELECT matricula, matricula_2 FROM nucleo.matricula WHERE matricula = ANY($1::text[]) ORDER BY matricula',
        [novo.matricula.map((m) => m.matricula)],
      )
    ).rows;
    expect(gravadas).toEqual([
      { matricula: '100830', matricula_2: 'M2-830' },
      { matricula: '100834', matricula_2: 'M2-834' },
    ]);
    expect(
      (
        await banco().query('SELECT count(*)::int AS total FROM nucleo.vinculo WHERE matricula = ANY($1::text[])', [
          ['100831', '100832', '100833'],
        ])
      ).rows[0].total,
    ).toBe(0);
  });

  it('modo completa não acusa como ausente o registro que veio no envio em linha recusada', async () => {
    const base = gerarPacoteSintetico({
      pessoas: 2,
      inicio: 840,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 1,
    });
    expect(base.dependente).toHaveLength(1);
    await gravar(zipDoPacote(base));
    const pessoaId = (
      await banco().query<{ id: string }>('SELECT id::text FROM nucleo.pessoa WHERE cpf_hash = $1', [
        protetor.hashCpf(base.pessoa[0].cpf),
      ])
    ).rows[0].id;
    const titularDependente = (
      await banco().query<{ id: string }>('SELECT id::text FROM nucleo.pessoa WHERE cpf_hash = $1', [
        protetor.hashCpf(base.dependente[0].cpf_titular),
      ])
    ).rows[0].id;

    const envio: PacoteSintetico = structuredClone(base);
    // Uma linha recusada na leitura por tabela, com a chave do registro existente intacta.
    envio.pessoa[0] = { ...envio.pessoa[0], data_nascimento: '2020-13-45' };
    envio.matricula[0] = { ...envio.matricula[0], matricula_2: 'M'.repeat(16) };
    envio.vinculo[0] = { ...envio.vinculo[0], data_desligamento: '1900-01-01' };
    envio.historico_funcional[0] = { ...envio.historico_funcional[0], tipo: 'FALTA', situacao: 'GOZADAS' };
    envio.historico_financeiro[0] = { ...envio.historico_financeiro[0], valor: 'abc' };
    envio.dependente[0] = { ...envio.dependente[0], cpf_dependente: envio.dependente[0].cpf_titular };
    const relatorio = await processarSemGravar(lerPacote(zipDoPacote(envio)), { completa: true });
    const recusadas = relatorio.ocorrencias
      .filter((o) => o.tipo === 'rejeitada')
      .map((o) => o.tabela)
      .sort();
    expect(recusadas).toEqual([
      'dependente',
      'historico_financeiro',
      'historico_funcional',
      'matricula',
      'pessoa',
      'vinculo',
    ]);
    const removidas = relatorio.ocorrencias.filter((o) => o.tipo === 'removida');
    expect(removidas.length).toBeGreaterThan(0);
    const acusadas = removidas.map((o) => `${o.tabela}: ${o.motivo}`);
    expect(acusadas.filter((m) => m.includes(pessoaId))).toEqual([]);
    expect(acusadas.filter((m) => m.includes(`Matrícula ${base.matricula[0].matricula} `))).toEqual([]);
    expect(
      acusadas.filter((m) => m.includes(`Vínculo ${base.vinculo[0].matricula}/${base.vinculo[0].numero_vinculo} `)),
    ).toEqual([]);
    expect(
      acusadas.filter(
        (m) => m.includes(`Histórico ${base.historico_funcional[0].id} `) && m.startsWith('historico_funcional'),
      ),
    ).toEqual([]);
    expect(
      acusadas.filter(
        (m) => m.includes(`Histórico ${base.historico_financeiro[0].id} `) && m.startsWith('historico_financeiro'),
      ),
    ).toEqual([]);
    expect(acusadas.filter((m) => m.includes(`da pessoa ${titularDependente} `))).toEqual([]);
  });

  it('modo completa não acusa como ausente o registro que veio no envio e ficou divergente ou recusado pelo motor', async () => {
    const base = gerarPacoteSintetico({
      pessoas: 1,
      inicio: 850,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 0,
    });
    await gravar(zipDoPacote(base));
    const outra = gerarPacoteSintetico({
      pessoas: 1,
      inicio: 851,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 0,
    });
    await gravar(zipDoPacote(outra));
    // A matrícula de base vem atribuída a outra pessoa (divergente); o vínculo dela vem repetido (o segundo é recusado).
    const envio: PacoteSintetico = structuredClone(base);
    envio.matricula[0] = { ...envio.matricula[0], cpf: outra.pessoa[0].cpf };
    envio.vinculo.push({ ...envio.vinculo[0] });
    const relatorio = await processarSemGravar(lerPacote(zipDoPacote(envio, ['pessoa', 'matricula', 'vinculo'])), {
      completa: true,
    });
    expect(relatorio.ocorrencias.some((o) => o.tabela === 'matricula' && o.tipo === 'divergente')).toBe(true);
    expect(relatorio.ocorrencias.some((o) => o.tabela === 'vinculo' && o.tipo === 'rejeitada')).toBe(true);
    const acusadas = relatorio.ocorrencias.filter((o) => o.tipo === 'removida').map((o) => o.motivo);
    expect(acusadas.filter((m) => m.includes(`Matrícula ${base.matricula[0].matricula} `))).toEqual([]);
    expect(acusadas.filter((m) => m.includes(`Vínculo ${base.vinculo[0].matricula}/1 `))).toEqual([]);
  });

  it('contagens do relatório incluem as rejeitadas e as divergentes vindas da leitura', async () => {
    const lido = lerPacote(
      zipDoPacote(gerarPacoteSintetico({ pessoas: 1, inicio: 860, segundaMatriculaACada: 0, segundoVinculoACada: 0 }), [
        'vinculo',
      ]),
    );
    const relatorio = await processarSemGravar(lido, {
      ocorrenciasLeitura: [
        { tabela: 'vinculo', posicao: 3, tipo: 'rejeitada', motivo: 'Linha recusada na leitura (teste).' },
        { tabela: 'vinculo', posicao: 4, tipo: 'divergente', motivo: 'Linha divergente na leitura (teste).' },
        { tabela: 'vinculo', posicao: 5, tipo: 'divergente', motivo: 'Linha divergente na leitura (teste).' },
      ],
    });
    // 1 linha no pacote (recusada pelo motor: a matrícula não existe) + 1 recusada e 2 divergentes na leitura.
    expect(relatorio.contagens.vinculo).toMatchObject({ linhas: 4, rejeitadas: 2, divergentes: 2 });
  });

  it('não grava nada quando a gravação falha no meio e serializa cargas simultâneas', async () => {
    if (!poolAplicativo) throw new Error('Pool indisponível.');
    const antes = {
      pessoa: await contar('pessoa'),
      vinculo: await contar('vinculo'),
      cargas: (await banco().query('SELECT count(*)::int AS total FROM importacao.carga')).rows[0].total,
    };
    const pacote = gerarPacoteSintetico({ pessoas: 5, inicio: 900 });
    const lido = lerPacote(zipDoPacote(pacote));
    const cliente = await poolAplicativo.connect();
    try {
      await cliente.query('BEGIN');
      // Falha sintética na gravação dos vínculos, depois de pessoas e matrículas já inseridas na transação.
      const consultaOriginal = cliente.query.bind(cliente);
      const comFalha = new Proxy(cliente, {
        get(alvo, propriedade) {
          if (propriedade !== 'query') return Reflect.get(alvo, propriedade);
          return (texto: unknown, ...resto: unknown[]) => {
            if (typeof texto === 'string' && texto.includes('INSERT INTO nucleo.vinculo'))
              return Promise.reject(new Error('Falha sintética de disco.'));
            return (consultaOriginal as (...a: unknown[]) => unknown)(texto, ...resto);
          };
        },
      });
      await expect(
        processarCarga(comFalha, protetor, lido.pacote, {
          canal: 'arquivo',
          modo: 'incremental',
          usuarioId: usuarios.get('admin')?.id ?? null,
          gravar: true,
          hashPacote: 'f'.repeat(64),
          tabelas: lido.tabelas,
          ocorrenciasLeitura: lido.ocorrencias,
        }),
      ).rejects.toThrow('Falha sintética de disco.');
      await cliente.query('ROLLBACK');
    } finally {
      cliente.release();
    }
    expect(await contar('pessoa')).toBe(antes.pessoa);
    expect((await banco().query('SELECT count(*)::int AS total FROM importacao.carga')).rows[0].total).toBe(
      antes.cargas,
    );

    const [a, b] = await Promise.all([
      enviar(zipDoPacote(gerarPacoteSintetico({ pessoas: 10, inicio: 950 })), { gravar: true }),
      enviar(zipDoPacote(gerarPacoteSintetico({ pessoas: 10, inicio: 970 })), { gravar: true }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await contar('pessoa')).toBe(antes.pessoa + 20);
    expect(await contar('vinculo')).toBeGreaterThan(antes.vinculo);
  });

  it('valida e grava 40 mil linhas por tabela sem alterar nenhum valor', async () => {
    const pacote: PacoteSintetico = gerarPacoteSintetico({
      pessoas: 40_000,
      inicio: 1_000_000,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 1,
    });
    pacote.dependente = [];
    const relatorio = await gravar(zipDoPacote(pacote));
    expect(relatorio.contagens.pessoa).toMatchObject({ linhas: 40_000, incluir: 40_000, rejeitadas: 0 });
    expect(relatorio.contagens.historico_financeiro).toMatchObject({ linhas: 40_000, incluir: 40_000 });
    const amostra = pacote.pessoa[39_999];
    const linha = (
      await banco().query('SELECT nome FROM nucleo.pessoa WHERE cpf_hash = $1', [protetor.hashCpf(amostra.cpf)])
    ).rows[0];
    expect(linha.nome).toBe(amostra.nome);
    expect(cpfSintetico(1)).toHaveLength(11);
  }, 600_000);

  it('atende 64 usuários simultâneos por perfil e mistos sobre 20 mil vínculos via HTTPS', async () => {
    const volume = gerarPacoteSintetico({ pessoas: 17_000, inicio: 3_000_000, historicosPorVinculo: 1 });
    volume.dependente = [];
    await gravar(zipDoPacote(volume));
    expect(await contar('vinculo')).toBeGreaterThanOrEqual(20_000);
    // A carga atualiza as estatísticas do núcleo ao confirmar (ANALYZE explícito, não o autovacuum):
    // sem elas a busca por nome usa um plano que junta todas as pessoas e estoura a fila do pool.
    const semAnalise = await banco().query<{ relname: string }>(`SELECT relname FROM pg_stat_user_tables
      WHERE schemaname = 'nucleo' AND relname IN ('pessoa', 'matricula', 'vinculo', 'historico_funcional', 'historico_financeiro')
        AND last_analyze IS NULL`);
    expect(semAnalise.rows.map((linha) => linha.relname)).toEqual([]);
    const senhaHash = await gerarHashSenha(senhaUsuarios);
    const grupos = new Map<string, Sessao[]>();
    for (const papel of ['analista', 'coordenador', 'admin']) {
      const sessoes: Sessao[] = [];
      for (let indice = 0; indice < 64; indice += 1) {
        const matricula = `CARGA-${papel}-${indice}`;
        await banco().query(
          `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, 'Usuário de carga fictício', $3, $4, false)`,
          [randomUUID(), matricula, senhaHash, papel],
        );
        const login = await requisitar({
          metodo: 'POST',
          rota: 'auth/login',
          tipoConteudo: 'application/json',
          corpo: Buffer.from(JSON.stringify({ matricula, senha: senhaUsuarios })),
        });
        expect(login.status, login.corpo).toBe(200);
        if (!login.cookie) throw new Error('Sessão de carga ausente.');
        sessoes.push({ cookie: login.cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf });
      }
      grupos.set(papel, sessoes);
    }
    // 64 sessões mistas: 22 de analistas e 21 de cada outro perfil.
    grupos.set(
      'mistos',
      [...grupos.values()].flatMap((sessoes, indice) => sessoes.slice(0, indice === 0 ? 22 : 21)),
    );
    const vinculo = (
      await banco().query<{ pessoa_id: string; id: string }>(
        'SELECT pessoa_id::text, id::text FROM nucleo.vinculo WHERE matricula = $1 AND numero_vinculo = 1',
        [volume.vinculo[0].matricula],
      )
    ).rows[0];
    for (const [perfil, sessoes] of grupos) {
      expect(new Set(sessoes.map((s) => s.cookie)).size).toBe(64);
      const tempos: number[] = [];
      for (const rota of [
        'auth/me',
        'servidores?q=PESSOA&tipo=nome&limite=50',
        `servidores/${vinculo.pessoa_id}/referencias?vinculoId=${vinculo.id}`,
      ]) {
        await Promise.all(
          sessoes.map(async (sessao) => {
            const inicio = performance.now();
            const resposta = await requisitar({ metodo: 'GET', rota, sessao });
            tempos.push(performance.now() - inicio);
            expect(resposta.status, `${perfil}: ${rota}: ${resposta.corpo}`).toBe(200);
          }),
        );
      }
      tempos.sort((a, b) => a - b);
      const p95 = tempos[Math.ceil(tempos.length * 0.95) - 1];
      const maximo = tempos[tempos.length - 1];
      console.log(
        `Carga HTTPS: perfil=${perfil}, usuários=64, requisições=${tempos.length}, erros=0, p95=${p95.toFixed(1)} ms, máximo=${maximo.toFixed(1)} ms.`,
      );
      // Latência sob 64 requisições simultâneas só é medida localmente (hardware do servidor);
      // no CI vale apenas a ausência de erros e de espera residual no pool.
      if (!EM_CI) {
        expect(p95).toBeLessThan(5000);
        expect(maximo).toBeLessThan(10000);
      }
      expect(poolAplicativo?.waitingCount).toBe(0);
    }
  }, 600_000);
});
