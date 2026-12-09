import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import type { IncomingHttpHeaders } from 'node:http';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  dadosFontePreviaDofSchema,
  historicoEmissoesSchema,
  listaDocumentosSchema,
  preconferenciaDofSchema,
  previaConferidaDofSchema,
  rascunhoDofSchema,
  respostaSessaoSchema,
  resultadoConferenciaDofSchema,
  resultadoCopiaEmitidoSchema,
  resultadoExclusaoDocumentoSchema,
  situacaoEmissaoSchema,
  snapshotEmissaoDofSchema,
  type AjustesCadastro,
  type Configuracao,
  type SituacaoEmissao,
} from '@sisdoc/contratos';
import { renderizarEmissaoDof } from '@sisdoc/templates';
import EmbeddedPostgres from 'embedded-postgres';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarAplicacao } from '../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../apps/api/dist/configuracao.js';
import { ArmazenamentoPdf } from '../apps/api/dist/documentos/armazenamento-pdf.js';
import { ProcessadorPdfEmissao } from '../apps/api/dist/documentos/processador-pdf-emissao.js';
import { MENSAGEM_SEM_APROVACAO } from '../apps/api/dist/documentos/emissoes.js';
import { WorkerPdfEmissao } from '../apps/api/dist/documentos/worker-pdf-emissao.js';
import { ProtetorDados } from '../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../apps/api/dist/seguranca/senhas.js';
import { consultarModeloVigente, registrarAprovacaoModelo } from '../apps/api/dist/setup/aprovacao-modelo.js';
import { instalar, type OpcoesInstalacao } from '../apps/api/dist/setup/instalador.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { inserirFonteSintetica } from './apoio/fonte-sintetica.js';
import { contaServicoTeste, iniciarPostgres, origemTeste, pastaInstalacaoTeste } from './apoio/ambiente-servico';

const senhaMigrador = 'MigracaoEmissaoFicticia!12345';
const senhaAplicativo = 'AplicativoEmissaoFicticio!12345';
const senhaAdmin = 'AdministradorEmissaoFicticio!12345';
const senhaUsuarios = 'UsuarioEmissaoFicticio!12345';

type Sessao = { cookie: string; csrf: string };
type Resposta = { status: number | undefined; corpo: string; bruto: Buffer; headers: IncomingHttpHeaders };

async function portaLivre(): Promise<number> {
  const servidor = net.createServer();
  await new Promise<void>((resolve, reject) => servidor.once('error', reject).listen(0, '127.0.0.1', resolve));
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Porta temporária indisponível.');
  await new Promise<void>((resolve, reject) => servidor.close((erro) => (erro ? reject(erro) : resolve())));
  return endereco.port;
}

describe('emissão da DOF em recursos descartáveis', () => {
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
  let opcoes: OpcoesInstalacao;
  let worker: WorkerPdfEmissao;
  let contadorCpf = 0;
  const usuarios = new Map<string, { id: string; matricula: string; papel: string; sessao: Sessao }>();
  const emissoes: SituacaoEmissao[] = [];
  const emissoesPendentes: Array<{ documentoId: string; revisao: number; provaFonte: string }> = [];
  const workerAnterior = process.env.SISDOC_WORKER_PDF;

  function banco(): Client {
    if (!migrador) throw new Error('Conexão de migração indisponível.');
    return migrador;
  }

  function sessao(chave: string): Sessao {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.sessao;
  }

  function idUsuario(chave: string): string {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.id;
  }

  async function requisitar(opcoesPedido: {
    metodo: 'GET' | 'POST' | 'PATCH';
    rota: string;
    corpo?: unknown;
    sessao?: Sessao;
    cookie?: string;
    provaFonte?: string;
    chave?: string;
  }): Promise<Resposta> {
    const conteudo = opcoesPedido.corpo === undefined ? undefined : JSON.stringify(opcoesPedido.corpo);
    const cookie = opcoesPedido.sessao?.cookie ?? opcoesPedido.cookie;
    return new Promise((resolve, reject) => {
      const pedido = http.request(
        {
          host: '127.0.0.1',
          port: portaHttps,
          path: `/api/v1/${opcoesPedido.rota}`,
          method: opcoesPedido.metodo,
          agent: false,
          timeout: 20000,
          headers: {
            Origin: origemTeste,
            ...(conteudo === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...(cookie ? { Cookie: cookie } : {}),
            ...(opcoesPedido.sessao ? { 'X-CSRF-Token': opcoesPedido.sessao.csrf } : {}),
            ...(opcoesPedido.provaFonte === undefined ? {} : { 'X-Sisdoc-Fonte-Dof': opcoesPedido.provaFonte }),
            ...(opcoesPedido.chave === undefined ? {} : { 'Idempotency-Key': opcoesPedido.chave }),
          },
        },
        (resposta) => {
          const partes: Buffer[] = [];
          resposta.on('data', (parte: Buffer) => partes.push(parte));
          resposta.on('end', () => {
            const bruto = Buffer.concat(partes);
            resolve({ status: resposta.statusCode, corpo: bruto.toString('utf8'), bruto, headers: resposta.headers });
          });
          resposta.on('error', reject);
        },
      );
      pedido.once('timeout', () =>
        pedido.destroy(new Error(`Tempo HTTPS esgotado em ${opcoesPedido.metodo} ${opcoesPedido.rota}.`)),
      );
      pedido.once('error', reject);
      pedido.end(conteudo);
    });
  }

  async function criarUsuario(chave: string, papel: string): Promise<void> {
    const id = randomUUID();
    const matricula = `EMISSAO-${chave.toUpperCase()}`;
    await banco().query(
      `
      INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
      VALUES ($1, $2, $3, $4, $5, false)
    `,
      [id, matricula, `Operador sintético ${chave}`, await gerarHashSenha(senhaUsuarios), papel],
    );
    const login = await requisitar({ metodo: 'POST', rota: 'auth/login', corpo: { matricula, senha: senhaUsuarios } });
    expect(login.status, login.corpo).toBe(200);
    const cookie = login.headers['set-cookie']?.[0].split(';')[0];
    if (!cookie) throw new Error('Cookie sintético ausente.');
    usuarios.set(chave, {
      id,
      matricula,
      papel,
      sessao: { cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf },
    });
  }

  async function criarFonte(nome: string): Promise<{ pessoaId: string; vinculoId: string }> {
    contadorCpf += 1;
    const { pessoaId, vinculoId } = await inserirFonteSintetica(banco(), protetor, {
      nome,
      cpf: cpfSintetico(910000000 + contadorCpf),
      matricula: `E${contadorCpf}`,
    });
    return { pessoaId, vinculoId };
  }

  // Cria a DOF com processo (e, se pedido, início ajustado confirmado pelo próprio autor); devolve id e revisão.
  async function prepararRascunho(
    nome: string,
    autor: string,
    ajustesCadastro?: AjustesCadastro,
    inicioAjustado = false,
  ): Promise<{
    documentoId: string;
    revisao: number;
  }> {
    const { pessoaId, vinculoId } = await criarFonte(nome);
    const calculo = {
      ...(ajustesCadastro ? { ajustesCadastro } : {}),
      pessoaId,
      vinculoId,
      inicio: inicioAjustado ? '1979-01-01' : '1980-01-01',
      fim: '2024-12-31',
      confirmacaoDados: true,
      anos: Array.from({ length: 45 }, (_, indice) => ({
        ano: 1980 + indice,
        abrangencia: 'intervalo_declarado',
        faltas: indice === 3 ? 2 : 0,
        ts: 0,
        pf: 0,
        ip: 0,
        outros: 0,
        pb: 0,
        pv: 0,
        licencaPremio: 0,
      })),
    };
    const criado = await requisitar({
      metodo: 'POST',
      rota: 'documentos',
      sessao: sessao(autor),
      corpo: {
        calculo,
        admissaoEsperada: ajustesCadastro?.admissao ?? '1980-01-01',
        motivo: 'Cálculo sintético de 45 anos',
      },
    });
    expect(criado.status, criado.corpo).toBe(201);
    let rascunho = rascunhoDofSchema.parse(JSON.parse(criado.corpo));
    if (inicioAjustado) {
      // A confirmação do início é do autor (decisão 012); o admin deixou de escrever em documentos (fatia 2).
      const confirmado = await requisitar({
        metodo: 'POST',
        rota: `documentos/${rascunho.id}/confirmar-inicio`,
        sessao: sessao(autor),
        corpo: { revisao: rascunho.revisao, confirmar: true },
      });
      expect(confirmado.status, confirmado.corpo).toBe(201);
      rascunho = rascunhoDofSchema.parse(JSON.parse(confirmado.corpo));
      expect(rascunho.inicioAjustadoConfirmado).toBe(true);
    }
    const processo = await requisitar({
      metodo: 'PATCH',
      rota: `documentos/${rascunho.id}/processo`,
      sessao: sessao(autor),
      corpo: { revisao: rascunho.revisao, processo: '1234/5678', motivo: 'Processo fictício' },
    });
    expect(processo.status, processo.corpo).toBe(200);
    return { documentoId: rascunho.id, revisao: rascunhoDofSchema.parse(JSON.parse(processo.corpo)).revisao };
  }

  // Encaminha o rascunho ao coordenador indicado e devolve a nova revisão.
  async function encaminhar(
    documentoId: string,
    revisao: number,
    autor: string,
    destinatario: string,
  ): Promise<number> {
    const encaminhado = await requisitar({
      metodo: 'POST',
      rota: `documentos/${documentoId}/encaminhar`,
      sessao: sessao(autor),
      corpo: { revisao, destinatarioId: idUsuario(destinatario) },
    });
    expect(encaminhado.status, encaminhado.corpo).toBe(201);
    return rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao;
  }

  // Provas da prévia e da pré-conferência que a emissão direta exige (contracts/permissoes-e-emissao.md §3).
  async function provasPreconferencia(
    documentoId: string,
    quem: string,
  ): Promise<{
    revisao: number;
    provaFonte: string;
    provaRelatorio: string;
  }> {
    const previa = await requisitar({
      metodo: 'GET',
      rota: `documentos/${documentoId}/dados-previa`,
      sessao: sessao(quem),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
    const relatorio = await requisitar({
      metodo: 'GET',
      rota: `documentos/${documentoId}/preconferencia`,
      sessao: sessao(quem),
      provaFonte: fonte.provaFonte,
    });
    expect(relatorio.status, relatorio.corpo).toBe(200);
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    expect(pre.bloqueios).toEqual([]);
    if (!pre.provaRelatorio) throw new Error('Pré-conferência sem prova do relatório.');
    return { revisao: fonte.revisao, provaFonte: fonte.provaFonte, provaRelatorio: pre.provaRelatorio };
  }

  // Cria, completa e encaminha a DOF ao coordenador, que a confere; devolve a prova atual para emitir.
  // Com o mesmo usuário como autor e coordenador, o coordenador confere o próprio rascunho sem encaminhar.
  async function prepararConferida(
    nome = 'Pessoa Emissão Fictícia',
    autor = 'analista',
    coordenador = 'coordenador',
    ajustesCadastro?: AjustesCadastro,
  ): Promise<{
    documentoId: string;
    revisao: number;
    provaFonte: string;
  }> {
    const preparado = await prepararRascunho(nome, autor, ajustesCadastro, Boolean(ajustesCadastro?.admissao));
    const rascunho = { id: preparado.documentoId };
    let revisao = preparado.revisao;
    if (autor !== coordenador) revisao = await encaminhar(rascunho.id, revisao, autor, coordenador);
    const previa = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/dados-previa`,
      sessao: sessao(coordenador),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
    const relatorio = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/preconferencia`,
      sessao: sessao(coordenador),
      provaFonte: fonte.provaFonte,
    });
    expect(relatorio.status, relatorio.corpo).toBe(200);
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    expect(pre.bloqueios).toEqual([]);
    const conferido = await requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/conferir`,
      sessao: sessao(coordenador),
      corpo: { revisao, provaFonte: fonte.provaFonte, provaRelatorio: pre.provaRelatorio, confirmar: true },
    });
    expect(conferido.status, conferido.corpo).toBe(201);
    const resultado = resultadoConferenciaDofSchema.parse(JSON.parse(conferido.corpo));
    const previaConferida = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/dados-previa-conferida`,
      sessao: sessao(coordenador),
    });
    expect(previaConferida.status, previaConferida.corpo).toBe(200);
    const dados = previaConferidaDofSchema.parse(JSON.parse(previaConferida.corpo));
    expect(dados.revisao).toBe(resultado.revisao);
    return { documentoId: rascunho.id, revisao: dados.revisao, provaFonte: dados.fonte.provaFonte };
  }

  function emitir(
    alvo: { documentoId: string; revisao: number; provaFonte: string },
    chave: string,
    quem = 'coordenador',
  ) {
    return requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/emitir`,
      sessao: sessao(quem),
      chave,
      corpo: { revisao: alvo.revisao, provaFonte: alvo.provaFonte },
    });
  }

  async function auditorias(acao: string, entidadeId: string): Promise<number> {
    const consulta = await banco().query<{ total: string }>(
      'SELECT count(*)::text AS total FROM seguranca.auditoria WHERE acao = $1 AND entidade_id = $2',
      [acao, entidadeId],
    );
    return Number(consulta.rows[0].total);
  }

  beforeAll(async () => {
    const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
    if (!path.isAbsolute(temporarios) || /[^\x00-\x7f]/.test(temporarios)) {
      throw new Error(
        'Defina SISDOC_TEST_TEMP com um diretório local absoluto ASCII ou com caminho curto 8.3 existente.',
      );
    }
    temporario = await mkdtemp(path.join(temporarios, 'sisdoc-emissao-'));
    raiz = path.join(await pastaInstalacaoTeste(temporario), `SisDocVerificacao-${randomUUID()}`);
    portaBanco = await portaLivre();
    portaHttps = await portaLivre();
    const listaSenhas = path.join(temporario, 'senhas.txt');
    await Promise.all([writeFile(listaSenhas, 'SenhaComumFicticia!12345\n')]);
    postgres = new EmbeddedPostgres({
      databaseDir: path.join(temporario, 'postgres'),
      user: 'postgres',
      password: 'SuperusuarioEmissaoFicticio!12345',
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
    await administradorBanco.query('CREATE DATABASE sisdoc_emissao OWNER sisdoc_migrador');
    opcoes = {
      raiz,
      porta: portaHttps,
      banco: {
        porta: portaBanco,
        nome: 'sisdoc_emissao',
        migrador: 'sisdoc_migrador',
        senhaMigrador,
        usuario: 'sisdoc_aplicativo',
        senha: senhaAplicativo,
      },
      origemPublica: origemTeste,
      contaServico: contaServicoTeste,
      listaSenhas,
      processos: { mascaras: ['####/####'] },
      administrador: { matricula: 'ADMIN-EMISSAO-FICTICIO', nome: 'Operador Fictício', senha: senhaAdmin },
    };
    await instalar(opcoes);
    config = await carregarConfiguracao(path.join(raiz, 'config', 'aplicacao.json'));
    expect(config.pdf?.diretorio.toLowerCase()).toBe(path.join(raiz, 'pdf').toLowerCase());
    protetor = new ProtetorDados(config.chaves);
    migrador = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_emissao',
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
    });
    // O worker periódico fica desligado para que os testes conduzam os ciclos de forma determinística.
    process.env.SISDOC_WORKER_PDF = 'desligado';
    app = await criarAplicacao(config, poolAplicativo);
    await app.listen(portaHttps, '127.0.0.1');
    worker = new WorkerPdfEmissao(poolAplicativo, config);
    for (const [chave, papel] of [
      ['analista', 'analista'],
      ['analista2', 'analista'],
      ['coordenador', 'coordenador'],
      ['coordenador2', 'coordenador'],
      ['admin', 'admin'],
    ] as const) {
      await criarUsuario(chave, papel);
    }
  });

  afterAll(async () => {
    if (workerAnterior === undefined) delete process.env.SISDOC_WORKER_PDF;
    else process.env.SISDOC_WORKER_PDF = workerAnterior;
    if (worker) await worker.onModuleDestroy();
    if (app) await app.close();
    if (poolAplicativo && !poolAplicativo.ended) await poolAplicativo.end();
    if (migrador) await migrador.end();
    if (administradorBanco) await administradorBanco.end();
    if (pararPostgres) await pararPostgres();
    if (raiz && path.basename(raiz).startsWith('SisDocVerificacao-')) {
      await rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
    if (temporario && path.basename(temporario).startsWith('sisdoc-emissao-')) {
      await rm(temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  it('bloqueia a emissão sem aprovação formal e não permite gravar a aprovação pelo aplicativo', async () => {
    const alvo = await prepararConferida();
    const antes = await banco().query('SELECT count(*)::int AS total FROM documentos.emissao');
    const bloqueada = await emitir(alvo, randomUUID());
    expect(bloqueada.status, bloqueada.corpo).toBe(409);
    expect(JSON.parse(bloqueada.corpo).detail).toBe(MENSAGEM_SEM_APROVACAO);
    // Fatia 2: o admin só consulta documentos; a emissão é recusada pela matriz antes da regra de aprovação.
    const adminBloqueada = await emitir(alvo, randomUUID(), 'admin');
    expect(adminBloqueada.status, adminBloqueada.corpo).toBe(403);
    expect(JSON.parse(adminBloqueada.corpo).detail).toBe('Seu perfil não permite esta ação.');
    expect(MENSAGEM_SEM_APROVACAO).toContain('npm run aprovar-modelo');
    const comFlag = await requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/emitir`,
      sessao: sessao('coordenador'),
      chave: randomUUID(),
      corpo: { revisao: alvo.revisao, provaFonte: alvo.provaFonte, oficial: true },
    });
    expect(comFlag.status).toBe(400);
    const depois = await banco().query('SELECT count(*)::int AS total FROM documentos.emissao');
    expect(depois.rows).toEqual(antes.rows);
    expect((await banco().query('SELECT count(*)::int AS total FROM documentos.numeracao')).rows[0].total).toBe(0);
    expect(
      (await banco().query('SELECT status FROM documentos.documento WHERE id = $1', [alvo.documentoId])).rows[0].status,
    ).toBe('conferido');
    expect(await auditorias('emissao_dof_bloqueada_sem_aprovacao', alvo.documentoId)).toBe(1);

    const aplicativo = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_emissao',
      user: 'sisdoc_aplicativo',
      password: senhaAplicativo,
    });
    await aplicativo.connect();
    try {
      const modelo = await consultarModeloVigente(banco());
      expect(modelo.aprovacaoExistente).toBeNull();
      await banco().query(
        `
        INSERT INTO documentos.aprovacao_modelo
          (id, tipo, regra_versao_id, template_versao_id, aprovado_por, referencia_decisao)
        SELECT $1, 'DOF', $2, t.id, 'Aprovador antigo fictício', 'Somente versão antiga'
        FROM documentos.template_versao t WHERE t.tipo = 'DOF' AND t.versao = 'emissao-dof-1'
      `,
        [randomUUID(), modelo.regra.id],
      );
      const comAprovacaoAntiga = await emitir(alvo, randomUUID());
      expect(comAprovacaoAntiga.status).toBe(409);
      expect(JSON.parse(comAprovacaoAntiga.corpo).detail).toBe(MENSAGEM_SEM_APROVACAO);
      expect((await consultarModeloVigente(banco())).aprovacaoExistente).toBeNull();
      await expect(
        aplicativo.query(
          `
        INSERT INTO documentos.aprovacao_modelo
          (id, tipo, regra_versao_id, template_versao_id, aprovado_por, referencia_decisao)
        VALUES ($1, 'DOF', $2, $3, 'Invasor', 'Sem decisão')
      `,
          [randomUUID(), modelo.regra.id, modelo.template.id],
        ),
      ).rejects.toMatchObject({ code: '42501' });
      const privilegios = await aplicativo.query<{ atualizar: boolean; apagar: boolean }>(`
        SELECT has_table_privilege(current_user, 'documentos.aprovacao_modelo', 'UPDATE') AS atualizar,
          has_table_privilege(current_user, 'documentos.aprovacao_modelo', 'DELETE') AS apagar
      `);
      expect(privilegios.rows[0]).toEqual({ atualizar: false, apagar: false });
    } finally {
      await aplicativo.end();
    }
    emissoesPendentes.push(alvo);
  });

  it('emite DOF com mais de 41 anos após aprovação sintética, de forma idempotente, até o PDF', async () => {
    const aprovacao = await registrarAprovacaoModelo(banco(), {
      tipo: 'DOF',
      aprovadoPor: 'Aprovador fictício de testes',
      referenciaDecisao: 'docs/decisoes/022 (sintética)',
    });
    expect(aprovacao.modelo.template.versao).toBe('emissao-dof-3');
    await expect(
      registrarAprovacaoModelo(banco(), {
        tipo: 'DOF',
        aprovadoPor: 'Outro aprovador',
        referenciaDecisao: 'Repetida',
      }),
    ).rejects.toThrow();
    expect(await auditorias('modelo_aprovado', aprovacao.id)).toBe(1);
    await expect(
      banco().query('UPDATE documentos.aprovacao_modelo SET aprovado_por = $1 WHERE id = $2', ['Outro', aprovacao.id]),
    ).rejects.toMatchObject({ code: '55000' });

    const alvo = emissoesPendentes.shift();
    if (!alvo) throw new Error('DOF conferida sintética ausente.');
    // Fatia 3: o analista emite só o próprio documento; o que não é o autor recebe 404 (regra de linha).
    expect((await emitir(alvo, randomUUID(), 'analista2')).status).toBe(404);
    expect((await emitir(alvo, randomUUID(), 'coordenador2')).status).toBe(404);
    const semChave = await requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/emitir`,
      sessao: sessao('coordenador'),
      corpo: { revisao: alvo.revisao, provaFonte: alvo.provaFonte },
    });
    expect(semChave.status).toBe(400);
    expect(JSON.parse(semChave.corpo).detail).toContain('Idempotency-Key');
    expect((await emitir({ ...alvo, revisao: alvo.revisao - 1 }, randomUUID())).status).toBe(409);
    expect((await emitir({ ...alvo, provaFonte: 'a'.repeat(64) }, randomUUID())).status).toBe(409);
    expect((await banco().query('SELECT count(*)::int AS total FROM documentos.emissao')).rows[0].total).toBe(0);

    const chave = randomUUID();
    const [primeira, repetida] = await Promise.all([emitir(alvo, chave), emitir(alvo, chave)]);
    expect(primeira.status, primeira.corpo).toBe(200);
    expect(repetida.status, repetida.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(primeira.corpo));
    expect(situacaoEmissaoSchema.parse(JSON.parse(repetida.corpo)).emissaoId).toBe(emitida.emissaoId);
    const ano = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(new Date());
    expect(emitida).toMatchObject({
      documentoId: alvo.documentoId,
      tipo: 'DOF',
      numero: `N° 1P/${ano}`,
      status: 'emitido',
    });
    expect(emitida.pdf.disponivel).toBe(false);
    const terceira = await emitir(alvo, chave);
    expect(situacaoEmissaoSchema.parse(JSON.parse(terceira.corpo)).emissaoId).toBe(emitida.emissaoId);
    expect((await banco().query('SELECT count(*)::int AS total FROM documentos.emissao')).rows[0].total).toBe(1);
    expect(
      (
        await banco().query(
          'SELECT count(*)::int AS total FROM documentos.job_pdf j JOIN documentos.emissao e ON e.id = j.emissao_id WHERE e.documento_id = $1',
          [alvo.documentoId],
        )
      ).rows[0].total,
    ).toBe(1);
    expect(
      (await auditorias('dof_emitida', emitida.emissaoId)) + (await auditorias('dof_emitida', alvo.documentoId)),
    ).toBe(1);
    const outra = await prepararConferida();
    const reuso = await emitir(outra, chave);
    expect(reuso.status, reuso.corpo).toBe(409);
    expect(JSON.parse(reuso.corpo).detail).toContain('chave de idempotência');
    emissoesPendentes.push(outra);

    const linha = await banco().query<{
      status: string;
      snapshot_cifrado: Buffer;
      emitido_por: string;
      emitido_em: Date;
    }>(
      `
      SELECT d.status, e.snapshot_cifrado, e.emitido_por, e.emitido_em
      FROM documentos.documento d JOIN documentos.emissao e ON e.documento_id = d.id
      WHERE d.id = $1
    `,
      [alvo.documentoId],
    );
    expect(linha.rows[0].status).toBe('emitido');
    // Princípio VII: o registro da emissão guarda quem e quando (colunas) e a matrícula + número do vínculo (snapshot).
    expect(linha.rows[0].emitido_por).toEqual(expect.any(String));
    expect(linha.rows[0].emitido_em).toBeInstanceOf(Date);
    const textoCifrado = linha.rows[0].snapshot_cifrado.toString('latin1');
    expect(textoCifrado).not.toContain('Pessoa Emissão Fictícia');
    expect(textoCifrado).not.toContain('1234/5678');
    const snapshot = snapshotEmissaoDofSchema.parse(
      JSON.parse(
        protetor
          .decifrar(linha.rows[0].snapshot_cifrado, {
            schema: 'documentos',
            tabela: 'emissao',
            registroId: emitida.emissaoId,
            campo: 'snapshot_cifrado',
          })
          .toString('utf8'),
      ),
    );
    expect(snapshot).toMatchObject({
      classificacao: 'emissao',
      documentoId: alvo.documentoId,
      emissaoId: emitida.emissaoId,
      numero: 1,
      numeroFormatado: emitida.numero,
      processo: '1234/5678',
      nome: 'Pessoa Emissão Fictícia',
      aprovacao: { id: aprovacao.id, aprovadoPor: 'Aprovador fictício de testes' },
      template: { versao: 'emissao-dof-3' },
    });
    expect(snapshot.fonte).toMatchObject({
      matricula: expect.stringMatching(/^E\d+$/),
      numeroVinculo: 1,
      situacao: 'ATIVO',
    });
    expect(snapshot.resultado.periodo.linhas).toHaveLength(45);
    expect(snapshot.resultado.totais.efetivoExercicio).toBeGreaterThan(41 * 365);
    expect(snapshot.assinaturas.emitente.id).toBe(idUsuario('coordenador'));
    expect(snapshot.assinaturas.autor.id).toBe(idUsuario('analista'));
    const html = renderizarEmissaoDof(snapshot);
    expect(html).toContain('DECLARO');
    expect(html).toMatch(/<span class="rotulo">Vínculo<\/span><span class="valor">1<\/span>/);
    expect(html).toContain('São Luís - MA');
    expect(html).toContain('SEMAD');
    expect(html).toContain('Coordenador (a) de Análise de Processos');
    expect(html).toContain('Secretário (a) Adjunto (a)');
    expect(html).not.toContain('PRÉVIA');
    await expect(
      banco().query('UPDATE documentos.documento SET status = $2 WHERE id = $1', [alvo.documentoId, 'conferido']),
    ).rejects.toBeDefined();

    const indisponivel = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emitida.emissaoId}/pdf`,
      sessao: sessao('analista'),
    });
    expect(indisponivel.status).toBe(409);
    await worker.ciclo();
    const situacao = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emitida.emissaoId}`,
      sessao: sessao('analista'),
    });
    expect(situacao.status, situacao.corpo).toBe(200);
    const concluida = situacaoEmissaoSchema.parse(JSON.parse(situacao.corpo));
    expect(concluida.pdf).toMatchObject({ status: 'concluido', disponivel: true, tentativas: 1, erro: null });
    expect(await readdir(path.join(raiz, 'pdf'))).not.toHaveLength(0);

    const baixado = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emitida.emissaoId}/pdf`,
      sessao: sessao('analista'),
    });
    expect(baixado.status, baixado.corpo).toBe(200);
    expect(baixado.headers['content-type']).toBe('application/pdf');
    expect(baixado.headers['content-disposition']).toBe(
      `attachment; filename="PESSOA_EMISSAO_FICTICIA_DOF_${snapshot.dataEmissao}.pdf"`,
    );
    expect(baixado.bruto.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(await auditorias('pdf_baixado', emitida.emissaoId)).toBe(1);
    expect(
      (await requisitar({ metodo: 'GET', rota: `emissoes/${emitida.emissaoId}/pdf`, sessao: sessao('coordenador2') }))
        .status,
    ).toBe(200);
    for (const quem of ['analista2']) {
      expect(
        (await requisitar({ metodo: 'GET', rota: `emissoes/${emitida.emissaoId}/pdf`, sessao: sessao(quem) })).status,
      ).toBe(404);
    }
    expect((await requisitar({ metodo: 'GET', rota: `emissoes/${emitida.emissaoId}/pdf` })).status).toBe(401);
    expect(
      (await requisitar({ metodo: 'GET', rota: `emissoes/${emitida.emissaoId}/pdf`, sessao: sessao('admin') })).status,
    ).toBe(200);
    expect(await auditorias('pdf_baixado', emitida.emissaoId)).toBe(3);
    expect(await auditorias('pdf_nao_encontrado', emitida.emissaoId)).toBe(1);
    emissoes.push(concluida);
  });

  it('numera emissões concorrentes em sequência, sem lacunas nem repetição', async () => {
    const alvos = [
      ...emissoesPendentes.splice(0),
      await prepararConferida(),
      await prepararConferida(),
      await prepararConferida('Outra Pessoa Fictícia'),
      await prepararConferida(),
    ];
    const respostas = await Promise.all(alvos.map((alvo) => emitir(alvo, randomUUID())));
    for (const resposta of respostas) expect(resposta.status, resposta.corpo).toBe(200);
    const situacoes = respostas.map((resposta) => situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo)));
    const numeros = situacoes.map((item) => Number(/^N° (\d+)P\/\d{4}$/.exec(item.numero)?.[1])).sort((a, b) => a - b);
    expect(numeros).toEqual([2, 3, 4, 5, 6]);
    const numeracao = await banco().query<{ ultimo_numero: string }>(
      "SELECT ultimo_numero::text FROM documentos.numeracao WHERE tipo = 'DOF'",
    );
    expect(numeracao.rows).toEqual([{ ultimo_numero: '6' }]);
    emissoes.push(...situacoes);
  });

  it('reprocessa o PDF que falhou com o mesmo número e nomeia colisões do mesmo dia', async () => {
    const alvo = emissoes[1];
    const falho = new ProcessadorPdfEmissao(
      poolAplicativo as Pool,
      protetor,
      new ArmazenamentoPdf(config.pdf?.diretorio ?? ''),
      {
        DOF: async () => {
          throw new Error('Falha sintética de renderização.');
        },
      },
      30000,
    );
    const pendentes = await banco().query<{ emissao_id: string }>(`
      SELECT j.emissao_id FROM documentos.job_pdf j JOIN documentos.emissao_aprovacao a ON a.emissao_id = j.emissao_id
      WHERE j.status = 'pendente' ORDER BY j.criado_em, j.id
    `);
    expect(pendentes.rows).toHaveLength(5);
    const resultado = await falho.processarUm();
    expect(resultado.estado).toBe('falhou');
    const emissaoFalha = resultado.estado === 'falhou' ? resultado.emissaoId : '';
    const consultaFalha = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emissaoFalha}`,
      sessao: sessao('coordenador'),
    });
    const falha = situacaoEmissaoSchema.parse(JSON.parse(consultaFalha.corpo));
    expect(falha.pdf).toMatchObject({ status: 'falhou', tentativas: 1, disponivel: false });
    expect(falha.pdf.erro).toContain('mesmo número');
    await delay(2200);
    await worker.ciclo();
    const refeita = situacaoEmissaoSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'GET',
            rota: `emissoes/${emissaoFalha}`,
            sessao: sessao('coordenador'),
          })
        ).corpo,
      ),
    );
    expect(refeita.numero).toBe(falha.numero);
    expect(refeita.pdf).toMatchObject({ status: 'concluido', tentativas: 2, disponivel: true });
    const restantes = await banco().query(
      "SELECT count(*)::int AS total FROM documentos.job_pdf WHERE status <> 'concluido'",
    );
    expect(restantes.rows[0].total).toBe(0);
    expect(alvo).toBeDefined();

    const nomes = new Set<string>();
    for (const item of emissoes) {
      const baixado = await requisitar({
        metodo: 'GET',
        rota: `emissoes/${item.emissaoId}/pdf`,
        sessao: sessao('coordenador'),
      });
      expect(baixado.status, baixado.corpo).toBe(200);
      const nome = /filename="([^"]+)"/.exec(String(baixado.headers['content-disposition']))?.[1];
      if (!nome) throw new Error('Nome de PDF ausente.');
      nomes.add(nome);
    }
    expect(nomes.size, [...nomes].join(', ')).toBe(6);
    const data = [...nomes][0].slice(-14, -4);
    expect([...nomes].sort()).toEqual(
      [
        `OUTRA_PESSOA_FICTICIA_DOF_${data}.pdf`,
        `PESSOA_EMISSAO_FICTICIA_DOF_${data}.pdf`,
        `PESSOA_EMISSAO_FICTICIA_DOF_${data}_2.pdf`,
        `PESSOA_EMISSAO_FICTICIA_DOF_${data}_3.pdf`,
        `PESSOA_EMISSAO_FICTICIA_DOF_${data}_4.pdf`,
        `PESSOA_EMISSAO_FICTICIA_DOF_${data}_5.pdf`,
      ].sort(),
    );
  });

  it('encerra como falha o job com posse expirada e tentativas esgotadas, sem reivindicá-lo de novo', async () => {
    const alvo = emissoes[0].emissaoId;
    const original = (
      await banco().query<{ status: string; tentativas: number }>(
        'SELECT status, tentativas FROM documentos.job_pdf WHERE emissao_id = $1',
        [alvo],
      )
    ).rows[0];
    await banco().query(
      `
      UPDATE documentos.job_pdf SET status = 'processando', tentativas = 5, posse = $2,
        posse_expira_em = clock_timestamp() - interval '1 second'
      WHERE emissao_id = $1
    `,
      [alvo, randomUUID()],
    );
    try {
      const processador = new ProcessadorPdfEmissao(
        poolAplicativo as Pool,
        protetor,
        new ArmazenamentoPdf(config.pdf?.diretorio ?? ''),
        {
          DOF: async () => {
            throw new Error('Não deveria renderizar um job com tentativas esgotadas.');
          },
        },
        30000,
      );
      expect((await processador.processarUm()).estado).toBe('sem_trabalho');
      const job = (
        await banco().query<{ status: string; tentativas: number; posse: string | null; erro_sanitizado: string }>(
          'SELECT status, tentativas, posse, erro_sanitizado FROM documentos.job_pdf WHERE emissao_id = $1',
          [alvo],
        )
      ).rows[0];
      expect(job).toMatchObject({ status: 'falhou', tentativas: 5, posse: null });
      expect(job.erro_sanitizado).toContain('tentativas automáticas encerradas');
      expect(await processador.reagendarFalhos()).toBe(0);
    } finally {
      await banco().query(
        `
        UPDATE documentos.job_pdf SET status = $2, tentativas = $3, posse = NULL, posse_expira_em = NULL, erro_sanitizado = NULL
        WHERE emissao_id = $1
      `,
        [alvo, original.status, original.tentativas],
      );
    }
  });

  it('inicia o worker com a aplicação e gera o PDF sem intervenção', async () => {
    delete process.env.SISDOC_WORKER_PDF;
    const automatico = new WorkerPdfEmissao(poolAplicativo as Pool, config);
    try {
      automatico.onApplicationBootstrap();
      const alvo = await prepararConferida('Pessoa Automática Fictícia');
      const resposta = await emitir(alvo, randomUUID());
      expect(resposta.status, resposta.corpo).toBe(200);
      const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
      const limite = Date.now() + 60000;
      let atual = emitida;
      while (!atual.pdf.disponivel && Date.now() < limite) {
        await delay(500);
        atual = situacaoEmissaoSchema.parse(
          JSON.parse(
            (
              await requisitar({
                metodo: 'GET',
                rota: `emissoes/${emitida.emissaoId}`,
                sessao: sessao('coordenador'),
              })
            ).corpo,
          ),
        );
      }
      expect(atual.pdf.status).toBe('concluido');
      expect(atual.numero).toMatch(/^N° 7P\/\d{4}$/);
      emissoes.push(atual);
    } finally {
      await automatico.onModuleDestroy();
      process.env.SISDOC_WORKER_PDF = 'desligado';
    }
  });

  it('lista o histórico por perfil, completo para o administrador', async () => {
    const historico = async (quem: string, escopo: string, tipo = 'DOF') =>
      requisitar({
        metodo: 'GET',
        rota: `historico?tipo=${tipo}&escopo=${escopo}`,
        sessao: sessao(quem),
      });
    const proprio = historicoEmissoesSchema.parse(JSON.parse((await historico('analista', 'proprio')).corpo));
    expect(proprio.itens).toHaveLength(5);
    const ordenados = [...proprio.itens].sort((a, b) => b.emitidoEm.localeCompare(a.emitidoEm));
    expect(proprio.itens.map((item) => item.emissaoId)).toEqual(ordenados.map((item) => item.emissaoId));
    expect(
      proprio.itens.every((item) => item.nome !== null && item.podeCopiar && !item.podeCancelar && item.podeBaixar),
    ).toBe(true);
    expect(
      historicoEmissoesSchema.parse(JSON.parse((await historico('analista2', 'proprio')).corpo)).itens,
    ).toHaveLength(0);
    expect((await historico('analista', 'todos')).status).toBe(400);
    expect(
      historicoEmissoesSchema.parse(JSON.parse((await historico('coordenador', 'proprio')).corpo)).itens,
    ).toHaveLength(5);
    const geral = historicoEmissoesSchema.parse(JSON.parse((await historico('coordenador2', 'todos')).corpo));
    expect(geral.itens).toHaveLength(7);
    expect(geral.itens.every((item) => item.nome !== null && item.podeCopiar && !item.podeCancelar)).toBe(true);
    const admin = historicoEmissoesSchema.parse(JSON.parse((await historico('admin', 'todos')).corpo));
    expect(admin.itens).toHaveLength(7);
    expect(
      admin.itens.every(
        (item) =>
          item.nome !== null &&
          item.matricula !== null &&
          item.podeBaixar &&
          !item.podeCopiar &&
          item.podeCancelar &&
          item.podeExcluir,
      ),
    ).toBe(true);
    expect((await historico('admin', 'proprio')).status).toBe(200);
    expect(
      historicoEmissoesSchema.parse(JSON.parse((await historico('analista', 'proprio', 'DTC')).corpo)).itens,
    ).toHaveLength(0);
    expect((await historico('analista', 'proprio', 'XYZ')).status).toBe(400);
    const registros = await banco().query<{ total: string }>(
      "SELECT count(*)::text AS total FROM seguranca.auditoria WHERE acao IN ('historico_consultado', 'historico_geral_consultado')",
    );
    expect(Number(registros.rows[0].total)).toBeGreaterThanOrEqual(7);
  });

  it('copia a emissão como novo rascunho sem alterar o documento emitido', async () => {
    const origem = emissoes[0];
    for (const quem of ['admin']) {
      expect(
        (
          await requisitar({
            metodo: 'POST',
            rota: `documentos/${origem.documentoId}/copia`,
            sessao: sessao(quem),
            corpo: { confirmar: true },
          })
        ).status,
      ).toBe(403);
    }
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: `documentos/${origem.documentoId}/copia`,
          sessao: sessao('analista2'),
          corpo: { confirmar: true },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: `documentos/${origem.documentoId}/copia`,
          sessao: sessao('analista'),
          corpo: {},
        })
      ).status,
    ).toBe(400);
    const copia = await requisitar({
      metodo: 'POST',
      rota: `documentos/${origem.documentoId}/copia`,
      sessao: sessao('analista'),
      corpo: { confirmar: true },
    });
    expect(copia.status, copia.corpo).toBe(201);
    const resultado = resultadoCopiaEmitidoSchema.parse(JSON.parse(copia.corpo));
    expect(resultado.origemEmissaoId).toBe(origem.emissaoId);
    expect(resultado.documentoId).not.toBe(origem.documentoId);
    const aberto = await requisitar({
      metodo: 'GET',
      rota: `documentos/${resultado.documentoId}`,
      sessao: sessao('analista'),
    });
    expect(aberto.status, aberto.corpo).toBe(200);
    const rascunho = rascunhoDofSchema.parse(JSON.parse(aberto.corpo));
    expect(rascunho).toMatchObject({ status: 'rascunho', processo: '1234/5678' });
    expect(rascunho.resultado.periodo.linhas).toHaveLength(45);
    const original = await banco().query('SELECT status FROM documentos.documento WHERE id = $1', [origem.documentoId]);
    expect(original.rows[0].status).toBe('emitido');
    expect(await auditorias('rascunho_copiado_de_emissao', resultado.documentoId)).toBe(1);
    const revisaoOrigem = (
      await banco().query<{ revisao: number }>('SELECT revisao FROM documentos.documento WHERE id = $1', [
        origem.documentoId,
      ])
    ).rows[0].revisao;
    const exclusaoComCopia = await requisitar({
      metodo: 'POST',
      rota: `admin/documentos/${origem.documentoId}/excluir`,
      sessao: sessao('admin'),
      corpo: {
        revisao: revisaoOrigem,
        motivo: 'Limpeza fictícia após conferência do arquivo',
        confirmacao: `EXCLUIR DOCUMENTO ${origem.documentoId}`,
      },
    });
    expect(exclusaoComCopia.status, exclusaoComCopia.corpo).toBe(409);
    const coordenador = await requisitar({
      metodo: 'POST',
      rota: `documentos/${origem.documentoId}/copia`,
      sessao: sessao('coordenador2'),
      corpo: { confirmar: true },
    });
    expect(coordenador.status, coordenador.corpo).toBe(201);
  });

  it('cancela emissão somente por administrador, com motivo cifrado', async () => {
    const alvo = emissoes[2];
    const rota = `documentos/${alvo.documentoId}/cancelar`;
    const motivo = 'Cancelamento sintético por erro material';
    for (const quem of ['analista', 'coordenador']) {
      expect(
        (await requisitar({ metodo: 'POST', rota, sessao: sessao(quem), corpo: { motivo, confirmar: true } })).status,
      ).toBe(403);
    }
    expect(
      (await requisitar({ metodo: 'POST', rota, sessao: sessao('admin'), corpo: { motivo: ' ', confirmar: true } }))
        .status,
    ).toBe(400);
    expect((await requisitar({ metodo: 'POST', rota, sessao: sessao('admin'), corpo: { motivo } })).status).toBe(400);
    const cancelado = await requisitar({
      metodo: 'POST',
      rota,
      sessao: sessao('admin'),
      corpo: { motivo, confirmar: true },
    });
    expect(cancelado.status, cancelado.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(cancelado.corpo))).toMatchObject({
      emissaoId: alvo.emissaoId,
      status: 'cancelado',
      numero: alvo.numero,
    });
    expect(
      (await requisitar({ metodo: 'POST', rota, sessao: sessao('admin'), corpo: { motivo, confirmar: true } })).status,
    ).toBe(409);
    const linha = await banco().query<{
      status: string;
      cancelado_por: string;
      motivo_cancelamento_cifrado: Buffer;
    }>('SELECT status, cancelado_por, motivo_cancelamento_cifrado FROM documentos.documento WHERE id = $1', [
      alvo.documentoId,
    ]);
    expect(linha.rows[0]).toMatchObject({ status: 'cancelado', cancelado_por: idUsuario('admin') });
    expect(linha.rows[0].motivo_cancelamento_cifrado.toString('latin1')).not.toContain('Cancelamento');
    expect(
      protetor
        .decifrar(linha.rows[0].motivo_cancelamento_cifrado, {
          schema: 'documentos',
          tabela: 'documento',
          registroId: alvo.documentoId,
          campo: 'motivo_cancelamento_cifrado',
        })
        .toString('utf8'),
    ).toBe(motivo);
    expect(await auditorias('documento_emitido_cancelado', alvo.documentoId)).toBe(1);
    const auditoria = await banco().query<{ detalhes: unknown }>(
      "SELECT detalhes FROM seguranca.auditoria WHERE acao = 'documento_emitido_cancelado'",
    );
    expect(JSON.stringify(auditoria.rows)).not.toContain(motivo);
    await expect(
      banco().query("UPDATE documentos.documento SET status = 'emitido' WHERE id = $1", [alvo.documentoId]),
    ).rejects.toBeDefined();
    const historico = historicoEmissoesSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'GET',
            rota: 'historico?tipo=DOF&escopo=todos',
            sessao: sessao('admin'),
          })
        ).corpo,
      ),
    );
    expect(historico.itens.find((item) => item.emissaoId === alvo.emissaoId)).toMatchObject({
      status: 'cancelado',
      podeCancelar: false,
    });
    const outro = emissoes[3];
    const porAdmin = await requisitar({
      metodo: 'POST',
      rota: `documentos/${outro.documentoId}/cancelar`,
      sessao: sessao('admin'),
      corpo: { motivo, confirmar: true },
    });
    expect(porAdmin.status, porAdmin.corpo).toBe(200);
    const numeracao = await banco().query<{ ultimo_numero: string }>(
      "SELECT ultimo_numero::text FROM documentos.numeracao WHERE tipo = 'DOF'",
    );
    expect(numeracao.rows).toEqual([{ ultimo_numero: '7' }]);
  });

  it('admin não edita, não confere nem emite DOF de outro autor (403), mas consulta e cancela', async () => {
    // Fatia 2 (D1, FR-015a): o admin só consulta documentos; toda escrita de documento recebe 403 pela matriz.
    const rascunho = await prepararRascunho('Pessoa Acesso Admin Fictícia', 'analista2');
    const rota = `documentos/${rascunho.documentoId}`;
    const recusas: Array<{ metodo: 'POST' | 'PATCH' | 'GET'; rota: string; corpo?: unknown; chave?: string }> = [
      { metodo: 'PATCH', rota, corpo: { revisao: rascunho.revisao, motivo: 'Edição administrativa fictícia' } },
      {
        metodo: 'PATCH',
        rota: `${rota}/blocos`,
        corpo: { revisao: rascunho.revisao, blocos: [], motivo: 'Blocos administrativos fictícios' },
      },
      {
        metodo: 'PATCH',
        rota: `${rota}/processo`,
        corpo: { revisao: rascunho.revisao, processo: '9999/9999', motivo: 'Processo administrativo' },
      },
      { metodo: 'POST', rota: `${rota}/confirmar-inicio`, corpo: { revisao: rascunho.revisao, confirmar: true } },
      {
        metodo: 'POST',
        rota: `${rota}/encaminhar`,
        corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador') },
      },
      {
        metodo: 'POST',
        rota: `${rota}/conferir`,
        corpo: {
          revisao: rascunho.revisao,
          provaFonte: 'a'.repeat(64),
          provaRelatorio: 'b'.repeat(64),
          confirmar: true,
        },
      },
      { metodo: 'GET', rota: `${rota}/preconferencia` },
      {
        metodo: 'POST',
        rota: `${rota}/emitir`,
        chave: randomUUID(),
        corpo: {
          revisao: rascunho.revisao,
          provaFonte: 'a'.repeat(64),
          provaRelatorio: 'b'.repeat(64),
          revisaoConfirmada: true,
        },
      },
    ];
    for (const recusa of recusas) {
      const resposta = await requisitar({ ...recusa, sessao: sessao('admin') });
      expect(resposta.status, `${recusa.metodo} ${recusa.rota}: ${resposta.corpo}`).toBe(403);
    }
    // Ao lado de cada recusa, a consulta do admin continua (plan.md "Riscos").
    const leitura = await requisitar({ metodo: 'GET', rota, sessao: sessao('admin') });
    expect(leitura.status, leitura.corpo).toBe(200);
    expect(rascunhoDofSchema.parse(JSON.parse(leitura.corpo)).revisao).toBe(rascunho.revisao);
    expect((await requisitar({ metodo: 'GET', rota: `${rota}/dados-previa`, sessao: sessao('admin') })).status).toBe(
      200,
    );
    const intacto = await banco().query<{ revisao: number; status: string; conferido_por: string | null }>(
      'SELECT revisao, status, conferido_por FROM documentos.documento WHERE id = $1',
      [rascunho.documentoId],
    );
    expect(intacto.rows[0]).toEqual({ revisao: rascunho.revisao, status: 'rascunho', conferido_por: null });

    const encaminhada = await prepararConferida('Pessoa Devolução Admin Fictícia', 'analista2');
    for (const recusa of [
      {
        rota: `documentos/${encaminhada.documentoId}/devolver-conferido`,
        corpo: { revisao: encaminhada.revisao, motivo: 'Devolução administrativa fictícia' },
      },
      {
        rota: `documentos/${encaminhada.documentoId}/emitir`,
        corpo: { revisao: encaminhada.revisao, provaFonte: encaminhada.provaFonte },
        chave: randomUUID(),
      },
    ]) {
      const resposta = await requisitar({ metodo: 'POST', ...recusa, sessao: sessao('admin') });
      expect(resposta.status, `${recusa.rota}: ${resposta.corpo}`).toBe(403);
    }
    const semCsrf = await requisitar({
      metodo: 'POST',
      rota: `documentos/${encaminhada.documentoId}/emitir`,
      cookie: sessao('admin').cookie,
      chave: randomUUID(),
      corpo: { revisao: encaminhada.revisao, provaFonte: encaminhada.provaFonte },
    });
    expect(semCsrf.status).toBe(403);
    // A DOF conferida continua legível ao admin (consulta), sem que ele possa emiti-la ou devolvê-la.
    const conferidaLida = await requisitar({
      metodo: 'GET',
      rota: `documentos/${encaminhada.documentoId}/dados-previa-conferida`,
      sessao: sessao('admin'),
    });
    expect(conferidaLida.status, conferidaLida.corpo).toBe(200);
    expect(previaConferidaDofSchema.parse(JSON.parse(conferidaLida.corpo)).revisao).toBe(encaminhada.revisao);
    expect(await auditorias('dof_emitida', encaminhada.documentoId)).toBe(0);

    // O coordenador destinatário emite; o admin cancela a emissão (sem mudança) e o snapshot fica preservado.
    const resposta = await emitir(encaminhada, randomUUID(), 'coordenador');
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    const snapshot = await banco().query<{ snapshot_cifrado: Buffer; emitido_por: string }>(
      'SELECT snapshot_cifrado, emitido_por FROM documentos.emissao WHERE id = $1',
      [emitida.emissaoId],
    );
    expect(snapshot.rows[0].emitido_por).toBe(idUsuario('coordenador'));
    const situacaoAdmin = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emitida.emissaoId}`,
      sessao: sessao('admin'),
    });
    expect(situacaoAdmin.status, situacaoAdmin.corpo).toBe(200);
    const copiarComoAdmin = await requisitar({
      metodo: 'POST',
      rota: `documentos/${encaminhada.documentoId}/copia`,
      sessao: sessao('admin'),
      corpo: { confirmar: true },
    });
    expect(copiarComoAdmin.status, copiarComoAdmin.corpo).toBe(403);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: 'documentos',
          sessao: sessao('admin'),
          corpo: {},
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: 'dtc',
          sessao: sessao('admin'),
          corpo: {},
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: `dtc/${encaminhada.documentoId}/copia`,
          sessao: sessao('admin'),
          corpo: { confirmar: true },
        })
      ).status,
    ).toBe(403);
    const cancelada = await requisitar({
      metodo: 'POST',
      rota: `documentos/${encaminhada.documentoId}/cancelar`,
      sessao: sessao('admin'),
      corpo: { motivo: 'Cancelamento administrativo fictício', confirmar: true },
    });
    expect(cancelada.status, cancelada.corpo).toBe(200);
    const preservado = await banco().query<{ snapshot_cifrado: Buffer }>(
      'SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1',
      [emitida.emissaoId],
    );
    expect(preservado.rows[0].snapshot_cifrado).toEqual(snapshot.rows[0].snapshot_cifrado);
    expect(await auditorias('dof_emitida', encaminhada.documentoId)).toBe(1);

    // Encaminhada aberta: o admin não devolve nem recolhe, e não lista a fila de encaminhados (403).
    const aberta = await prepararRascunho('Pessoa Encaminhada Admin Fictícia', 'analista2');
    const revisaoAberta = await encaminhar(aberta.documentoId, aberta.revisao, 'analista2', 'coordenador2');
    for (const destino of ['devolver', 'recolher']) {
      const recusa = await requisitar({
        metodo: 'POST',
        rota: `documentos/${aberta.documentoId}/${destino}`,
        sessao: sessao('admin'),
        corpo: { revisao: revisaoAberta, motivo: 'Tentativa administrativa fictícia' },
      });
      expect(recusa.status, `${destino}: ${recusa.corpo}`).toBe(403);
    }
    const lidaAberta = await requisitar({
      metodo: 'GET',
      rota: `documentos/${aberta.documentoId}`,
      sessao: sessao('admin'),
    });
    expect(lidaAberta.status, lidaAberta.corpo).toBe(200);
    expect(rascunhoDofSchema.parse(JSON.parse(lidaAberta.corpo)).encaminhamento?.destinatarioId).toBe(
      idUsuario('coordenador2'),
    );
  });

  it('não oferece admin como destinatário nem aceita envio direto, mas mantém sua consulta global', async () => {
    const alvo = await prepararConferida('Pessoa Encaminhamento Coordenador Fictícia', 'analista2');
    // Fatia 2: quem devolve a DOF conferida é o coordenador destinatário, não o admin.
    const devolvida = await requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/devolver-conferido`,
      sessao: sessao('coordenador'),
      corpo: { revisao: alvo.revisao, motivo: 'Reabrir para teste de destinatário fictício' },
    });
    expect(devolvida.status, devolvida.corpo).toBe(201);
    const aberta = await requisitar({ metodo: 'GET', rota: `documentos/${alvo.documentoId}`, sessao: sessao('admin') });
    expect(aberta.status, aberta.corpo).toBe(200);
    const rascunho = rascunhoDofSchema.parse(JSON.parse(aberta.corpo));
    const proprioCoordenador = await prepararConferida(
      'Pessoa Autor Coordenador Fictícia',
      'coordenador2',
      'coordenador2',
    );
    const reaberta = await requisitar({
      metodo: 'POST',
      rota: `documentos/${proprioCoordenador.documentoId}/devolver-conferido`,
      sessao: sessao('coordenador2'),
      corpo: { revisao: proprioCoordenador.revisao, motivo: 'Reabrir autoria coordenador para teste' },
    });
    expect(reaberta.status).toBe(201);
    const detalheCoordenador = await requisitar({
      metodo: 'GET',
      rota: `documentos/${proprioCoordenador.documentoId}`,
      sessao: sessao('coordenador2'),
    });
    const rascunhoCoordenador = rascunhoDofSchema.parse(JSON.parse(detalheCoordenador.corpo));
    for (const remetente of ['analista2', 'coordenador2']) {
      const lista = await requisitar({
        metodo: 'GET',
        rota: 'documentos/coordenadores?limite=50',
        sessao: sessao(remetente),
      });
      expect(lista.status).toBe(200);
      const itens = JSON.parse(lista.corpo).itens as Array<{ id: string }>;
      expect(itens.some((item) => item.id === idUsuario('admin'))).toBe(false);
      expect(itens.some((item) => item.id === idUsuario('coordenador'))).toBe(true);
      const envio = await requisitar({
        metodo: 'POST',
        rota: `documentos/${remetente === 'analista2' ? rascunho.id : rascunhoCoordenador.id}/encaminhar`,
        sessao: sessao(remetente),
        corpo: {
          revisao: remetente === 'analista2' ? rascunho.revisao : rascunhoCoordenador.revisao,
          destinatarioId: idUsuario('admin'),
        },
      });
      expect(envio.status, envio.corpo).toBe(400);
    }
    expect(
      (await requisitar({ metodo: 'GET', rota: 'documentos/coordenadores?limite=50', sessao: sessao('admin') })).status,
    ).toBe(403);
    await expect(
      banco().query(
        `INSERT INTO documentos.encaminhamento_dof
      (id, documento_id, encaminhado_por, destinatario_id) VALUES ($1, $2, $3, $4)`,
        [randomUUID(), rascunho.id, idUsuario('analista2'), idUsuario('admin')],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    const enviada = await requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/encaminhar`,
      sessao: sessao('analista2'),
      corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador2') },
    });
    expect(enviada.status, enviada.corpo).toBe(201);
    // A fila de encaminhados é de quem recebe (receber_encaminhamento); o admin consulta pela lista, só leitura.
    expect(
      (await requisitar({ metodo: 'GET', rota: 'documentos/encaminhados?limite=50', sessao: sessao('admin') })).status,
    ).toBe(403);
    const consulta = await requisitar({
      metodo: 'GET',
      rota: 'documentos/lista?grupo=DOF&aba=encaminhadas',
      sessao: sessao('admin'),
    });
    expect(consulta.status, consulta.corpo).toBe(200);
    const item = listaDocumentosSchema
      .parse(JSON.parse(consulta.corpo))
      .itens.find((linha) => linha.id === rascunho.id);
    expect(item).toMatchObject({
      somenteLeitura: true,
      acoes: { editar: false, conferir: false, devolver: false, emitir: false, retirarEncaminhamento: false },
    });
  });

  it('apaga documento e PDF após confirmação ativa, mantém auditoria e nunca reutiliza o número', async () => {
    const alvo = await prepararConferida('Pessoa Exclusão Física Fictícia', 'coordenador2', 'coordenador2');
    const emitidaResposta = await emitir(alvo, randomUUID(), 'coordenador2');
    expect(emitidaResposta.status, emitidaResposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(emitidaResposta.corpo));
    await worker.ciclo();
    const artefato = await banco().query<{ id: string; caminho_relativo: string; numero: string }>(
      `
      SELECT a.id, a.caminho_relativo, e.numero::text AS numero FROM documentos.artefato_pdf a
      JOIN documentos.emissao e ON e.id = a.emissao_id WHERE e.documento_id = $1
    `,
      [alvo.documentoId],
    );
    expect(artefato.rows).toHaveLength(1);
    const arquivosAntes = await readdir(path.join(raiz, 'pdf'));
    expect(arquivosAntes).toContain(artefato.rows[0].caminho_relativo);
    const motivo = 'Exclusão administrativa sintética solicitada para teste';
    const rota = `admin/documentos/${alvo.documentoId}/excluir`;
    const corpo = { revisao: alvo.revisao, motivo, confirmacao: `EXCLUIR DOCUMENTO ${alvo.documentoId}` };
    expect((await requisitar({ metodo: 'POST', rota, sessao: sessao('analista'), corpo })).status).toBe(403);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota,
          sessao: sessao('admin'),
          corpo: { ...corpo, revisao: alvo.revisao - 1 },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota,
          sessao: sessao('admin'),
          corpo: { ...corpo, confirmacao: 'EXCLUIR' },
        })
      ).status,
    ).toBe(400);
    const excluida = await requisitar({ metodo: 'POST', rota, sessao: sessao('admin'), corpo });
    expect(excluida.status, excluida.corpo).toBe(200);
    expect(resultadoExclusaoDocumentoSchema.parse(JSON.parse(excluida.corpo))).toMatchObject({
      estado: 'concluido',
      numero: emitida.numero,
    });
    expect(
      (await banco().query('SELECT 1 FROM documentos.documento WHERE id = $1', [alvo.documentoId])).rows,
    ).toHaveLength(0);
    expect(
      (await banco().query('SELECT 1 FROM documentos.emissao WHERE documento_id = $1', [alvo.documentoId])).rows,
    ).toHaveLength(0);
    expect(await readdir(path.join(raiz, 'pdf'))).not.toContain(artefato.rows[0].caminho_relativo);
    const auditoria = await banco().query<{ detalhes: { motivo: string; numero: string; revisao: number } }>(
      `
      SELECT detalhes FROM seguranca.auditoria
      WHERE acao = 'documento_excluido_fisicamente' AND entidade_id = $1
    `,
      [alvo.documentoId],
    );
    expect(auditoria.rows).toHaveLength(1);
    expect(auditoria.rows[0].detalhes).toMatchObject({ motivo, numero: emitida.numero, revisao: alvo.revisao });
    const emissaoSeguinte = await prepararConferida('Pessoa Número Seguinte Fictícia', 'analista', 'coordenador');
    const seguinte = await emitir(emissaoSeguinte, randomUUID());
    expect(seguinte.status, seguinte.corpo).toBe(200);
    const numero = (
      await banco().query<{ numero: string }>('SELECT numero::text FROM documentos.emissao WHERE documento_id = $1', [
        emissaoSeguinte.documentoId,
      ])
    ).rows[0].numero;
    const anterior = (
      await banco().query<{ numero_formatado: string }>(
        'SELECT numero_formatado FROM documentos.exclusao_documento WHERE documento_id = $1',
        [alvo.documentoId],
      )
    ).rows[0]?.numero_formatado;
    expect(anterior).toBe(emitida.numero);
    expect(Number(numero)).toBeGreaterThan(Number(artefato.rows[0].numero));
  });

  it('conserva ajustes de identidade e admissão no snapshot e na cópia sem alterar o cadastro', async () => {
    const ajustesCadastro = {
      nome: 'Nome ajustado para DOF fictícia',
      cpf: cpfSintetico(920000099),
      admissao: '1980-02-01',
    };
    const alvo = await prepararConferida('Nome canônico DOF fictício', 'analista', 'coordenador', ajustesCadastro);
    const resposta = await emitir(alvo, randomUUID(), 'coordenador');
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    const linha = await banco().query<{ snapshot_cifrado: Buffer }>(
      'SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1',
      [emitida.emissaoId],
    );
    const snapshot = snapshotEmissaoDofSchema.parse(
      JSON.parse(
        protetor
          .decifrar(linha.rows[0].snapshot_cifrado, {
            schema: 'documentos',
            tabela: 'emissao',
            registroId: emitida.emissaoId,
            campo: 'snapshot_cifrado',
          })
          .toString('utf8'),
      ),
    );
    expect(snapshot.nome).toBe(ajustesCadastro.nome);
    expect(snapshot.fonte).toMatchObject(ajustesCadastro);
    expect(snapshot.resultado.admissaoConsiderada).toBe(ajustesCadastro.admissao);
    const cadastro = await requisitar({
      metodo: 'GET',
      rota: `servidores/${snapshot.entrada.pessoaId}/referencias?vinculoId=${snapshot.entrada.vinculoId}`,
      sessao: sessao('analista'),
    });
    expect(cadastro.status, cadastro.corpo).toBe(200);
    expect(JSON.parse(cadastro.corpo).cadastro).toMatchObject({
      nome: 'Nome canônico DOF fictício',
      admissao: '1980-01-01',
    });
    const copia = await requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/copia`,
      sessao: sessao('analista'),
      corpo: { confirmar: true },
    });
    expect(copia.status, copia.corpo).toBe(201);
    const id = resultadoCopiaEmitidoSchema.parse(JSON.parse(copia.corpo)).documentoId;
    const reaberto = await requisitar({ metodo: 'GET', rota: `documentos/${id}`, sessao: sessao('analista') });
    const rascunho = rascunhoDofSchema.parse(JSON.parse(reaberto.corpo));
    expect(rascunho.entrada.ajustesCadastro).toEqual(ajustesCadastro);
    expect(rascunho.resultado.admissaoConsiderada).toBe(ajustesCadastro.admissao);
  });
  // Fatia 2 (FR-015b): a conferência é mostrada literalmente e derivada na leitura (contracts/permissoes-e-emissao.md §6).
  async function snapshotDe(emissaoId: string) {
    const linha = await banco().query<{ snapshot_cifrado: Buffer }>(
      'SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1',
      [emissaoId],
    );
    return snapshotEmissaoDofSchema.parse(
      JSON.parse(
        protetor
          .decifrar(linha.rows[0].snapshot_cifrado, {
            schema: 'documentos',
            tabela: 'emissao',
            registroId: emissaoId,
            campo: 'snapshot_cifrado',
          })
          .toString('utf8'),
      ),
    );
  }

  async function tempos(documentoId: string) {
    const linha = await banco().query<{ conferido_em: Date; emitido_em: Date; mesmo_ato: boolean; revisao: number }>(
      `
      SELECT d.conferido_em, e.emitido_em, d.conferido_em >= e.emitido_em AS mesmo_ato, d.revisao
      FROM documentos.documento d JOIN documentos.emissao e ON e.documento_id = d.id WHERE d.id = $1
    `,
      [documentoId],
    );
    return linha.rows[0];
  }

  function emitirDireto(
    documentoId: string,
    provas: { revisao: number; provaFonte: string; provaRelatorio: string },
    chave: string,
    quem: string,
    extras: Record<string, unknown> = { revisaoConfirmada: true },
  ) {
    return requisitar({
      metodo: 'POST',
      rota: `documentos/${documentoId}/emitir`,
      sessao: sessao(quem),
      chave,
      corpo: {
        revisao: provas.revisao,
        provaFonte: provas.provaFonte,
        provaRelatorio: provas.provaRelatorio,
        ...extras,
      },
    });
  }

  it('conferência: coordenador emite o próprio rascunho direto e a emissão mostra "Emitida sem conferência"', async () => {
    const alvo = await prepararRascunho('Pessoa Emissão Direta Fictícia', 'coordenador2');
    const provas = await provasPreconferencia(alvo.documentoId, 'coordenador2');
    expect(provas.revisao).toBe(alvo.revisao);
    const chave = randomUUID();
    const [primeira, concorrente] = await Promise.all([
      emitirDireto(alvo.documentoId, provas, chave, 'coordenador2'),
      emitirDireto(alvo.documentoId, provas, chave, 'coordenador2'),
    ]);
    expect(primeira.status, primeira.corpo).toBe(200);
    expect(concorrente.status, concorrente.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(primeira.corpo));
    expect(situacaoEmissaoSchema.parse(JSON.parse(concorrente.corpo)).emissaoId).toBe(emitida.emissaoId);
    expect(emitida).toMatchObject({
      documentoId: alvo.documentoId,
      status: 'emitido',
      autorNome: 'Operador sintético coordenador2',
      emitidoPorNome: 'Operador sintético coordenador2',
      conferencia: 'sem_conferencia',
      conferidoPorNome: null,
      conferidoEm: null,
    });
    // Idempotência: a mesma chave devolve a mesma emissão, e a revisão sobe uma vez (revisao + 1) nos dois retornos.
    const repetida = await emitirDireto(alvo.documentoId, provas, chave, 'coordenador2');
    expect(repetida.status, repetida.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(repetida.corpo))).toEqual(emitida);
    expect(
      (
        await banco().query('SELECT count(*)::int AS total FROM documentos.emissao WHERE documento_id = $1', [
          alvo.documentoId,
        ])
      ).rows[0].total,
    ).toBe(1);
    const snapshot = await snapshotDe(emitida.emissaoId);
    expect(snapshot.revisao).toBe(alvo.revisao + 1);
    expect(snapshot.assinaturas.autor.id).toBe(idUsuario('coordenador2'));
    expect(snapshot.assinaturas.conferente.id).toBe(idUsuario('coordenador2'));
    expect(snapshot.assinaturas.emitente.id).toBe(idUsuario('coordenador2'));
    const registro = await tempos(alvo.documentoId);
    expect(registro.revisao).toBe(alvo.revisao + 1);
    // Regra do "mesmo ato" (data-model.md §2.4): na emissão direta, conferido_em >= emitido_em.
    expect(registro.mesmo_ato).toBe(true);
    const conferencias = await banco().query<{ conferido_por: string; revisao_documento: number }>(
      'SELECT conferido_por, revisao_documento FROM documentos.conferencia_dof WHERE documento_id = $1',
      [alvo.documentoId],
    );
    expect(conferencias.rows).toEqual([
      { conferido_por: idUsuario('coordenador2'), revisao_documento: alvo.revisao + 1 },
    ]);
    const auditoria = await banco().query<{ detalhes: { direta?: boolean } }>(
      "SELECT detalhes FROM seguranca.auditoria WHERE acao = 'dof_emitida' AND entidade_id = $1",
      [alvo.documentoId],
    );
    expect(auditoria.rows).toHaveLength(1);
    expect(auditoria.rows[0].detalhes).toMatchObject({ direta: true });
    const consultada = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emitida.emissaoId}`,
      sessao: sessao('admin'),
    });
    expect(consultada.status, consultada.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(consultada.corpo))).toMatchObject({
      conferencia: 'sem_conferencia',
      conferidoPorNome: null,
      conferidoEm: null,
      autorNome: 'Operador sintético coordenador2',
    });
  });

  it('conferência: analista encaminha, coordenador confere e emite, e a emissão mostra "Conferida por"', async () => {
    const alvo = await prepararConferida('Pessoa Conferida Coordenador Fictícia', 'analista', 'coordenador');
    const resposta = await emitir(alvo, randomUUID(), 'coordenador');
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    const registro = await tempos(alvo.documentoId);
    expect(emitida).toMatchObject({
      autorNome: 'Operador sintético analista',
      conferencia: 'coordenador',
      conferidoPorNome: 'Operador sintético coordenador',
      conferidoEm: registro.conferido_em.toISOString(),
    });
    expect(registro.mesmo_ato).toBe(false);
    const auditoria = await banco().query<{ detalhes: { direta?: boolean } }>(
      "SELECT detalhes FROM seguranca.auditoria WHERE acao = 'dof_emitida' AND entidade_id = $1",
      [alvo.documentoId],
    );
    expect(auditoria.rows[0].detalhes.direta).not.toBe(true);
    // P5: o coordenador destinatário que emite direto uma DOF encaminhada a ele fica como conferente.
    const encaminhado = await prepararRascunho('Pessoa Destinatário Direto Fictícia', 'analista');
    await encaminhar(encaminhado.documentoId, encaminhado.revisao, 'analista', 'coordenador');
    const provas = await provasPreconferencia(encaminhado.documentoId, 'coordenador');
    const direta = await emitirDireto(encaminhado.documentoId, provas, randomUUID(), 'coordenador');
    expect(direta.status, direta.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(direta.corpo))).toMatchObject({
      conferencia: 'coordenador',
      conferidoPorNome: 'Operador sintético coordenador',
      autorNome: 'Operador sintético analista',
    });
  });

  it('conferência: o analista autor emite a DOF encaminhada depois da conferência do destinatário (decisão de 29/11)', async () => {
    const alvo = await prepararConferida('Pessoa Autor Emite Conferida Fictícia', 'analista', 'coordenador');
    expect((await emitir(alvo, randomUUID(), 'coordenador2')).status).toBe(404);
    const resposta = await emitir(alvo, randomUUID(), 'analista');
    expect(resposta.status, resposta.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo))).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético analista',
      conferencia: 'coordenador',
      conferidoPorNome: 'Operador sintético coordenador',
    });
  });

  it('conferência: emissão direta recusa encaminhamento aberto, prévia não confirmada e o analista que não é o autor', async () => {
    const alvo = await prepararRascunho('Pessoa Recusa Direta Fictícia', 'coordenador2');
    const revisao = await encaminhar(alvo.documentoId, alvo.revisao, 'coordenador2', 'coordenador');
    const provas = await provasPreconferencia(alvo.documentoId, 'coordenador2');
    expect(provas.revisao).toBe(revisao);
    const aberta = await emitirDireto(alvo.documentoId, provas, randomUUID(), 'coordenador2');
    expect(aberta.status, aberta.corpo).toBe(409);
    expect(JSON.parse(aberta.corpo).detail).toBe('Retire o encaminhamento antes de emitir.');

    const proprio = await prepararRascunho('Pessoa Sem Confirmação Fictícia', 'coordenador2');
    const provasProprio = await provasPreconferencia(proprio.documentoId, 'coordenador2');
    for (const extras of [{ revisaoConfirmada: true, provaRelatorio: undefined }, {}]) {
      const resposta = await emitirDireto(proprio.documentoId, provasProprio, randomUUID(), 'coordenador2', extras);
      expect(resposta.status, resposta.corpo).toBe(400);
      expect(JSON.parse(resposta.corpo).detail).toBe('Revise a prévia e confirme antes de emitir.');
    }
    const semRelatorio = await requisitar({
      metodo: 'POST',
      rota: `documentos/${proprio.documentoId}/emitir`,
      sessao: sessao('coordenador2'),
      chave: randomUUID(),
      corpo: { revisao: provasProprio.revisao, provaFonte: provasProprio.provaFonte, revisaoConfirmada: true },
    });
    expect(semRelatorio.status, semRelatorio.corpo).toBe(400);
    expect(JSON.parse(semRelatorio.corpo).detail).toBe('Revise a prévia e confirme antes de emitir.');
    const relatorioAlterado = await emitirDireto(
      proprio.documentoId,
      { ...provasProprio, provaRelatorio: 'f'.repeat(64) },
      randomUUID(),
      'coordenador2',
    );
    expect(relatorioAlterado.status, relatorioAlterado.corpo).toBe(409);
    // A recusa fala da ação que o operador pediu (emitir), não da conferência interna.
    expect(JSON.parse(relatorioAlterado.corpo).detail).toBe(
      'As pendências ou os avisos mudaram. Verifique-os novamente antes de emitir.',
    );
    expect(
      (
        await banco().query(
          "SELECT count(*)::int AS total FROM seguranca.auditoria WHERE acao = 'emissao_dof_direta_relatorio_alterado' AND entidade_id = $1",
          [proprio.documentoId],
        )
      ).rows[0].total,
    ).toBe(1);
    expect(
      (
        await emitirDireto(
          proprio.documentoId,
          { ...provasProprio, revisao: provasProprio.revisao - 1 },
          randomUUID(),
          'coordenador2',
        )
      ).status,
    ).toBe(409);

    // Fatia 3 (US3 cena 6): o analista emite só o próprio documento; o de outro autor responde 404.
    const doAnalista = await prepararRascunho('Pessoa Analista Emite Fictícia', 'analista');
    const provasAnalista = await provasPreconferencia(doAnalista.documentoId, 'analista');
    const analista = await emitirDireto(doAnalista.documentoId, provasAnalista, randomUUID(), 'analista2');
    expect(analista.status, analista.corpo).toBe(404);
    expect(JSON.parse(analista.corpo).detail).toBe('Documento não encontrado.');
    for (const id of [alvo.documentoId, proprio.documentoId, doAnalista.documentoId]) {
      const linha = await banco().query<{ status: string }>('SELECT status FROM documentos.documento WHERE id = $1', [
        id,
      ]);
      expect(linha.rows[0].status).toBe('rascunho');
      expect(
        (
          await banco().query('SELECT count(*)::int AS total FROM documentos.conferencia_dof WHERE documento_id = $1', [
            id,
          ])
        ).rows[0].total,
      ).toBe(0);
    }
  });

  it('conferência: analista confere a própria DOF e, emitida por um coordenador, aparece como "Conferida pelo autor"', async () => {
    const alvo = await prepararRascunho('Pessoa Conferida Autor Fictícia', 'analista');
    const provas = await provasPreconferencia(alvo.documentoId, 'analista');
    const conferido = await requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/conferir`,
      sessao: sessao('analista'),
      corpo: {
        revisao: provas.revisao,
        provaFonte: provas.provaFonte,
        provaRelatorio: provas.provaRelatorio,
        confirmar: true,
      },
    });
    expect(conferido.status, conferido.corpo).toBe(201);
    const resultado = resultadoConferenciaDofSchema.parse(JSON.parse(conferido.corpo));
    // R14: a DOF conferida pelo autor sem encaminhamento aparece em Conferidas para os coordenadores, que podem emiti-la.
    const lista = await requisitar({
      metodo: 'GET',
      rota: 'documentos/conferidos?limite=50',
      sessao: sessao('coordenador2'),
    });
    expect(lista.status, lista.corpo).toBe(200);
    expect(JSON.parse(lista.corpo).itens.some((item: { id: string }) => item.id === alvo.documentoId)).toBe(true);
    const previa = await requisitar({
      metodo: 'GET',
      rota: `documentos/${alvo.documentoId}/dados-previa-conferida`,
      sessao: sessao('coordenador2'),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const dados = previaConferidaDofSchema.parse(JSON.parse(previa.corpo));
    expect(dados.revisao).toBe(resultado.revisao);
    const resposta = await emitir(
      { documentoId: alvo.documentoId, revisao: dados.revisao, provaFonte: dados.fonte.provaFonte },
      randomUUID(),
      'coordenador2',
    );
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    expect(emitida).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético coordenador2',
      conferencia: 'autor',
      conferidoPorNome: 'Operador sintético analista',
      conferidoEm: resultado.conferidoEm,
    });
    const registro = await tempos(alvo.documentoId);
    // Conferência em ato anterior: conferido_em < emitido_em.
    expect(registro.mesmo_ato).toBe(false);
    expect(registro.conferido_em.getTime()).toBeLessThan(registro.emitido_em.getTime());
    const snapshot = await snapshotDe(emitida.emissaoId);
    expect(snapshot.assinaturas.conferente.id).toBe(idUsuario('analista'));
    expect(snapshot.assinaturas.emitente.id).toBe(idUsuario('coordenador2'));
    const historico = historicoEmissoesSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'GET',
            rota: 'historico?tipo=DOF&escopo=todos',
            sessao: sessao('coordenador'),
          })
        ).corpo,
      ),
    );
    expect(historico.itens.find((item) => item.emissaoId === emitida.emissaoId)).toMatchObject({
      conferencia: 'autor',
    });
  });

  it('conferência: analista autor emite o próprio rascunho direto ("Emitida sem conferência") ou depois de conferi-lo ("Conferida pelo autor")', async () => {
    // Emissão direta pelo analista autor (US3 cena 6; contracts/permissoes-e-emissao.md §2, §8).
    const direto = await prepararRascunho('Pessoa Analista Direta Fictícia', 'analista');
    const provas = await provasPreconferencia(direto.documentoId, 'analista');
    const resposta = await emitirDireto(direto.documentoId, provas, randomUUID(), 'analista');
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    expect(emitida).toMatchObject({
      documentoId: direto.documentoId,
      status: 'emitido',
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético analista',
      conferencia: 'sem_conferencia',
      conferidoPorNome: null,
      conferidoEm: null,
    });
    const snapshot = await snapshotDe(emitida.emissaoId);
    expect(snapshot.assinaturas.autor.id).toBe(idUsuario('analista'));
    expect(snapshot.assinaturas.emitente.id).toBe(idUsuario('analista'));
    expect((await tempos(direto.documentoId)).mesmo_ato).toBe(true);
    const emitente = await banco().query<{ emitido_por: string }>(
      'SELECT emitido_por FROM documentos.emissao WHERE documento_id = $1',
      [direto.documentoId],
    );
    expect(emitente.rows).toEqual([{ emitido_por: idUsuario('analista') }]);

    // Conferência em ato próprio e emissão depois, ambas pelo analista autor.
    const conferido = await prepararRascunho('Pessoa Analista Confere Emite Fictícia', 'analista');
    const provasConferencia = await provasPreconferencia(conferido.documentoId, 'analista');
    const conferencia = await requisitar({
      metodo: 'POST',
      rota: `documentos/${conferido.documentoId}/conferir`,
      sessao: sessao('analista'),
      corpo: {
        revisao: provasConferencia.revisao,
        provaFonte: provasConferencia.provaFonte,
        provaRelatorio: provasConferencia.provaRelatorio,
        confirmar: true,
      },
    });
    expect(conferencia.status, conferencia.corpo).toBe(201);
    const resultado = resultadoConferenciaDofSchema.parse(JSON.parse(conferencia.corpo));
    const previa = await requisitar({
      metodo: 'GET',
      rota: `documentos/${conferido.documentoId}/dados-previa-conferida`,
      sessao: sessao('analista'),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const dados = previaConferidaDofSchema.parse(JSON.parse(previa.corpo));
    const alvo = { documentoId: conferido.documentoId, revisao: dados.revisao, provaFonte: dados.fonte.provaFonte };
    // Outro analista não emite a DOF conferida de outro autor.
    const alheia = await emitir(alvo, randomUUID(), 'analista2');
    expect(alheia.status, alheia.corpo).toBe(404);
    expect(JSON.parse(alheia.corpo).detail).toBe('Documento não encontrado.');
    const depois = await emitir(alvo, randomUUID(), 'analista');
    expect(depois.status, depois.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(depois.corpo))).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético analista',
      conferencia: 'autor',
      conferidoPorNome: 'Operador sintético analista',
      conferidoEm: resultado.conferidoEm,
    });
    expect((await tempos(conferido.documentoId)).mesmo_ato).toBe(false);
  });

  it('conferência: os padrões de tempo das colunas sustentam a regra do "mesmo ato"', async () => {
    const padroes = await banco().query<{ table_name: string; column_name: string; column_default: string | null }>(`
      SELECT table_name, column_name, column_default FROM information_schema.columns
      WHERE table_schema = 'documentos' AND ((table_name = 'emissao' AND column_name = 'emitido_em')
        OR (table_name IN ('conferencia_dof', 'conferencia_dtc') AND column_name = 'conferido_em'))
      ORDER BY table_name
    `);
    expect(padroes.rows.map((linha) => [linha.table_name, linha.column_default])).toEqual([
      ['conferencia_dof', 'clock_timestamp()'],
      ['conferencia_dtc', 'clock_timestamp()'],
      ['emissao', 'now()'],
    ]);
  });
});
