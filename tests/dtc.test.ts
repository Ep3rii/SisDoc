import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { IncomingHttpHeaders } from 'node:http';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  dadosFontePreviaDofSchema,
  fichaServidorSchema,
  documentosServidorSchema,
  listaDocumentosSchema,
  documentoDtcSchema,
  historicoEmissoesSchema,
  OBSERVACAO_PADRAO_INSS,
  preconferenciaDofSchema,
  previaConferidaDofSchema,
  previaDtcSchema,
  rascunhoDofSchema,
  respostaSessaoSchema,
  resultadoConferenciaDofSchema,
  resultadoCopiaEmitidoSchema,
  resultadoTransicaoDtcSchema,
  situacaoEmissaoSchema,
  snapshotEmissaoDtcSchema,
  notificacoesDeclaracoesSchema,
  type Configuracao,
  type SituacaoEmissao,
  type TipoDtc,
} from '@sisdoc/contratos';
import { CNPJ_SEMAD, TEXTO_SEM_EMENDAS } from '@sisdoc/templates';
import EmbeddedPostgres from 'embedded-postgres';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarAplicacao } from '../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../apps/api/dist/configuracao.js';
import { MENSAGEM_SEM_APROVACAO } from '../apps/api/dist/documentos/emissoes.js';
import { CHAVE_BLOQUEIO_FONTE_DOF } from '../apps/api/dist/esquema/constantes.js';
import { WorkerPdfEmissao } from '../apps/api/dist/documentos/worker-pdf-emissao.js';
import { ProtetorDados } from '../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../apps/api/dist/seguranca/senhas.js';
import { consultarModeloVigente, registrarAprovacaoModelo } from '../apps/api/dist/setup/aprovacao-modelo.js';
import { instalar, type OpcoesInstalacao } from '../apps/api/dist/setup/instalador.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { inserirFonteSintetica } from './apoio/fonte-sintetica.js';
import { contaServicoTeste, iniciarPostgres, origemTeste, pastaInstalacaoTeste } from './apoio/ambiente-servico';

const senhaMigrador = 'MigracaoDtcFicticia!12345';
const senhaAplicativo = 'AplicativoDtcFicticio!12345';
const senhaAdmin = 'AdministradorDtcFicticio!12345';
const senhaUsuarios = 'UsuarioDtcFicticio!12345';

type Sessao = { cookie: string; csrf: string };
type Resposta = { status: number | undefined; corpo: string; bruto: Buffer; headers: IncomingHttpHeaders };
type ItemTexto = { texto: string; x: number; y: number; largura: number; altura: number };
type PaginaPdf = { largura: number; altura: number; itens: ItemTexto[]; texto: string };

async function portaLivre(): Promise<number> {
  const servidor = net.createServer();
  await new Promise<void>((resolve, reject) => servidor.once('error', reject).listen(0, '127.0.0.1', resolve));
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Porta temporária indisponível.');
  await new Promise<void>((resolve, reject) => servidor.close((erro) => (erro ? reject(erro) : resolve())));
  return endereco.port;
}

async function lerPaginas(pdf: Buffer): Promise<PaginaPdf[]> {
  const tarefa = getDocument({ data: new Uint8Array(pdf), useSystemFonts: true, verbosity: 0 });
  try {
    const documento = await tarefa.promise;
    const paginas: PaginaPdf[] = [];
    for (let numero = 1; numero <= documento.numPages; numero += 1) {
      const pagina = await documento.getPage(numero);
      const viewport = pagina.getViewport({ scale: 1 });
      const conteudo = await pagina.getTextContent();
      const itens = conteudo.items.flatMap((item) =>
        'str' in item
          ? [
              {
                texto: item.str,
                x: item.transform[4],
                y: item.transform[5],
                largura: item.width,
                altura: item.height,
              },
            ]
          : [],
      );
      paginas.push({
        largura: viewport.width,
        altura: viewport.height,
        itens,
        texto: itens
          .map((item) => item.texto)
          .join(' ')
          .replace(/\s+/g, ' '),
      });
    }
    return paginas;
  } finally {
    await tarefa.destroy();
  }
}

// Confere A4, rodapé "Página N de M" e que nenhum texto ultrapassa as margens (sem corte lateral ou vertical).
function conferirSemCorte(paginas: PaginaPdf[]): string {
  expect(paginas.length).toBeGreaterThan(0);
  for (const [indice, pagina] of paginas.entries()) {
    expect(Math.abs(pagina.largura - 595.28)).toBeLessThan(1);
    expect(Math.abs(pagina.altura - 841.89)).toBeLessThan(1);
    expect(pagina.texto).toMatch(new RegExp(`Página\\s+${indice + 1}\\s+de\\s+${paginas.length}`));
    for (const item of pagina.itens.filter((elemento) => elemento.texto.trim())) {
      expect(item.x).toBeGreaterThanOrEqual(24.5);
      expect(item.x + item.largura).toBeLessThanOrEqual(pagina.largura - 24.5);
      expect(item.y).toBeGreaterThanOrEqual(0);
      expect(item.y + item.altura).toBeLessThanOrEqual(pagina.altura + 0.5);
    }
  }
  return paginas
    .map((pagina) => pagina.texto)
    .join(' ')
    .replace(/\s+/g, '');
}

function contem(textoCompacto: string, esperado: string): void {
  // Rótulos podem sair em caixa alta por CSS; a comparação ignora caixa e espaços.
  expect(textoCompacto.toLocaleUpperCase('pt-BR'), esperado).toContain(
    esperado.replace(/\s+/g, '').toLocaleUpperCase('pt-BR'),
  );
}

const PERIODOS_MAXIMOS = [
  ['1980-01-01', '1984-12-31'],
  ['1986-01-01', '1990-12-31'],
  ['1992-01-01', '1996-12-31'],
  ['1998-01-01', '2002-12-31'],
] as const;

const CATEGORIAS = ['efetivo', 'comissionado', 'contratado', 'servico_prestado'] as const;

function periodo(inicio: string, fim: string, tipo: TipoDtc, indice: number) {
  const anoInicio = Number(inicio.slice(0, 4));
  const anoFim = Number(fim.slice(0, 4));
  return {
    inicio,
    fim,
    anos: Array.from({ length: anoFim - anoInicio + 1 }, (_, posicao) => ({
      ano: anoInicio + posicao,
      abrangencia: 'intervalo_declarado',
      faltas: posicao === 1 ? 3 : 0,
      ts: 0,
      pf: 0,
      ip: 0,
      outros: 0,
      pb: posicao === 0 ? 2 : 0,
      pv: posicao === 0 ? 3 : 0,
      licencaPremio: posicao === 0 ? 4 : 0,
    })),
    categoria: tipo === 'DTC_INSS' ? CATEGORIAS[indice % CATEGORIAS.length] : null,
    cargo:
      tipo === 'DTC_INSS'
        ? `Cargo fictício de período ${indice + 1} com denominação extensa para quebra de linha`
        : null,
  };
}

const CARGOS_MAXIMOS = [1, 2, 3].map((ordem) => ({
  cargo: `Assessor fictício especial nível ${ordem} da coordenação sintética`,
  decretoNomeacao: `Decreto fictício nº ${100 + ordem}/1985`,
  publicacaoNomeacao: `DOM fictício de 0${ordem}/02/1985`,
  dataEntradaExercicio: `198${ordem}-03-0${ordem}`,
  decretoExoneracao: ordem === 3 ? null : `Decreto fictício nº ${200 + ordem}/1990`,
  publicacaoExoneracao: ordem === 3 ? null : `DOM fictício de 1${ordem}/05/1990`,
  dataEncerramento: ordem === 3 ? null : `199${ordem}-05-1${ordem}`,
}));

const INSS_FICTICIO = {
  licencas: {
    possui: true,
    descricao:
      'Licença fictícia para tratamento de saúde de 01/03/1987 a 30/04/1987; licença fictícia sem vencimentos de 01/06/1993 a 31/07/1993.',
  },
  documentacao: { nomeacao: true, ctps: true, folha: true, frequencia: true, outros: 'Ficha funcional fictícia' },
  observacao: OBSERVACAO_PADRAO_INSS,
};

function corpoDtc(tipo: TipoDtc, fonte: { pessoaId: string; vinculoId: string }, quantidade = 4) {
  return {
    tipo,
    ...fonte,
    confirmacaoDados: true,
    periodos: PERIODOS_MAXIMOS.slice(0, quantidade).map(([inicio, fim], indice) => periodo(inicio, fim, tipo, indice)),
    cargos: tipo === 'DTC_COMISSIONADO' ? CARGOS_MAXIMOS : [],
    inss: tipo === 'DTC_INSS' ? INSS_FICTICIO : null,
    processo: '1234/5678',
    confirmarInicioAjustado: false,
  };
}

describe('DTC IPAM, Comissionado e INSS de ponta a ponta', () => {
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
  const conferidas = new Map<TipoDtc, { documentoId: string; revisao: number }>();
  const emitidas = new Map<TipoDtc | 'DOF', SituacaoEmissao>();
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
    arquivo?: Buffer;
    sessao?: Sessao;
    provaFonte?: string;
    chave?: string;
    web?: boolean;
  }): Promise<Resposta> {
    const conteudo =
      opcoesPedido.arquivo ?? (opcoesPedido.corpo === undefined ? undefined : JSON.stringify(opcoesPedido.corpo));
    return new Promise((resolve, reject) => {
      const pedido = http.request(
        {
          host: '127.0.0.1',
          port: portaHttps,
          path: `${opcoesPedido.web ? '/' : '/api/v1/'}${opcoesPedido.rota}`,
          method: opcoesPedido.metodo,
          agent: false,
          timeout: 30000,
          headers: {
            Origin: origemTeste,
            ...(conteudo === undefined
              ? {}
              : { 'Content-Type': opcoesPedido.arquivo ? 'application/octet-stream' : 'application/json' }),
            ...(opcoesPedido.sessao
              ? { Cookie: opcoesPedido.sessao.cookie, 'X-CSRF-Token': opcoesPedido.sessao.csrf }
              : {}),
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
    const matricula = `DTC-${chave.toUpperCase()}`;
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
      cpf: cpfSintetico(920000000 + contadorCpf),
      matricula: `D${contadorCpf}`,
    });
    return { pessoaId, vinculoId };
  }

  async function criarDtc(tipo: TipoDtc, nome: string, quantidade = 4, autor = 'analista') {
    const fonte = await criarFonte(nome);
    const criado = await requisitar({
      metodo: 'POST',
      rota: 'dtc',
      sessao: sessao(autor),
      corpo: corpoDtc(tipo, fonte, quantidade),
    });
    expect(criado.status, criado.corpo).toBe(201);
    return documentoDtcSchema.parse(JSON.parse(criado.corpo));
  }

  async function previa(documentoId: string, quem = 'coordenador') {
    const resposta = await requisitar({ metodo: 'GET', rota: `dtc/${documentoId}/previa`, sessao: sessao(quem) });
    expect(resposta.status, resposta.corpo).toBe(200);
    return previaDtcSchema.parse(JSON.parse(resposta.corpo));
  }

  async function conferir(
    documentoId: string,
    quem = 'coordenador',
  ): Promise<{ documentoId: string; revisao: number }> {
    const dados = await previa(documentoId, quem);
    const resposta = await requisitar({
      metodo: 'POST',
      rota: `dtc/${documentoId}/conferir`,
      sessao: sessao(quem),
      corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, confirmar: true },
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    const resultado = resultadoTransicaoDtcSchema.parse(JSON.parse(resposta.corpo));
    expect(resultado.status).toBe('conferido');
    return { documentoId, revisao: resultado.revisao };
  }

  async function emitirDtc(documentoId: string, quem = 'coordenador', chave = randomUUID()) {
    const dados = await previa(documentoId, quem === 'coordenador' || quem === 'coordenador2' ? quem : 'coordenador');
    return requisitar({
      metodo: 'POST',
      rota: `dtc/${documentoId}/emitir`,
      sessao: sessao(quem),
      chave,
      corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte },
    });
  }

  async function auditorias(acao: string, entidadeId: string): Promise<number> {
    const consulta = await banco().query<{ total: string }>(
      'SELECT count(*)::text AS total FROM seguranca.auditoria WHERE acao = $1 AND entidade_id = $2',
      [acao, entidadeId],
    );
    return Number(consulta.rows[0].total);
  }

  async function baixarPdf(emissaoId: string): Promise<Buffer> {
    const baixado = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emissaoId}/pdf`,
      sessao: sessao('coordenador'),
    });
    expect(baixado.status, baixado.corpo).toBe(200);
    expect(baixado.headers['content-type']).toBe('application/pdf');
    expect(baixado.bruto.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    return baixado.bruto;
  }

  // Fluxo DOF de fatia 5 no máximo de 45 anos, para verificar o PDF da DOF sob as mesmas regras de corte.
  async function prepararDofConferida(): Promise<{ documentoId: string; revisao: number; provaFonte: string }> {
    const { pessoaId, vinculoId } = await criarFonte('Pessoa Dof Fictícia');
    const calculo = {
      pessoaId,
      vinculoId,
      inicio: '1980-01-01',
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
      sessao: sessao('analista'),
      corpo: { calculo, admissaoEsperada: '1980-01-01', motivo: 'Cálculo sintético de 45 anos' },
    });
    expect(criado.status, criado.corpo).toBe(201);
    const rascunho = rascunhoDofSchema.parse(JSON.parse(criado.corpo));
    const processo = await requisitar({
      metodo: 'PATCH',
      rota: `documentos/${rascunho.id}/processo`,
      sessao: sessao('analista'),
      corpo: { revisao: rascunho.revisao, processo: '1234/5678', motivo: 'Processo fictício' },
    });
    expect(processo.status, processo.corpo).toBe(200);
    const encaminhado = await requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: {
        revisao: rascunhoDofSchema.parse(JSON.parse(processo.corpo)).revisao,
        destinatarioId: idUsuario('coordenador'),
      },
    });
    expect(encaminhado.status, encaminhado.corpo).toBe(201);
    const revisao = rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao;
    const dadosPrevia = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/dados-previa`,
      sessao: sessao('coordenador'),
    });
    const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(dadosPrevia.corpo));
    const relatorio = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/preconferencia`,
      sessao: sessao('coordenador'),
      provaFonte: fonte.provaFonte,
    });
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    const conferido = await requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/conferir`,
      sessao: sessao('coordenador'),
      corpo: { revisao, provaFonte: fonte.provaFonte, provaRelatorio: pre.provaRelatorio, confirmar: true },
    });
    expect(conferido.status, conferido.corpo).toBe(201);
    resultadoConferenciaDofSchema.parse(JSON.parse(conferido.corpo));
    const previaConferida = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/dados-previa-conferida`,
      sessao: sessao('coordenador'),
    });
    const dados = previaConferidaDofSchema.parse(JSON.parse(previaConferida.corpo));
    return { documentoId: rascunho.id, revisao: dados.revisao, provaFonte: dados.fonte.provaFonte };
  }

  beforeAll(async () => {
    const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
    if (!path.isAbsolute(temporarios) || /[^\x00-\x7f]/.test(temporarios)) {
      throw new Error(
        'Defina SISDOC_TEST_TEMP com um diretório local absoluto ASCII ou com caminho curto 8.3 existente.',
      );
    }
    temporario = await mkdtemp(path.join(temporarios, 'sisdoc-dtc-'));
    raiz = path.join(await pastaInstalacaoTeste(temporario), `SisDocVerificacao-${randomUUID()}`);
    portaBanco = await portaLivre();
    portaHttps = await portaLivre();
    const listaSenhas = path.join(temporario, 'senhas.txt');
    await Promise.all([writeFile(listaSenhas, 'SenhaComumFicticia!12345\n')]);
    postgres = new EmbeddedPostgres({
      databaseDir: path.join(temporario, 'postgres'),
      user: 'postgres',
      password: 'SuperusuarioDtcFicticio!12345',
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
    await administradorBanco.query('CREATE DATABASE sisdoc_dtc OWNER sisdoc_migrador');
    opcoes = {
      raiz,
      porta: portaHttps,
      banco: {
        porta: portaBanco,
        nome: 'sisdoc_dtc',
        migrador: 'sisdoc_migrador',
        senhaMigrador,
        usuario: 'sisdoc_aplicativo',
        senha: senhaAplicativo,
      },
      origemPublica: origemTeste,
      contaServico: contaServicoTeste,
      listaSenhas,
      processos: { mascaras: ['####/####'] },
      administrador: { matricula: 'ADMIN-DTC-FICTICIO', nome: 'Operador Fictício', senha: senhaAdmin },
    };
    await instalar(opcoes);
    config = await carregarConfiguracao(path.join(raiz, 'config', 'aplicacao.json'));
    protetor = new ProtetorDados(config.chaves);
    migrador = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_dtc',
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
    if (temporario && path.basename(temporario).startsWith('sisdoc-dtc-')) {
      await rm(temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  it('valida limites e regras por tipo e restringe a criação a analista e coordenador', async () => {
    const fonte = await criarFonte('Pessoa Validação Fictícia');
    const cincoPeriodos = corpoDtc('DTC_IPAM', fonte);
    cincoPeriodos.periodos.push(periodo('2004-01-01', '2006-12-31', 'DTC_IPAM', 4));
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: cincoPeriodos })).status,
    ).toBe(400);
    const quatroCargos = corpoDtc('DTC_COMISSIONADO', fonte);
    quatroCargos.cargos = [...CARGOS_MAXIMOS, CARGOS_MAXIMOS[0]];
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: quatroCargos })).status,
    ).toBe(400);
    const semCargo = { ...corpoDtc('DTC_COMISSIONADO', fonte), cargos: [] };
    const respostaSemCargo = await requisitar({
      metodo: 'POST',
      rota: 'dtc',
      sessao: sessao('analista'),
      corpo: semCargo,
    });
    expect(respostaSemCargo.status).toBe(400);
    expect(JSON.parse(respostaSemCargo.corpo).detail).toContain('cargo em comissão');
    const inssSemCategoria = corpoDtc('DTC_INSS', fonte);
    inssSemCategoria.periodos[0] = { ...inssSemCategoria.periodos[0], categoria: null };
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: inssSemCategoria })).status,
    ).toBe(400);
    const ipamComInss = { ...corpoDtc('DTC_IPAM', fonte), inss: INSS_FICTICIO };
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: ipamComInss })).status,
    ).toBe(400);
    const sobrepostos = corpoDtc('DTC_IPAM', fonte, 2);
    sobrepostos.periodos[1] = periodo('1984-01-01', '1990-12-31', 'DTC_IPAM', 1);
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: sobrepostos })).status,
    ).toBe(400);
    const processoInvalido = { ...corpoDtc('DTC_IPAM', fonte), processo: '12/34' };
    expect(
      (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: processoInvalido })).status,
    ).toBe(400);
    for (const quem of ['admin']) {
      expect(
        (await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao(quem), corpo: corpoDtc('DTC_IPAM', fonte) }))
          .status,
      ).toBe(403);
    }
    expect((await requisitar({ metodo: 'POST', rota: 'dtc', corpo: corpoDtc('DTC_IPAM', fonte) })).status).toBe(401);
    const total = await banco().query(
      "SELECT count(*)::int AS total FROM documentos.documento WHERE tipo LIKE 'DTC_%'",
    );
    expect(total.rows[0].total).toBe(0);
  });

  it('cria nos máximos, edita com motivo, confere e devolve as três DTCs', async () => {
    const nomes: Record<TipoDtc, string> = {
      DTC_IPAM: 'Pessoa Ipam Fictícia',
      DTC_COMISSIONADO: 'Pessoa Comissionada Fictícia',
      DTC_INSS: 'Pessoa Inss Fictícia',
    };
    for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
      const criado = await criarDtc(tipo, nomes[tipo]);
      expect(criado).toMatchObject({ tipo, status: 'rascunho', revisao: 1, pendencias: [] });
      expect(criado.conteudo.periodos).toHaveLength(4);
      expect(criado.resultado.periodos).toHaveLength(4);
      expect(criado.resultado.linhasTotais.map((linha) => linha.codigo)).toEqual([
        'total_contribuicao',
        'efetivo_exercicio',
        'incorporacao_pb',
        'incorporacao_pv',
        'incorporacao_pb_pv',
        'licenca_premio',
      ]);
      expect(criado.resultado.linhasTotais[0].dias).toBe(criado.resultado.totais.totalContribuicao);
      expect(criado.resultado.totais).toMatchObject({ pb: 8, pv: 12, licencaPremio: 16 });
      expect(criado.resultado.totais.totalContribuicao).toBe(criado.resultado.totais.contribuicaoMunicipio + 36);
      expect(criado.resultado.avisos.some((aviso) => aviso.codigo === 'incorporacao_dtc_provisoria')).toBe(true);
      expect(criado.conteudo.cargos).toHaveLength(tipo === 'DTC_COMISSIONADO' ? 3 : 0);
      if (tipo !== 'DTC_IPAM') {
        expect(criado.resultado.avisos.some((aviso) => aviso.codigo === 'perfil_inferido')).toBe(true);
        expect(criado.resultado.linhasTotais.every((linha) => linha.provisoria)).toBe(true);
      }
      const filhos = await banco().query<{ periodos: number; cargos: number; categorias: number }>(
        `
        SELECT (SELECT count(*)::int FROM documentos.documento_periodo WHERE documento_id = $1) AS periodos,
          (SELECT count(*)::int FROM documentos.documento_cargo_comissionado WHERE documento_id = $1) AS cargos,
          (SELECT count(*)::int FROM documentos.documento_periodo WHERE documento_id = $1 AND categoria IS NOT NULL) AS categorias
      `,
        [criado.id],
      );
      expect(filhos.rows[0]).toEqual({
        periodos: 4,
        cargos: tipo === 'DTC_COMISSIONADO' ? 3 : 0,
        categorias: tipo === 'DTC_INSS' ? 4 : 0,
      });
      expect(await auditorias('dtc_criada', criado.id)).toBe(1);

      // Qualquer perfil com edição pode alterar o rascunho; a edição exige motivo e registra o ajuste.
      const {
        tipo: _tipo,
        pessoaId: _p,
        vinculoId: _v,
        confirmacaoDados: _c,
        ...conteudo
      } = corpoDtc(tipo, {
        pessoaId: criado.pessoaId,
        vinculoId: criado.vinculoId,
      });
      const editado = { ...conteudo, processo: '4321/8765' };
      expect(
        (
          await requisitar({
            metodo: 'PATCH',
            rota: `dtc/${criado.id}`,
            sessao: sessao('analista2'),
            corpo: { ...editado, revisao: 1, motivo: '' },
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await requisitar({
            metodo: 'PATCH',
            rota: `dtc/${criado.id}`,
            sessao: sessao('analista'),
            corpo: { ...editado, revisao: 1 },
          })
        ).status,
      ).toBe(400);
      const atualizado = await requisitar({
        metodo: 'PATCH',
        rota: `dtc/${criado.id}`,
        sessao: sessao('analista2'),
        corpo: { ...editado, revisao: 1, motivo: 'Correção do processo fictício' },
      });
      expect(atualizado.status, atualizado.corpo).toBe(200);
      expect(documentoDtcSchema.parse(JSON.parse(atualizado.corpo))).toMatchObject({
        revisao: 2,
        conteudo: { processo: '4321/8765' },
      });
      expect(
        (
          await requisitar({
            metodo: 'PATCH',
            rota: `dtc/${criado.id}`,
            sessao: sessao('analista'),
            corpo: { ...editado, revisao: 1, motivo: 'Revisão antiga' },
          })
        ).status,
      ).toBe(409);

      // Prévia com fonte; somente quem vê o documento a abre.
      const dados = await previa(criado.id, 'analista');
      expect(dados.fonte).toMatchObject({
        nome: nomes[tipo],
        nomePai: 'Filiação paterna fictícia',
        admissao: '1980-01-01',
      });
      expect(
        (await requisitar({ metodo: 'GET', rota: `dtc/${criado.id}/previa`, sessao: sessao('analista2') })).status,
      ).toBe(200);
      expect(
        (
          await requisitar({
            metodo: 'POST',
            rota: `dtc/${criado.id}/conferir`,
            sessao: sessao('coordenador'),
            corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte },
          })
        ).status,
      ).toBe(400);

      const primeira = await conferir(criado.id);
      expect(await auditorias('dtc_conferida', criado.id)).toBe(1);
      expect(
        (
          await requisitar({
            metodo: 'POST',
            rota: `dtc/${criado.id}/devolver`,
            sessao: sessao('analista'),
            corpo: { revisao: primeira.revisao, motivo: 'Devolução sintética' },
          })
        ).status,
      ).toBe(403);
      const devolvido = await requisitar({
        metodo: 'POST',
        rota: `dtc/${criado.id}/devolver`,
        sessao: sessao('coordenador2'),
        corpo: { revisao: primeira.revisao, motivo: 'Devolução sintética para revisão' },
      });
      expect(devolvido.status, devolvido.corpo).toBe(200);
      expect(resultadoTransicaoDtcSchema.parse(JSON.parse(devolvido.corpo)).status).toBe('rascunho');
      expect(await auditorias('dtc_conferida_devolvida', criado.id)).toBe(1);
      // O autor analista também pode conferir a própria DTC (A.3: criar/conferir = analista e coordenador).
      conferidas.set(tipo, await conferir(criado.id, 'analista'));
    }
    const lista = await requisitar({ metodo: 'GET', rota: 'dtc?estado=conferido', sessao: sessao('coordenador') });
    expect(lista.status, lista.corpo).toBe(200);
    expect(JSON.parse(lista.corpo).itens).toHaveLength(3);
    const devolucoes = await banco().query('SELECT count(*)::int AS total FROM documentos.devolucao_conferido_dtc');
    expect(devolucoes.rows[0].total).toBe(3);
  });

  it('bloqueia a emissão sem aprovação formal do tipo; o admin é recusado pela matriz (fatia 2)', async () => {
    for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
      const alvo = conferidas.get(tipo);
      if (!alvo) throw new Error(`DTC ${tipo} conferida ausente.`);
      const bloqueada = await emitirDtc(alvo.documentoId);
      expect(bloqueada.status, bloqueada.corpo).toBe(409);
      expect(JSON.parse(bloqueada.corpo).detail).toBe(MENSAGEM_SEM_APROVACAO);
      // Fatia 2: o admin só consulta documentos; a matriz recusa a emissão antes da regra de aprovação.
      const adminBloqueada = await emitirDtc(alvo.documentoId, 'admin');
      expect(adminBloqueada.status, adminBloqueada.corpo).toBe(403);
      expect(JSON.parse(adminBloqueada.corpo).detail).toBe('Seu perfil não permite esta ação.');
      expect(await auditorias('emissao_dtc_bloqueada_sem_aprovacao', alvo.documentoId)).toBe(1);
    }
    expect((await banco().query('SELECT count(*)::int AS total FROM documentos.emissao')).rows[0].total).toBe(0);
    expect((await banco().query('SELECT count(*)::int AS total FROM documentos.numeracao')).rows[0].total).toBe(0);

    // Aprovar a DOF não libera as DTCs.
    await registrarAprovacaoModelo(banco(), {
      tipo: 'DOF',
      aprovadoPor: 'Responsável fictício',
      referenciaDecisao: 'Decisão fictícia DOF',
    });
    const ipam = conferidas.get('DTC_IPAM');
    if (!ipam) throw new Error('DTC IPAM conferida ausente.');
    expect((await emitirDtc(ipam.documentoId)).status).toBe(409);

    for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
      await registrarAprovacaoModelo(banco(), {
        tipo,
        aprovadoPor: 'Responsável fictício',
        referenciaDecisao: `Decisão fictícia ${tipo}`,
      });
    }
    // Fatia 3: o analista emite só a própria DTC; a de outro autor responde 404 (regra de linha).
    const alheia = await emitirDtc(ipam.documentoId, 'analista2');
    expect(alheia.status, alheia.corpo).toBe(404);
    expect(JSON.parse(alheia.corpo).detail).toBe('Documento não encontrado.');
  });

  it('emite as três DTCs com numeração própria por tipo e snapshot imutável', async () => {
    const ano = new Date().getFullYear();
    for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
      const alvo = conferidas.get(tipo);
      if (!alvo) throw new Error(`DTC ${tipo} conferida ausente.`);
      const chave = randomUUID();
      const dados = await previa(alvo.documentoId);
      expect(dados.documento.revisao).toBe(alvo.revisao);
      const pedido = {
        metodo: 'POST' as const,
        rota: `dtc/${alvo.documentoId}/emitir`,
        sessao: sessao('coordenador'),
        chave,
        corpo: { revisao: alvo.revisao, provaFonte: dados.fonte.provaFonte },
      };
      const resposta = await requisitar(pedido);
      expect(resposta.status, resposta.corpo).toBe(200);
      const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
      expect(emitida).toMatchObject({ tipo, documentoId: alvo.documentoId, status: 'emitido', numero: `N° 1/${ano}` });
      expect(emitida.pdf.status).toBe('pendente');
      const repetida = await requisitar(pedido);
      expect(repetida.status, repetida.corpo).toBe(200);
      expect(situacaoEmissaoSchema.parse(JSON.parse(repetida.corpo)).emissaoId).toBe(emitida.emissaoId);
      expect(await auditorias('dtc_emitida', alvo.documentoId)).toBe(1);
      const gravado = await banco().query<{ snapshot_cifrado: Buffer }>(
        'SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1',
        [emitida.emissaoId],
      );
      const snapshot = snapshotEmissaoDtcSchema.parse(
        JSON.parse(
          protetor
            .decifrar(gravado.rows[0].snapshot_cifrado, {
              schema: 'documentos',
              tabela: 'emissao',
              registroId: emitida.emissaoId,
              campo: 'snapshot_cifrado',
            })
            .toString('utf8'),
        ),
      );
      expect(snapshot.conteudo).toEqual(dados.documento.conteudo);
      expect(snapshot.resultado).toEqual(dados.documento.resultado);
      expect(snapshot.resultado.totais).toMatchObject({ pb: 8, pv: 12, licencaPremio: 16 });
      emitidas.set(tipo, emitida);
    }
    const numeracao = await banco().query<{ tipo: string; ultimo_numero: string; sufixo: string }>(
      'SELECT tipo, ultimo_numero::text, sufixo FROM documentos.numeracao ORDER BY tipo',
    );
    expect(numeracao.rows).toEqual([
      { tipo: 'DTC_COMISSIONADO', ultimo_numero: '1', sufixo: '' },
      { tipo: 'DTC_INSS', ultimo_numero: '1', sufixo: '' },
      { tipo: 'DTC_IPAM', ultimo_numero: '1', sufixo: '' },
    ]);
    const ipam = emitidas.get('DTC_IPAM');
    if (!ipam) throw new Error('Emissão IPAM ausente.');
    await expect(
      banco().query("UPDATE documentos.documento SET status = 'conferido' WHERE id = $1", [ipam.documentoId]),
    ).rejects.toBeDefined();
  });

  it('gera os quatro PDFs (DOF e três DTCs) nos máximos, sem corte de conteúdo', async () => {
    const dof = await prepararDofConferida();
    const respostaDof = await requisitar({
      metodo: 'POST',
      rota: `documentos/${dof.documentoId}/emitir`,
      sessao: sessao('coordenador'),
      chave: randomUUID(),
      corpo: { revisao: dof.revisao, provaFonte: dof.provaFonte },
    });
    expect(respostaDof.status, respostaDof.corpo).toBe(200);
    emitidas.set('DOF', situacaoEmissaoSchema.parse(JSON.parse(respostaDof.corpo)));

    await worker.ciclo();
    for (const [tipo, emitida] of emitidas) {
      const situacao = situacaoEmissaoSchema.parse(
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
      expect(situacao.pdf, tipo).toMatchObject({ status: 'concluido', disponivel: true, erro: null });
    }

    const textoDof = conferirSemCorte(await lerPaginas(await baixarPdf(emitidas.get('DOF')?.emissaoId ?? '')));
    for (let ano = 1980; ano <= 2024; ano += 1) contem(textoDof, String(ano));

    const comuns = (texto: string, tipo: TipoDtc) => {
      contem(texto, 'SECRETARIA MUNICIPAL DE ADMINISTRAÇÃO - SEMAD');
      contem(texto, emitidas.get(tipo)?.numero ?? '');
      for (const [indice, [inicio, fim]] of PERIODOS_MAXIMOS.entries()) {
        const formatar = (valor: string) => valor.split('-').reverse().join('/');
        contem(texto, `${indice + 1}º período`);
        contem(texto, formatar(inicio));
        contem(texto, formatar(fim));
        for (let ano = Number(inicio.slice(0, 4)); ano <= Number(fim.slice(0, 4)); ano += 1) contem(texto, String(ano));
      }
      for (const rotulo of [
        'Tempo Total de Contribuição',
        'Tempo de Efetivo Exercício na PMSL',
        'Tempo de Incorporação de PB',
        'Tempo de Incorporação de PV',
        'Tempo de Incorporação de PB/PV',
        'Tempo de Incorporação de Licença-prêmio',
      ])
        contem(texto, rotulo);
    };

    const textoIpam = conferirSemCorte(await lerPaginas(await baixarPdf(emitidas.get('DTC_IPAM')?.emissaoId ?? '')));
    comuns(textoIpam, 'DTC_IPAM');
    contem(textoIpam, TEXTO_SEM_EMENDAS);
    contem(textoIpam, 'Pessoa Ipam Fictícia');
    expect(textoIpam).not.toContain('PRÉVIA'.replace(/\s+/g, ''));

    const textoComissionado = conferirSemCorte(
      await lerPaginas(await baixarPdf(emitidas.get('DTC_COMISSIONADO')?.emissaoId ?? '')),
    );
    comuns(textoComissionado, 'DTC_COMISSIONADO');
    contem(textoComissionado, CNPJ_SEMAD);
    for (const [indice, cargo] of CARGOS_MAXIMOS.entries()) {
      contem(textoComissionado, 'Cargo em Comissão Exercido');
      contem(textoComissionado, cargo.cargo);
      contem(textoComissionado, cargo.decretoNomeacao);
      if (cargo.decretoExoneracao) contem(textoComissionado, cargo.decretoExoneracao);
    }

    const textoInss = conferirSemCorte(await lerPaginas(await baixarPdf(emitidas.get('DTC_INSS')?.emissaoId ?? '')));
    comuns(textoInss, 'DTC_INSS');
    contem(textoInss, 'DECLARAÇÃO DE TEMPO DE CONTRIBUIÇÃO AO RGPS');
    expect(textoInss).not.toContain('TEXTOSOFICIAISDOINSSPENDENTESDEAPROVAÇÃO');
    contem(textoInss, OBSERVACAO_PADRAO_INSS);
    contem(textoInss, INSS_FICTICIO.licencas.descricao);
    contem(textoInss, 'Filiação paterna fictícia');
    for (const rotulo of ['Efetivo/Estável', 'Comissionado/Mandato Eletivo', 'Contratado', 'Serviço Prestado'])
      contem(textoInss, rotulo);
    for (let indice = 1; indice <= 4; indice += 1) {
      contem(textoInss, `Cargo fictício de período ${indice} com denominação extensa para quebra de linha`);
    }

    const baixado = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emitidas.get('DTC_INSS')?.emissaoId ?? ''}/pdf`,
      sessao: sessao('coordenador'),
    });
    expect(baixado.headers['content-disposition']).toMatch(
      /filename="PESSOA_INSS_FICTICIA_DTC-INSS_\d{4}-\d{2}-\d{2}\.pdf"/,
    );
  });

  it('lista as cinco últimas DTCs no histórico e copia uma emissão como novo rascunho', async () => {
    for (const nome of ['Pessoa Extra Um Fictícia', 'Pessoa Extra Dois Fictícia', 'Pessoa Extra Três Fictícia']) {
      const criado = await criarDtc('DTC_IPAM', nome, 1);
      await conferir(criado.id);
      const resposta = await emitirDtc(criado.id);
      expect(resposta.status, resposta.corpo).toBe(200);
    }
    const historico = async (quem: string, escopo: string, tipo = 'DTC') =>
      requisitar({
        metodo: 'GET',
        rota: `historico?tipo=${tipo}&escopo=${escopo}`,
        sessao: sessao(quem),
      });
    const proprio = historicoEmissoesSchema.parse(JSON.parse((await historico('analista', 'proprio')).corpo));
    expect(proprio.itens).toHaveLength(5);
    expect(proprio.itens.every((item) => item.tipo.startsWith('DTC_') && item.podeCopiar && !item.podeCancelar)).toBe(
      true,
    );
    const ordenados = [...proprio.itens].sort((a, b) => b.emitidoEm.localeCompare(a.emitidoEm));
    expect(proprio.itens.map((item) => item.emissaoId)).toEqual(ordenados.map((item) => item.emissaoId));
    const dofs = historicoEmissoesSchema.parse(JSON.parse((await historico('analista', 'proprio', 'DOF')).corpo));
    expect(dofs.itens.map((item) => item.tipo)).toEqual(['DOF']);
    expect(
      historicoEmissoesSchema.parse(JSON.parse((await historico('analista2', 'proprio')).corpo)).itens,
    ).toHaveLength(0);
    expect((await historico('analista', 'todos')).status).toBe(400);
    expect(
      historicoEmissoesSchema.parse(JSON.parse((await historico('coordenador2', 'todos')).corpo)).itens,
    ).toHaveLength(6);
    const origem = emitidas.get('DTC_COMISSIONADO');
    if (!origem) throw new Error('Emissão Comissionado ausente.');
    for (const quem of ['admin']) {
      expect(
        (
          await requisitar({
            metodo: 'POST',
            rota: `dtc/${origem.documentoId}/copia`,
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
          rota: `dtc/${origem.documentoId}/copia`,
          sessao: sessao('analista2'),
          corpo: { confirmar: true },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: `dtc/${origem.documentoId}/copia`,
          sessao: sessao('analista'),
          corpo: {},
        })
      ).status,
    ).toBe(400);
    const copia = await requisitar({
      metodo: 'POST',
      rota: `dtc/${origem.documentoId}/copia`,
      sessao: sessao('analista'),
      corpo: { confirmar: true },
    });
    expect(copia.status, copia.corpo).toBe(201);
    const resultado = resultadoCopiaEmitidoSchema.parse(JSON.parse(copia.corpo));
    expect(resultado.origemEmissaoId).toBe(origem.emissaoId);
    const aberto = await requisitar({
      metodo: 'GET',
      rota: `dtc/${resultado.documentoId}`,
      sessao: sessao('analista'),
    });
    expect(aberto.status, aberto.corpo).toBe(200);
    const rascunho = documentoDtcSchema.parse(JSON.parse(aberto.corpo));
    expect(rascunho).toMatchObject({ tipo: 'DTC_COMISSIONADO', status: 'rascunho' });
    expect(rascunho.conteudo.cargos).toHaveLength(3);
    expect(rascunho.conteudo.periodos).toHaveLength(4);
    const original = await banco().query('SELECT status FROM documentos.documento WHERE id = $1', [origem.documentoId]);
    expect(original.rows[0].status).toBe('emitido');
    const porCoordenador = await requisitar({
      metodo: 'POST',
      rota: `dtc/${origem.documentoId}/copia`,
      sessao: sessao('coordenador2'),
      corpo: { confirmar: true },
    });
    expect(porCoordenador.status, porCoordenador.corpo).toBe(201);
  });

  it('cancela DTC emitida somente por administrador', async () => {
    const alvo = emitidas.get('DTC_IPAM');
    const outro = emitidas.get('DTC_INSS');
    if (!alvo || !outro) throw new Error('Emissões ausentes.');
    const motivo = 'Cancelamento sintético de DTC por erro material';
    const rota = `documentos/${alvo.documentoId}/cancelar`;
    for (const quem of ['analista', 'coordenador']) {
      expect(
        (await requisitar({ metodo: 'POST', rota, sessao: sessao(quem), corpo: { motivo, confirmar: true } })).status,
      ).toBe(403);
    }
    const cancelado = await requisitar({
      metodo: 'POST',
      rota,
      sessao: sessao('admin'),
      corpo: { motivo, confirmar: true },
    });
    expect(cancelado.status, cancelado.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(cancelado.corpo))).toMatchObject({
      status: 'cancelado',
      numero: alvo.numero,
    });
    expect(
      (await requisitar({ metodo: 'POST', rota, sessao: sessao('admin'), corpo: { motivo, confirmar: true } })).status,
    ).toBe(409);
    const porAdmin = await requisitar({
      metodo: 'POST',
      rota: `documentos/${outro.documentoId}/cancelar`,
      sessao: sessao('admin'),
      corpo: { motivo, confirmar: true },
    });
    expect(porAdmin.status, porAdmin.corpo).toBe(200);
    const status = await banco().query<{ status: string }>(
      'SELECT status FROM documentos.documento WHERE id = ANY($1::uuid[]) ORDER BY status',
      [[alvo.documentoId, outro.documentoId]],
    );
    expect(status.rows.map((linha) => linha.status)).toEqual(['cancelado', 'cancelado']);
    const ipamNumeracao = await banco().query<{ ultimo_numero: string }>(
      "SELECT ultimo_numero::text FROM documentos.numeracao WHERE tipo = 'DTC_IPAM'",
    );
    expect(ipamNumeracao.rows).toEqual([{ ultimo_numero: '4' }]);
  });

  it('admin consulta DTC de outro autor mas não edita, não confere, não devolve nem emite (403); o coordenador sim, com revisão e auditoria', async () => {
    for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
      const criado = await criarDtc(tipo, `Pessoa Admin ${tipo} Fictícia`, 1, 'analista2');
      const {
        tipo: _tipo,
        pessoaId: _p,
        vinculoId: _v,
        confirmacaoDados: _c,
        ...conteudo
      } = corpoDtc(
        tipo,
        {
          pessoaId: criado.pessoaId,
          vinculoId: criado.vinculoId,
        },
        1,
      );
      const pedido = { ...conteudo, processo: '4321/8765', revisao: 1, motivo: 'Correção administrativa fictícia' };
      expect(
        (
          await requisitar({
            metodo: 'PATCH',
            rota: `dtc/${criado.id}`,
            sessao: { ...sessao('coordenador'), csrf: '' },
            corpo: pedido,
          })
        ).status,
      ).toBe(403);
      // Fatia 2 (D1, FR-015a): toda escrita do admin em DTC é recusada pela matriz; a consulta continua.
      const dadosPrevia = await previa(criado.id, 'admin');
      expect((await requisitar({ metodo: 'GET', rota: `dtc/${criado.id}`, sessao: sessao('admin') })).status).toBe(200);
      for (const recusa of [
        { metodo: 'PATCH' as const, rota: `dtc/${criado.id}`, corpo: pedido },
        {
          metodo: 'POST' as const,
          rota: `dtc/${criado.id}/conferir`,
          corpo: { revisao: 1, provaFonte: dadosPrevia.fonte.provaFonte, confirmar: true },
        },
        {
          metodo: 'POST' as const,
          rota: `dtc/${criado.id}/emitir`,
          corpo: { revisao: 1, provaFonte: dadosPrevia.fonte.provaFonte, revisaoConfirmada: true },
          chave: randomUUID(),
        },
      ]) {
        const resposta = await requisitar({ ...recusa, sessao: sessao('admin') });
        expect(resposta.status, `${recusa.metodo} ${recusa.rota}: ${resposta.corpo}`).toBe(403);
      }
      expect(
        (await banco().query('SELECT revisao, status FROM documentos.documento WHERE id = $1', [criado.id])).rows[0],
      ).toEqual({ revisao: 1, status: 'rascunho' });
      const editado = await requisitar({
        metodo: 'PATCH',
        rota: `dtc/${criado.id}`,
        sessao: sessao('coordenador'),
        corpo: pedido,
      });
      expect(editado.status, editado.corpo).toBe(200);
      expect(
        (
          await requisitar({
            metodo: 'PATCH',
            rota: `dtc/${criado.id}`,
            sessao: sessao('coordenador'),
            corpo: pedido,
          })
        ).status,
      ).toBe(409);
      expect(await auditorias('dtc_atualizada', criado.id)).toBe(1);
      const conferido = await conferir(criado.id, 'coordenador');
      for (const recusa of [
        {
          rota: `dtc/${criado.id}/devolver`,
          corpo: { revisao: conferido.revisao, motivo: 'Nova verificação administrativa fictícia' },
        },
        {
          rota: `dtc/${criado.id}/emitir`,
          corpo: { revisao: conferido.revisao, provaFonte: (await previa(criado.id, 'admin')).fonte.provaFonte },
          chave: randomUUID(),
        },
      ]) {
        const resposta = await requisitar({ metodo: 'POST', ...recusa, sessao: sessao('admin') });
        expect(resposta.status, `${recusa.rota}: ${resposta.corpo}`).toBe(403);
      }
      const devolvido = await requisitar({
        metodo: 'POST',
        rota: `dtc/${criado.id}/devolver`,
        sessao: sessao('coordenador2'),
        corpo: { revisao: conferido.revisao, motivo: 'Nova verificação fictícia do coordenador' },
      });
      expect(devolvido.status, devolvido.corpo).toBe(200);
      await conferir(criado.id, 'coordenador');
      const atual = await previa(criado.id, 'coordenador');
      expect(
        (
          await requisitar({
            metodo: 'POST',
            rota: `dtc/${criado.id}/emitir`,
            sessao: sessao('coordenador'),
            chave: randomUUID(),
            corpo: { revisao: atual.documento.revisao - 1, provaFonte: atual.fonte.provaFonte },
          })
        ).status,
      ).toBe(409);
      const resposta = await emitirDtc(criado.id, 'coordenador');
      expect(resposta.status, resposta.corpo).toBe(200);
      const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
      expect(emitida).toMatchObject({ conferencia: 'coordenador', conferidoPorNome: 'Operador sintético coordenador' });
      const atores = await banco().query(
        `
        SELECT d.criado_por, d.conferido_por, e.emitido_por FROM documentos.documento d
        JOIN documentos.emissao e ON e.documento_id = d.id WHERE d.id = $1
      `,
        [criado.id],
      );
      expect(atores.rows[0]).toEqual({
        criado_por: idUsuario('analista2'),
        conferido_por: idUsuario('coordenador'),
        emitido_por: idUsuario('coordenador'),
      });
      const copiaAdmin = await requisitar({
        metodo: 'POST',
        rota: `dtc/${criado.id}/copia`,
        sessao: sessao('admin'),
        corpo: { confirmar: true },
      });
      expect(copiaAdmin.status, copiaAdmin.corpo).toBe(403);
      const cancelada = await requisitar({
        metodo: 'POST',
        rota: `documentos/${criado.id}/cancelar`,
        sessao: sessao('admin'),
        corpo: { motivo: 'Cancelamento administrativo fictício', confirmar: true },
      });
      expect(cancelada.status, cancelada.corpo).toBe(200);
      expect(await auditorias('dtc_emitida', criado.id)).toBe(1);
    }
  });

  it('conferência: coordenador emite a própria DTC direto e a emissão mostra "Emitida sem conferência"', async () => {
    const criado = await criarDtc('DTC_IPAM', 'Pessoa DTC Emissão Direta Fictícia', 1, 'coordenador2');
    const dados = await previa(criado.id, 'coordenador2');
    const pedido = (extras: Record<string, unknown>) => ({
      metodo: 'POST' as const,
      rota: `dtc/${criado.id}/emitir`,
      sessao: sessao('coordenador2'),
      chave: randomUUID(),
      corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, ...extras },
    });
    const semConfirmacao = await requisitar(pedido({}));
    expect(semConfirmacao.status, semConfirmacao.corpo).toBe(400);
    expect(JSON.parse(semConfirmacao.corpo).detail).toBe('Revise a prévia e confirme antes de emitir.');
    expect((await requisitar(pedido({ revisaoConfirmada: true, provaFonte: 'f'.repeat(64) }))).status).toBe(409);
    const chave = randomUUID();
    const resposta = await requisitar({ ...pedido({ revisaoConfirmada: true }), chave });
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    expect(emitida).toMatchObject({
      tipo: 'DTC_IPAM',
      status: 'emitido',
      autorNome: 'Operador sintético coordenador2',
      conferencia: 'sem_conferencia',
      conferidoPorNome: null,
      conferidoEm: null,
    });
    const repetida = await requisitar({ ...pedido({ revisaoConfirmada: true }), chave });
    expect(repetida.status, repetida.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(repetida.corpo)).emissaoId).toBe(emitida.emissaoId);
    const registro = await banco().query<{ conferido_por: string; mesmo_ato: boolean; revisao: number }>(
      `
      SELECT d.conferido_por, d.conferido_em >= e.emitido_em AS mesmo_ato, d.revisao
      FROM documentos.documento d JOIN documentos.emissao e ON e.documento_id = d.id WHERE d.id = $1
    `,
      [criado.id],
    );
    expect(registro.rows[0]).toEqual({
      conferido_por: idUsuario('coordenador2'),
      mesmo_ato: true,
      revisao: dados.documento.revisao + 1,
    });
    // A conferência interna usa a prova da fonte e o registro de ajustes do POST /dtc/:id/conferir.
    expect(
      (
        await banco().query(
          'SELECT count(*)::int AS total FROM documentos.ajuste_campo WHERE documento_id = $1 AND campo = $2',
          [criado.id, `dtc.provaFonte.${dados.documento.revisao + 1}`],
        )
      ).rows[0].total,
    ).toBe(1);
    const auditoria = await banco().query<{ detalhes: { direta?: boolean } }>(
      "SELECT detalhes FROM seguranca.auditoria WHERE acao = 'dtc_emitida' AND entidade_id = $1",
      [criado.id],
    );
    expect(auditoria.rows).toHaveLength(1);
    expect(auditoria.rows[0].detalhes).toMatchObject({ direta: true });
    expect(await auditorias('dtc_conferida', criado.id)).toBe(1);
  });

  it('analista confere só a própria DTC; emitida por coordenador, mostra "Conferida pelo autor"', async () => {
    const criado = await criarDtc('DTC_IPAM', 'Pessoa DTC Conferida Autor Fictícia', 1, 'analista');
    const dados = await previa(criado.id, 'analista2');
    const alheia = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/conferir`,
      sessao: sessao('analista2'),
      corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, confirmar: true },
    });
    expect(alheia.status, alheia.corpo).toBe(404);
    const conferido = await conferir(criado.id, 'analista');
    const resposta = await emitirDtc(criado.id, 'coordenador');
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    expect(emitida).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético coordenador',
      conferencia: 'autor',
      conferidoPorNome: 'Operador sintético analista',
    });
    const registro = await banco().query<{ conferido_em: Date; mesmo_ato: boolean }>(
      `
      SELECT d.conferido_em, d.conferido_em >= e.emitido_em AS mesmo_ato
      FROM documentos.documento d JOIN documentos.emissao e ON e.documento_id = d.id WHERE d.id = $1
    `,
      [criado.id],
    );
    expect(registro.rows[0].mesmo_ato).toBe(false);
    expect(emitida.conferidoEm).toBe(registro.rows[0].conferido_em.toISOString());
    expect(conferido.revisao).toBeGreaterThan(1);
  });

  it('analista autor emite a própria DTC direto ("Emitida sem conferência") ou depois de conferi-la ("Conferida pelo autor")', async () => {
    const direta = await criarDtc('DTC_IPAM', 'Pessoa DTC Analista Direta Fictícia', 1, 'analista');
    const dados = await previa(direta.id, 'analista');
    const pedido = (quem: string) => ({
      metodo: 'POST' as const,
      rota: `dtc/${direta.id}/emitir`,
      sessao: sessao(quem),
      chave: randomUUID(),
      corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, revisaoConfirmada: true },
    });
    const alheia = await requisitar(pedido('analista2'));
    expect(alheia.status, alheia.corpo).toBe(404);
    expect(JSON.parse(alheia.corpo).detail).toBe('Documento não encontrado.');
    const resposta = await requisitar(pedido('analista'));
    expect(resposta.status, resposta.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo))).toMatchObject({
      tipo: 'DTC_IPAM',
      status: 'emitido',
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético analista',
      conferencia: 'sem_conferencia',
      conferidoPorNome: null,
      conferidoEm: null,
    });
    const emitente = await banco().query<{ emitido_por: string }>(
      'SELECT emitido_por FROM documentos.emissao WHERE documento_id = $1',
      [direta.id],
    );
    expect(emitente.rows).toEqual([{ emitido_por: idUsuario('analista') }]);

    const conferida = await criarDtc('DTC_IPAM', 'Pessoa DTC Analista Confere Emite Fictícia', 1, 'analista');
    await conferir(conferida.id, 'analista');
    const dadosConferida = await previa(conferida.id, 'analista');
    const depois = await requisitar({
      metodo: 'POST',
      rota: `dtc/${conferida.id}/emitir`,
      sessao: sessao('analista'),
      chave: randomUUID(),
      corpo: { revisao: dadosConferida.documento.revisao, provaFonte: dadosConferida.fonte.provaFonte },
    });
    expect(depois.status, depois.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(depois.corpo))).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético analista',
      conferencia: 'autor',
      conferidoPorNome: 'Operador sintético analista',
    });
  });

  it('encaminha a DTC a um coordenador, que confere, devolve ou emite; o autor retira; o admin é recusado', async () => {
    const criado = await criarDtc('DTC_COMISSIONADO', 'Pessoa DTC Encaminhada Fictícia', 1, 'analista');
    const rota = (acao: string) => `dtc/${criado.id}/${acao}`;
    const atual = async (quem = 'analista') => {
      const resposta = await requisitar({ metodo: 'GET', rota: `dtc/${criado.id}`, sessao: sessao(quem) });
      expect(resposta.status, resposta.corpo).toBe(200);
      return documentoDtcSchema.parse(JSON.parse(resposta.corpo));
    };
    const encaminharPara = (quem: string, destinatario: string, revisao: number) =>
      requisitar({
        metodo: 'POST',
        rota: rota('encaminhar'),
        sessao: sessao(quem),
        corpo: { revisao, destinatarioId: idUsuario(destinatario) },
      });
    const encaminhados = async (quem: string) => {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: 'documentos/encaminhados?limite=50',
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      return (JSON.parse(resposta.corpo) as { itens: Array<{ id: string; tipo: string }> }).itens;
    };
    const filas = async (quem: string) =>
      notificacoesDeclaracoesSchema.parse(
        JSON.parse(
          (
            await requisitar({
              metodo: 'GET',
              rota: 'notificacoes/declaracoes',
              sessao: sessao(quem),
            })
          ).corpo,
        ),
      );
    const listaDtc = async (quem: string, aba: string) => {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: `documentos/lista?grupo=DTC&aba=${aba}`,
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      return listaDocumentosSchema.parse(JSON.parse(resposta.corpo));
    };
    expect(criado.encaminhamento).toBeNull();
    const antes = (await filas('coordenador')).encaminhados;

    // Só o autor encaminha; o destinatário é um coordenador ativo diferente do autor; o admin é recusado pela matriz.
    expect((await encaminharPara('admin', 'coordenador', criado.revisao)).status).toBe(403);
    expect((await encaminharPara('analista2', 'coordenador', criado.revisao)).status).toBe(404);
    expect((await encaminharPara('coordenador2', 'coordenador', criado.revisao)).status).toBe(404);
    for (const destinatario of ['analista2', 'admin']) {
      const invalido = await encaminharPara('analista', destinatario, criado.revisao);
      expect(invalido.status, invalido.corpo).toBe(400);
    }
    expect((await encaminharPara('analista', 'coordenador', criado.revisao + 5)).status).toBe(409);
    const enviado = await encaminharPara('analista', 'coordenador', criado.revisao);
    expect(enviado.status, enviado.corpo).toBe(200);
    const encaminhado = documentoDtcSchema.parse(JSON.parse(enviado.corpo));
    expect(encaminhado.revisao).toBe(criado.revisao + 1);
    expect(encaminhado.encaminhamento).toMatchObject({
      destinatarioId: idUsuario('coordenador'),
      destinatarioNome: 'Operador sintético coordenador',
      destinatarioDisponivel: true,
    });
    const auditoria = await banco().query<{ detalhes: { destinatarioId?: string } }>(
      "SELECT detalhes FROM seguranca.auditoria WHERE acao = 'dtc_encaminhada' AND entidade_id = $1",
      [criado.id],
    );
    expect(auditoria.rows.map((linha) => linha.detalhes.destinatarioId)).toEqual([idUsuario('coordenador')]);
    // Um encaminhamento ativo por documento.
    const repetido = await encaminharPara('analista', 'coordenador2', encaminhado.revisao);
    expect(repetido.status, repetido.corpo).toBe(409);

    // Listas e contadores incluem a DTC encaminhada (contracts/dtc-encaminhamento-e-devolucao.md §4).
    expect((await encaminhados('coordenador')).find((item) => item.id === criado.id)).toMatchObject({
      tipo: 'DTC_COMISSIONADO',
    });
    expect((await encaminhados('coordenador2')).map((item) => item.id)).not.toContain(criado.id);
    expect((await filas('coordenador')).encaminhados).toBe(antes + 1);
    const doDestinatario = (await listaDtc('coordenador', 'encaminhadas')).itens.find((item) => item.id === criado.id);
    expect(doDestinatario?.acoes).toEqual({
      editar: false,
      conferir: true,
      devolver: true,
      emitir: true,
      retirarEncaminhamento: false,
    });
    expect(doDestinatario?.somenteLeitura).toBe(true);
    const doAutor = await listaDtc('analista', 'encaminhadas');
    expect(doAutor.contagens.encaminhadas).toBeGreaterThan(0);
    expect(doAutor.itens.find((item) => item.id === criado.id)?.acoes).toEqual({
      editar: false,
      conferir: false,
      devolver: false,
      emitir: false,
      retirarEncaminhamento: true,
    });
    expect((await listaDtc('coordenador2', 'encaminhadas')).itens.map((item) => item.id)).not.toContain(criado.id);

    // Edição e emissão pelo autor ficam bloqueadas até a retirada.
    const {
      tipo: _tipo,
      pessoaId: _p,
      vinculoId: _v,
      confirmacaoDados: _c,
      ...conteudo
    } = corpoDtc(
      'DTC_COMISSIONADO',
      {
        pessoaId: criado.pessoaId,
        vinculoId: criado.vinculoId,
      },
      1,
    );
    const editado = await requisitar({
      metodo: 'PATCH',
      rota: `dtc/${criado.id}`,
      sessao: sessao('analista'),
      corpo: { ...conteudo, processo: '4321/8765', revisao: encaminhado.revisao, motivo: 'Alteração sintética' },
    });
    expect(editado.status, editado.corpo).toBe(409);
    expect(JSON.parse(editado.corpo).detail).toBe('Documento encaminhado: retire o encaminhamento para alterar.');
    const dados = await previa(criado.id, 'analista');
    const emitirDireto = (quem: string) =>
      requisitar({
        metodo: 'POST',
        rota: rota('emitir'),
        sessao: sessao(quem),
        chave: randomUUID(),
        corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, revisaoConfirmada: true },
      });
    const doProprio = await emitirDireto('analista');
    expect(doProprio.status, doProprio.corpo).toBe(409);
    expect(JSON.parse(doProprio.corpo).detail).toBe('Retire o encaminhamento antes de emitir.');
    // Outro coordenador não confere nem emite a DTC encaminhada a um colega.
    expect((await emitirDireto('coordenador2')).status).toBe(404);
    const conferirOutro = await requisitar({
      metodo: 'POST',
      rota: rota('conferir'),
      sessao: sessao('coordenador2'),
      corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, confirmar: true },
    });
    expect(conferirOutro.status, conferirOutro.corpo).toBe(404);

    // Retirada: só o autor ou quem encaminhou, com motivo; o destinatário usa a devolução.
    const recolher = (quem: string, revisao: number) =>
      requisitar({
        metodo: 'POST',
        rota: rota('recolher'),
        sessao: sessao(quem),
        corpo: { revisao, motivo: 'Retirada sintética' },
      });
    expect((await recolher('admin', encaminhado.revisao)).status).toBe(403);
    expect((await recolher('coordenador', encaminhado.revisao)).status).toBe(404);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: rota('recolher'),
          sessao: sessao('analista'),
          corpo: { revisao: encaminhado.revisao },
        })
      ).status,
    ).toBe(400);
    const retirado = await recolher('analista', encaminhado.revisao);
    expect(retirado.status, retirado.corpo).toBe(200);
    const semEncaminhamento = documentoDtcSchema.parse(JSON.parse(retirado.corpo));
    expect(semEncaminhamento.encaminhamento).toBeNull();
    expect(await auditorias('dtc_encaminhamento_recolhido', criado.id)).toBe(1);
    expect((await encaminhados('coordenador')).map((item) => item.id)).not.toContain(criado.id);

    // Devolução do encaminhamento: só o destinatário (receber_encaminhamento), com motivo.
    const reenviado = documentoDtcSchema.parse(
      JSON.parse((await encaminharPara('analista', 'coordenador', semEncaminhamento.revisao)).corpo),
    );
    const devolver = (quem: string) =>
      requisitar({
        metodo: 'POST',
        rota: rota('devolver-encaminhamento'),
        sessao: sessao(quem),
        corpo: { revisao: reenviado.revisao, motivo: 'Devolução sintética do encaminhamento' },
      });
    expect((await devolver('admin')).status).toBe(403);
    expect((await devolver('analista')).status).toBe(403);
    expect((await devolver('coordenador2')).status).toBe(404);
    const devolvido = await devolver('coordenador');
    expect(devolvido.status, devolvido.corpo).toBe(200);
    expect(documentoDtcSchema.parse(JSON.parse(devolvido.corpo)).encaminhamento).toBeNull();
    expect(await auditorias('dtc_encaminhamento_devolvido', criado.id)).toBe(1);
    expect((await listaDtc('analista', 'devolvidas')).itens.map((item) => item.id)).toContain(criado.id);

    // O destinatário confere e emite: a emissão mostra "Conferida por" o coordenador.
    const terceira = documentoDtcSchema.parse(
      JSON.parse((await encaminharPara('analista', 'coordenador', (await atual()).revisao)).corpo),
    );
    expect(terceira.encaminhamento?.destinatarioId).toBe(idUsuario('coordenador'));
    await conferir(criado.id, 'coordenador');
    const emitida = await emitirDtc(criado.id, 'coordenador');
    expect(emitida.status, emitida.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(emitida.corpo))).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético coordenador',
      conferencia: 'coordenador',
      conferidoPorNome: 'Operador sintético coordenador',
    });

    // O destinatário também emite direto a DTC encaminhada a ele (P5).
    const outra = await criarDtc('DTC_IPAM', 'Pessoa DTC Encaminhada Direta Fictícia', 1, 'analista');
    const paraEmitir = documentoDtcSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'POST',
            rota: `dtc/${outra.id}/encaminhar`,
            sessao: sessao('analista'),
            corpo: { revisao: outra.revisao, destinatarioId: idUsuario('coordenador') },
          })
        ).corpo,
      ),
    );
    const dadosOutra = await previa(outra.id, 'coordenador');
    expect(dadosOutra.documento.revisao).toBe(paraEmitir.revisao);
    const direta = await requisitar({
      metodo: 'POST',
      rota: `dtc/${outra.id}/emitir`,
      sessao: sessao('coordenador'),
      chave: randomUUID(),
      corpo: {
        revisao: dadosOutra.documento.revisao,
        provaFonte: dadosOutra.fonte.provaFonte,
        revisaoConfirmada: true,
      },
    });
    expect(direta.status, direta.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(direta.corpo))).toMatchObject({
      conferencia: 'coordenador',
      conferidoPorNome: 'Operador sintético coordenador',
    });
  });

  it('o autor também emite a DTC encaminhada depois da conferência do destinatário, como na DOF (decisão de 29/11)', async () => {
    const criado = await criarDtc('DTC_INSS', 'Pessoa DTC Autor Emite Fictícia', 1, 'analista');
    const enviado = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: criado.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(enviado.status, enviado.corpo).toBe(200);
    await conferir(criado.id, 'coordenador');
    // Conferida com o encaminhamento aberto: autor e destinatário emitem; outro coordenador não encontra.
    const conferidas = await requisitar({
      metodo: 'GET',
      rota: 'documentos/lista?grupo=DTC&aba=conferidas',
      sessao: sessao('analista'),
    });
    expect(conferidas.status, conferidas.corpo).toBe(200);
    expect(
      listaDocumentosSchema.parse(JSON.parse(conferidas.corpo)).itens.find((item) => item.id === criado.id)?.acoes,
    ).toMatchObject({ emitir: true, devolver: false });
    expect((await emitirDtc(criado.id, 'coordenador2')).status).toBe(404);
    const emitida = await emitirDtc(criado.id, 'analista');
    expect(emitida.status, emitida.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(emitida.corpo))).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético analista',
      conferencia: 'coordenador',
      conferidoPorNome: 'Operador sintético coordenador',
    });
  });

  it('cria a DTC sem motivo com o texto fixo, exige motivo na alteração e zera as filas do admin', async () => {
    const criado = await criarDtc('DTC_IPAM', 'Pessoa DTC Motivo Fixo Fictícia', 1, 'analista');
    const ajustes = await banco().query<{ id: string; motivo_cifrado: Buffer; usuario_id: string; em: Date }>(
      'SELECT id, motivo_cifrado, usuario_id, em FROM documentos.ajuste_campo WHERE documento_id = $1',
      [criado.id],
    );
    expect(ajustes.rows.length).toBeGreaterThan(0);
    for (const ajuste of ajustes.rows) {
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
      ).toBe('Criação do rascunho de DTC.');
      expect(ajuste.usuario_id).toBe(idUsuario('analista'));
      expect(ajuste.em).toBeInstanceOf(Date);
    }
    const {
      tipo: _tipo,
      pessoaId: _p,
      vinculoId: _v,
      confirmacaoDados: _c,
      ...conteudo
    } = corpoDtc(
      'DTC_IPAM',
      {
        pessoaId: criado.pessoaId,
        vinculoId: criado.vinculoId,
      },
      1,
    );
    const semMotivo = await requisitar({
      metodo: 'PATCH',
      rota: `dtc/${criado.id}`,
      sessao: sessao('analista'),
      corpo: { ...conteudo, processo: '4321/8765', revisao: 1 },
    });
    expect(semMotivo.status, semMotivo.corpo).toBe(400);
    // Uma devolução deixa retorno para o autor; o admin não tem filas (contracts/pendencias.md §4).
    const conferido = await conferir(criado.id, 'analista');
    const devolvido = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/devolver`,
      sessao: sessao('coordenador'),
      corpo: { revisao: conferido.revisao, motivo: 'Devolução fictícia para contagem' },
    });
    expect(devolvido.status, devolvido.corpo).toBe(200);
    const doAutor = notificacoesDeclaracoesSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'GET',
            rota: 'notificacoes/declaracoes',
            sessao: sessao('analista'),
          })
        ).corpo,
      ),
    );
    expect(doAutor.retornos).toBeGreaterThan(0);
    const doAdmin = await requisitar({ metodo: 'GET', rota: 'notificacoes/declaracoes', sessao: sessao('admin') });
    expect(doAdmin.status, doAdmin.corpo).toBe(200);
    expect(notificacoesDeclaracoesSchema.parse(JSON.parse(doAdmin.corpo))).toEqual({ encaminhados: 0, retornos: 0 });
  });

  /** Chave natural do vínculo da DTC, para escrever no histórico como a carga escreveria. */
  async function chaveVinculo(vinculoId: string): Promise<{ matricula: string; numero: number }> {
    const linha = await banco().query<{ matricula: string; numero_vinculo: number }>(
      'SELECT matricula, numero_vinculo FROM nucleo.vinculo WHERE id = $1',
      [vinculoId],
    );
    return { matricula: linha.rows[0].matricula, numero: linha.rows[0].numero_vinculo };
  }
  let proximoHistorico = 9_000_000;
  async function inserirHistorico(
    executor: { query: Client['query'] },
    vinculoId: string,
    inicio: string,
  ): Promise<number> {
    const { matricula, numero } = await chaveVinculo(vinculoId);
    proximoHistorico += 1;
    await executor.query(
      `
      INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio)
      VALUES ($1, $2, $3, 'FERIAS', $4)
    `,
      [proximoHistorico, matricula, numero, inicio],
    );
    return proximoHistorico;
  }

  // R6: a DTC IPAM não lê períodos da base; a prova da fonte cobre pessoa e vínculo, e o vínculo
  // muda de revisão sempre que um registro do seu histórico entra, muda ou sai.
  it.each(['insercao', 'alteracao', 'remocao', 'pessoa'] as const)(
    '%s na fonte invalida prova antiga e emissão mesmo com prévia nova',
    async (mudanca) => {
      const criado = await criarDtc('DTC_IPAM', `Pessoa revisão fonte ${mudanca} fictícia`, 1);
      const historicoId = await inserirHistorico(banco(), criado.vinculoId, '1990-01-01');
      const antiga = await previa(criado.id);
      expect(antiga.fonte.periodosIpam).toEqual([]);
      if (mudanca === 'insercao') {
        await inserirHistorico(banco(), criado.vinculoId, '1991-01-01');
      } else if (mudanca === 'alteracao') {
        await banco().query("UPDATE nucleo.historico_funcional SET data_fim = '1990-01-30' WHERE id = $1", [
          historicoId,
        ]);
      } else if (mudanca === 'remocao') {
        await banco().query('DELETE FROM nucleo.historico_funcional WHERE id = $1', [historicoId]);
      } else {
        await banco().query(
          "UPDATE nucleo.pessoa SET end_bairro = 'Bairro fictício', revisao_fonte = revisao_fonte + 1 WHERE id = $1",
          [criado.pessoaId],
        );
      }
      const atual = await previa(criado.id);
      expect(atual.fonte.provaFonte).not.toBe(antiga.fonte.provaFonte);
      const conflito = await requisitar({
        metodo: 'POST',
        rota: `dtc/${criado.id}/conferir`,
        sessao: sessao('coordenador'),
        corpo: { revisao: antiga.documento.revisao, provaFonte: antiga.fonte.provaFonte, confirmar: true },
      });
      expect(conflito.status, conflito.corpo).toBe(409);
      expect(await auditorias('conferencia_dtc_fonte_alterada', criado.id)).toBe(1);
      await conferir(criado.id);
      const conferida = await previa(criado.id);
      expect(conferida.fonteSelecionadaAlterada).toBe(false);
      await inserirHistorico(banco(), criado.vinculoId, '1992-01-01');
      const renovada = await previa(criado.id);
      expect(renovada.fonteSelecionadaAlterada).toBe(true);
      for (const provaFonte of [conferida.fonte.provaFonte, renovada.fonte.provaFonte]) {
        const emissao = await requisitar({
          metodo: 'POST',
          rota: `dtc/${criado.id}/emitir`,
          sessao: sessao('coordenador'),
          chave: randomUUID(),
          corpo: { revisao: renovada.documento.revisao, provaFonte },
        });
        expect(emissao.status, emissao.corpo).toBe(409);
      }
      expect(
        (
          await banco().query('SELECT count(*)::int AS total FROM documentos.emissao WHERE documento_id = $1', [
            criado.id,
          ])
        ).rows[0].total,
      ).toBe(0);
      const devolvida = await requisitar({
        metodo: 'POST',
        rota: `dtc/${criado.id}/devolver`,
        sessao: sessao('coordenador2'),
        corpo: { revisao: renovada.documento.revisao, motivo: 'Reconferência da fonte fictícia alterada' },
      });
      expect(devolvida.status, devolvida.corpo).toBe(200);
      await conferir(criado.id, 'coordenador');
      expect((await previa(criado.id, 'coordenador')).fonteSelecionadaAlterada).toBe(false);
      const emitida = await emitirDtc(criado.id, 'coordenador');
      expect(emitida.status, emitida.corpo).toBe(200);
      const resultado = situacaoEmissaoSchema.parse(JSON.parse(emitida.corpo));
      const gravado = await banco().query('SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1', [
        resultado.emissaoId,
      ]);
      const snapshot = snapshotEmissaoDtcSchema.parse(
        JSON.parse(
          protetor
            .decifrar(gravado.rows[0].snapshot_cifrado, {
              schema: 'documentos',
              tabela: 'emissao',
              registroId: resultado.emissaoId,
              campo: 'snapshot_cifrado',
            })
            .toString('utf8'),
        ),
      );
      expect(snapshot.fonte.periodosIpam).toEqual([]);
      expect(snapshot.fonte).toMatchObject({ numeroVinculo: 1, situacao: 'ATIVO' });
    },
  );

  it.each(['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] as const)(
    'retorna conflito na conferência e emissão durante %s concorrente no histórico do vínculo',
    async (operacao) => {
      const rascunho = await criarDtc('DTC_IPAM', `Pessoa concorrência ${operacao} fictícia`, 1);
      const alvo = await criarDtc('DTC_IPAM', `Pessoa emissão concorrência ${operacao} fictícia`, 1);
      await inserirHistorico(banco(), rascunho.vinculoId, '1990-01-01');
      const antiga = await previa(rascunho.id);
      await conferir(alvo.id);
      const conferida = await previa(alvo.id);
      const escritor = new Client({
        host: '127.0.0.1',
        port: portaBanco,
        database: 'sisdoc_dtc',
        user: 'sisdoc_migrador',
        password: senhaMigrador,
      });
      await escritor.connect();
      const { matricula, numero } = await chaveVinculo(rascunho.vinculoId);
      try {
        await escritor.query('BEGIN');
        if (operacao === 'INSERT') {
          await inserirHistorico(escritor, rascunho.vinculoId, '1991-01-01');
        } else if (operacao === 'UPDATE') {
          await escritor.query(
            "UPDATE nucleo.historico_funcional SET data_fim = '1990-01-30' WHERE matricula = $1 AND numero_vinculo = $2",
            [matricula, numero],
          );
        } else if (operacao === 'DELETE') {
          await escritor.query('DELETE FROM nucleo.historico_funcional WHERE matricula = $1 AND numero_vinculo = $2', [
            matricula,
            numero,
          ]);
        } else {
          await escritor.query('TRUNCATE nucleo.historico_funcional');
        }
        const conflito = await requisitar({
          metodo: 'POST',
          rota: `dtc/${rascunho.id}/conferir`,
          sessao: sessao('coordenador'),
          corpo: { revisao: antiga.documento.revisao, provaFonte: antiga.fonte.provaFonte, confirmar: true },
        });
        expect(conflito.status, conflito.corpo).toBe(409);
        const emissao = await requisitar({
          metodo: 'POST',
          rota: `dtc/${alvo.id}/emitir`,
          sessao: sessao('coordenador'),
          chave: randomUUID(),
          corpo: { revisao: conferida.documento.revisao, provaFonte: conferida.fonte.provaFonte },
        });
        expect(emissao.status, emissao.corpo).toBe(409);
      } finally {
        await escritor.query('ROLLBACK');
        await escritor.end();
      }
      await conferir(rascunho.id);
      expect((await previa(alvo.id)).fonteSelecionadaAlterada).toBe(false);
    },
  );

  it('mantém a escrita no histórico em espera até o commit da conferência feita pela conexão da aplicação', async () => {
    if (!poolAplicativo) throw new Error('Conexão da aplicação indisponível.');
    const criado = await criarDtc('DTC_IPAM', 'Pessoa bloqueio até o commit fictícia', 1);
    const historicoId = await inserirHistorico(banco(), criado.vinculoId, '1990-01-01');
    const leitor = await poolAplicativo.connect();
    const escritor = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_dtc',
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await escritor.connect();
    let alteracao: Promise<unknown> | undefined;
    try {
      await leitor.query('BEGIN');
      expect(
        (
          await leitor.query<{ obtido: boolean }>('SELECT pg_try_advisory_xact_lock_shared($1, $2) AS obtido', [
            ...CHAVE_BLOQUEIO_FONTE_DOF,
          ])
        ).rows[0].obtido,
      ).toBe(true);
      const pid = (await escritor.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      alteracao = escritor.query("UPDATE nucleo.historico_funcional SET data_fim = '1990-01-30' WHERE id = $1", [
        historicoId,
      ]);
      let aguardando = false;
      for (let tentativa = 0; tentativa < 100; tentativa += 1) {
        aguardando = (
          await banco().query<{ esperando: boolean }>(
            "SELECT wait_event_type = 'Lock' AS esperando FROM pg_stat_activity WHERE pid = $1",
            [pid],
          )
        ).rows[0].esperando;
        if (aguardando) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(aguardando).toBe(true);
      await leitor.query('COMMIT');
      await alteracao;
    } finally {
      await leitor.query('ROLLBACK');
      if (alteracao) await alteracao;
      leitor.release();
      await escritor.end();
    }
  });
  it('mantém ajustes exclusivos, prévia, conferência e retorno DTC coerentes', async () => {
    const fonte = await criarFonte('Pessoa do ajuste sintético');
    const pedido = {
      ...corpoDtc('DTC_IPAM', fonte, 1),
      ajustesCadastro: {
        nome: 'Nome ajustado somente na declaração',
        cargo: 'Cargo ajustado fictício',
        admissao: '1980-02-01',
      },
      confirmarInicioAjustado: true,
    };
    const resposta = await requisitar({ metodo: 'POST', rota: 'dtc', sessao: sessao('analista'), corpo: pedido });
    expect(resposta.status, resposta.corpo).toBe(201);
    const criado = documentoDtcSchema.parse(JSON.parse(resposta.corpo));
    expect(criado.nome).toBe(pedido.ajustesCadastro.nome);
    expect(criado.resultado.admissaoConsiderada).toBe('1980-02-01');
    const dados = await previa(criado.id);
    expect(dados.fonte).toMatchObject({
      nome: pedido.ajustesCadastro.nome,
      cargo: pedido.ajustesCadastro.cargo,
      admissao: '1980-02-01',
    });
    const cadastro = await requisitar({
      metodo: 'GET',
      rota: `servidores/${fonte.pessoaId}/referencias?vinculoId=${fonte.vinculoId}`,
      sessao: sessao('analista'),
    });
    expect(JSON.parse(cadastro.corpo).cadastro.nome).toBe('Pessoa do ajuste sintético');
    const conferido = await conferir(criado.id, 'analista');
    const devolvido = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/devolver`,
      sessao: sessao('coordenador'),
      corpo: { revisao: conferido.revisao, motivo: 'Revisão fictícia para retorno ao autor' },
    });
    expect(devolvido.status, devolvido.corpo).toBe(200);
    const contagem = await requisitar({ metodo: 'GET', rota: 'notificacoes/declaracoes', sessao: sessao('analista') });
    expect(contagem.status, contagem.corpo).toBe(200);
    expect(notificacoesDeclaracoesSchema.parse(JSON.parse(contagem.corpo)).retornos).toBeGreaterThan(0);
    const retornos = await requisitar({ metodo: 'GET', rota: 'notificacoes/retornos', sessao: sessao('analista') });
    expect(JSON.parse(retornos.corpo).itens.some((item: { id: string }) => item.id === criado.id)).toBe(true);
    const atual = await requisitar({ metodo: 'GET', rota: `dtc/${criado.id}`, sessao: sessao('analista') });
    const reaberto = documentoDtcSchema.parse(JSON.parse(atual.corpo));
    const removido = await requisitar({
      metodo: 'PATCH',
      rota: `dtc/${criado.id}`,
      sessao: sessao('analista'),
      corpo: {
        ...reaberto.conteudo,
        ajustesCadastro: {},
        revisao: reaberto.revisao,
        motivo: 'Remoção fictícia dos ajustes locais',
      },
    });
    expect(removido.status, removido.corpo).toBe(200);
    expect(documentoDtcSchema.parse(JSON.parse(removido.corpo)).nome).toBe('Pessoa do ajuste sintético');
    const depois = await requisitar({ metodo: 'GET', rota: 'notificacoes/retornos', sessao: sessao('analista') });
    expect(JSON.parse(depois.corpo).itens.some((item: { id: string }) => item.id === criado.id)).toBe(false);
  });
  it('lista documentos por abas com contagens globais, ordenação, tipos e escopo de autoria', async () => {
    const consultar = async (quem: string, parametros = 'grupo=DTC&tipo=DTC_INSS') => {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: `documentos/lista?${parametros}`,
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      return listaDocumentosSchema.parse(JSON.parse(resposta.corpo));
    };
    const inicial = await consultar('analista');
    const ids: string[] = [];
    for (let n = 1; n <= 52; n += 1) {
      const criado = await criarDtc('DTC_INSS', `Lista fictícia ${String(53 - n).padStart(2, '0')}`, 1);
      ids.push(criado.id);
    }
    const terceiro = await criarDtc('DTC_INSS', 'Lista fictícia de outro autor', 1, 'analista2');
    const recente = await consultar('analista');
    expect(recente.total).toBe(inicial.total + 52);
    expect(recente.contagens.rascunhos).toBe(recente.total);
    expect(recente.itens).toHaveLength(50);
    expect(recente.totalPaginas).toBeGreaterThanOrEqual(2);
    expect(recente.itens[0].id).toBe(ids.at(-1));
    expect(recente.itens.some((item) => item.id === terceiro.id)).toBe(false);
    const segunda = await consultar('analista', 'grupo=DTC&tipo=DTC_INSS&pagina=2');
    expect(segunda.contagens).toEqual(recente.contagens);
    expect(segunda.itens.every((item) => !recente.itens.some((primeiro) => primeiro.id === item.id))).toBe(true);
    const asc = await consultar('analista', 'grupo=DTC&tipo=DTC_INSS&ordem=nome&direcao=asc');
    expect(asc.itens.find((item) => ids.includes(item.id))?.nome).toBe('Lista fictícia 01');
    const desc = await consultar('analista', 'grupo=DTC&tipo=DTC_INSS&ordem=nome&direcao=desc');
    expect(desc.itens.find((item) => ids.includes(item.id))?.nome).toBe('Lista fictícia 52');
    for (const ordem of ['matricula', 'autor', 'situacao', 'atualizadoEm']) {
      expect((await consultar('analista', `grupo=DTC&tipo=DTC_INSS&ordem=${ordem}&direcao=asc`)).total).toBe(
        recente.total,
      );
    }
    const admin = await consultar('admin');
    expect(admin.total).toBeGreaterThan(recente.total);
    const compartilhado = await requisitar({ metodo: 'GET', rota: `dtc/${terceiro.id}`, sessao: sessao('analista') });
    expect(compartilhado.status).toBe(200);
    const conf = await conferir(terceiro.id);
    expect(
      (await consultar('analista', 'grupo=DTC&tipo=DTC_INSS&aba=conferidas')).itens.some(
        (item) => item.id === terceiro.id,
      ),
    ).toBe(false);
    expect(
      (await consultar('coordenador', 'grupo=DTC&tipo=DTC_INSS&aba=conferidas')).itens.some(
        (item) => item.id === terceiro.id,
      ),
    ).toBe(true);
    const devolvida = await requisitar({
      metodo: 'POST',
      rota: `dtc/${terceiro.id}/devolver`,
      sessao: sessao('coordenador'),
      corpo: { revisao: conf.revisao, motivo: 'Devolução fictícia de teste da listagem' },
    });
    expect(devolvida.status, devolvida.corpo).toBe(200);
    const retorno = await consultar('analista2', 'grupo=DTC&tipo=DTC_INSS&aba=devolvidas');
    expect(retorno.itens.map((item) => item.id)).toContain(terceiro.id);
    expect((await consultar('analista2')).itens.some((item) => item.id === terceiro.id)).toBe(false);
    expect((await consultar('admin', 'grupo=DTC&aba=encaminhadas')).contagens.encaminhadas).toBe(0);
    const dof = await prepararDofConferida();
    const conferidas = await consultar('coordenador', 'grupo=DOF&aba=conferidas');
    // Fatia 11 (T169): sem `conferenciaDof`; quem conferiu e a elegibilidade vêm de `conferencia` e `emissao`.
    expect(conferidas.itens.find((item) => item.id === dof.documentoId)).toMatchObject({
      id: dof.documentoId,
      revisao: dof.revisao,
      conferencia: { peloAutor: false },
      emissao: { elegivel: expect.any(Boolean) },
    });
    expect(conferidas.itens.find((item) => item.id === dof.documentoId)).not.toHaveProperty('conferenciaDof');
    expect(
      (await consultar('coordenador2', 'grupo=DOF&aba=conferidas')).itens.some((item) => item.id === dof.documentoId),
    ).toBe(false);
    const devolverDof = await requisitar({
      metodo: 'POST',
      rota: `documentos/${dof.documentoId}/devolver-conferido`,
      sessao: sessao('coordenador'),
      corpo: { revisao: dof.revisao, motivo: 'Revisão fictícia para teste das abas' },
    });
    expect(devolverDof.status, devolverDof.corpo).toBe(201);
    const rascunhoResposta = await requisitar({
      metodo: 'GET',
      rota: `documentos/${dof.documentoId}`,
      sessao: sessao('analista'),
    });
    const rascunho = rascunhoDofSchema.parse(JSON.parse(rascunhoResposta.corpo));
    const encaminhar = await requisitar({
      metodo: 'POST',
      rota: `documentos/${dof.documentoId}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(encaminhar.status, encaminhar.corpo).toBe(201);
    expect(
      (await consultar('analista', 'grupo=DOF&aba=encaminhadas')).itens.find((item) => item.id === dof.documentoId),
    ).toMatchObject({ somenteLeitura: false });
    expect(
      (await consultar('coordenador', 'grupo=DOF&aba=encaminhadas')).itens.find((item) => item.id === dof.documentoId),
    ).toMatchObject({ somenteLeitura: true });
    expect(
      (await consultar('coordenador2', 'grupo=DOF&aba=encaminhadas')).itens.some((item) => item.id === dof.documentoId),
    ).toBe(false);
    expect(
      (await consultar('analista', 'grupo=DOF&aba=rascunhos')).itens.some((item) => item.id === dof.documentoId),
    ).toBe(false);
    const excluir = await requisitar({
      metodo: 'POST',
      rota: `admin/documentos/${dof.documentoId}/excluir`,
      sessao: sessao('admin'),
      corpo: {
        revisao: rascunhoDofSchema.parse(JSON.parse(encaminhar.corpo)).revisao,
        motivo: 'Exclusão de documento inteiramente fictício',
        confirmacao: `EXCLUIR DOCUMENTO ${dof.documentoId}`,
      },
    });
    expect(excluir.status, excluir.corpo).toBe(200);
    expect(
      (await consultar('admin', 'grupo=DOF&aba=encaminhadas')).itens.some((item) => item.id === dof.documentoId),
    ).toBe(false);
    for (const parametros of [
      'grupo=DOF&tipo=DTC_INSS',
      'grupo=DTC&limite=51',
      'grupo=DOF&pagina=0',
      'grupo=DTC&ordem=nome;DROP',
      'grupo=DOF&aba=emitidas',
    ]) {
      expect(
        (await requisitar({ metodo: 'GET', rota: `documentos/lista?${parametros}`, sessao: sessao('admin') })).status,
      ).toBe(400);
    }
    expect((await requisitar({ metodo: 'GET', rota: 'documentos/lista?grupo=DOF' })).status).toBe(401);
    for (const [antiga, nova] of [
      ['rascunhos', 'rascunhos'],
      ['dofs-conferidas', 'conferidas'],
      ['todos-os-encaminhados', 'encaminhadas'],
      ['retornos-para-ajustes', 'devolvidas'],
    ]) {
      const redirecionada = await requisitar({ metodo: 'GET', rota: antiga, web: true });
      expect(redirecionada.status).toBe(302);
      expect(redirecionada.headers.location).toBe(`/#/dofs/${nova}`);
    }
  });

  it('consulta ficha e documentos por pessoa com contagens totais, paginação e visibilidade vigente', async () => {
    const fonte = await criarFonte('Pessoa da ficha fictícia');
    await banco().query(
      `
      INSERT INTO nucleo.matricula (matricula, pessoa_id) SELECT 'FICHA-' || n, $1 FROM generate_series(1, 51) n
    `,
      [fonte.pessoaId],
    );
    await banco().query(
      `
      INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao, cargo_codigo, cargo_descricao)
      SELECT 'FICHA-' || n, 1, $1, 'ATIVO', 'Regime fictício', '1990-01-01', 'C1', 'Cargo fictício'
      FROM generate_series(1, 51) n
    `,
      [fonte.pessoaId],
    );
    for (const quem of ['analista', 'coordenador', 'admin']) {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: `servidores/${fonte.pessoaId}/ficha`,
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      const ficha = fichaServidorSchema.parse(JSON.parse(resposta.corpo));
      expect(ficha).toMatchObject({ totalVinculos: 52, totalHistoricoFuncional: 0 });
      expect(ficha.matriculas.flatMap((m) => m.vinculos)).toHaveLength(52);
    }
    const criar = async (quem: string) => {
      const resposta = await requisitar({
        metodo: 'POST',
        rota: 'dtc',
        sessao: sessao(quem),
        corpo: corpoDtc('DTC_IPAM', fonte, 1),
      });
      expect(resposta.status, resposta.corpo).toBe(201);
      return documentoDtcSchema.parse(JSON.parse(resposta.corpo));
    };
    const rascunho = await criar('analista2');
    const propria = await criar('analista');
    const terceira = await criar('analista2');
    await conferir(propria.id);
    await conferir(terceira.id);
    const emitida = await criar('analista2');
    await conferir(emitida.id);
    // A aprovação pode já ter sido registrada por um caso anterior desta suíte.
    if (!(await consultarModeloVigente(banco(), 'DTC_IPAM')).aprovacaoExistente) {
      await registrarAprovacaoModelo(banco(), {
        tipo: 'DTC_IPAM',
        aprovadoPor: 'Responsável fictício',
        referenciaDecisao: 'Ficha fictícia',
      });
    }
    const emissao = await emitirDtc(emitida.id);
    expect(emissao.status, emissao.corpo).toBe(200);
    const consultar = async (quem: string, query = '') => {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: `servidores/${fonte.pessoaId}/documentos${query}`,
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      return documentosServidorSchema.parse(JSON.parse(resposta.corpo));
    };
    const analista = await consultar('analista');
    expect(analista.itens.map((item) => item.id).sort()).toEqual([rascunho.id, propria.id].sort());
    // Fatia 5 (revisão): a ficha lista o rascunho de outro analista, mas a lista dele não o mostra a esta sessão;
    // `abrivel` segue a visibilidade de GET /documentos/lista, para a ficha não oferecer o que a lista não abre.
    const abriveis = (pagina: { itens: Array<{ id: string; abrivel: boolean }> }) =>
      Object.fromEntries(pagina.itens.map((item) => [item.id, item.abrivel]));
    expect(abriveis(analista)).toEqual({ [rascunho.id]: false, [propria.id]: true });
    const listaAnalista = listaDocumentosSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'GET',
            rota: 'documentos/lista?grupo=DTC&aba=rascunhos&limite=50',
            sessao: sessao('analista'),
          })
        ).corpo,
      ),
    );
    expect(listaAnalista.itens.some((item) => item.id === rascunho.id)).toBe(false);
    expect(analista.itens.every((item) => item.falhaPdf === null)).toBe(true);
    for (const quem of ['coordenador', 'admin']) {
      const pagina = await consultar(quem);
      expect(pagina.itens).toHaveLength(4);
      expect(pagina.itens.find((item) => item.id === emitida.id)).toMatchObject({
        situacao: 'emitido',
        emissaoId: JSON.parse(emissao.corpo).emissaoId,
        abrivel: true,
        falhaPdf: null,
      });
      expect(pagina.itens.every((item) => item.abrivel)).toBe(true);
      const vistos: string[] = [];
      let cursor: string | null = null;
      do {
        const parte = await consultar(quem, `?limite=1${cursor ? `&cursor=${cursor}` : ''}`);
        expect(parte.itens).toHaveLength(1);
        vistos.push(parte.itens[0].id);
        cursor = parte.proximoCursor;
      } while (cursor);
      expect(new Set(vistos).size).toBe(4);
    }
    // Fatia 5 (revisão; caso-limite "PDF que falhou"): a falha do PDF aparece já na linha da ficha.
    const emissaoId = String(JSON.parse(emissao.corpo).emissaoId);
    const original = (
      await banco().query<{ status: string; tentativas: number; erro_sanitizado: string | null }>(
        'SELECT status, tentativas, erro_sanitizado FROM documentos.job_pdf WHERE emissao_id = $1',
        [emissaoId],
      )
    ).rows[0];
    const falhaDaLinha = async () =>
      (await consultar('coordenador')).itens.find((item) => item.id === emitida.id)?.falhaPdf;
    await banco().query(
      "UPDATE documentos.job_pdf SET status = 'falhou', tentativas = 1, erro_sanitizado = 'Erro fictício.' WHERE emissao_id = $1",
      [emissaoId],
    );
    expect(await falhaDaLinha()).toBe('nova_tentativa');
    await banco().query('UPDATE documentos.job_pdf SET tentativas = 5 WHERE emissao_id = $1', [emissaoId]);
    expect(await falhaDaLinha()).toBe('persistente');
    await banco().query(
      'UPDATE documentos.job_pdf SET status = $2, tentativas = $3, erro_sanitizado = $4 WHERE emissao_id = $1',
      [emissaoId, original.status, original.tentativas, original.erro_sanitizado],
    );
    const outra = await criarFonte('Outra pessoa da ficha fictícia');
    const vazio = await requisitar({
      metodo: 'GET',
      rota: `servidores/${outra.pessoaId}/documentos`,
      sessao: sessao('admin'),
    });
    expect(documentosServidorSchema.parse(JSON.parse(vazio.corpo)).itens).toEqual([]);
    for (const sufixo of ['ficha', 'documentos']) {
      expect((await requisitar({ metodo: 'GET', rota: `servidores/${fonte.pessoaId}/${sufixo}` })).status).toBe(401);
      expect(
        (await requisitar({ metodo: 'GET', rota: `servidores/invalido/${sufixo}`, sessao: sessao('admin') })).status,
      ).toBe(400);
      expect(
        (await requisitar({ metodo: 'GET', rota: `servidores/${randomUUID()}/${sufixo}`, sessao: sessao('admin') }))
          .status,
      ).toBe(404);
    }
    expect(
      (
        await requisitar({
          metodo: 'GET',
          rota: `servidores/${fonte.pessoaId}/documentos?limite=51`,
          sessao: sessao('admin'),
        })
      ).status,
    ).toBe(400);
    expect(await auditorias('ficha_servidor_consultada', fonte.pessoaId)).toBe(3);
    expect(await auditorias('documentos_servidor_consultados', fonte.pessoaId)).toBeGreaterThan(0);
    const cancelado = await requisitar({
      metodo: 'POST',
      rota: `documentos/${emitida.id}/cancelar`,
      sessao: sessao('admin'),
      corpo: { motivo: 'Cancelamento da ficha fictícia', confirmar: true },
    });
    expect(cancelado.status, cancelado.corpo).toBe(200);
    expect((await consultar('admin')).itens.find((item) => item.id === emitida.id)?.situacao).toBe('cancelado');
    expect((await consultar('analista')).itens.some((item) => item.id === emitida.id)).toBe(false);
    const dof = await prepararDofConferida();
    const pessoaDof = await banco().query<{ pessoa_id: string }>(
      'SELECT pessoa_id FROM documentos.documento WHERE id = $1',
      [dof.documentoId],
    );
    for (const quem of ['analista', 'coordenador', 'coordenador2', 'admin']) {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: `servidores/${pessoaDof.rows[0].pessoa_id}/documentos`,
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      const documentos = documentosServidorSchema.parse(JSON.parse(resposta.corpo));
      expect(documentos.itens.map((item) => item.id)).toEqual(quem === 'coordenador2' ? [] : [dof.documentoId]);
    }
  });

  // Fatia 5 (T092; contracts/dtc-encaminhamento-e-devolucao.md §1; FR-021; US4 cena 4).
  it('mostra o motivo da última devolução da DTC só aos participantes, com auditoria de cada leitura', async () => {
    const criado = await criarDtc('DTC_IPAM', 'Pessoa DTC Motivo Devolução Fictícia', 1, 'analista');
    const rota = `dtc/${criado.id}/ultima-devolucao`;
    const ler = (quem: string, destino = rota) => requisitar({ metodo: 'GET', rota: destino, sessao: sessao(quem) });
    const leituras = () => auditorias('devolucao_dtc_consultada', criado.id);

    const semDevolucao = await ler('analista');
    expect(semDevolucao.status, semDevolucao.corpo).toBe(200);
    expect(JSON.parse(semDevolucao.corpo)).toEqual({
      documentoId: criado.id,
      revisao: criado.revisao,
      devolucao: null,
    });
    expect(semDevolucao.headers['cache-control']).toContain('no-store');
    expect(await leituras()).toBe(1);

    // Devolução da DTC conferida pelo coordenador (origem "conferida").
    const motivoConferida = 'Ajuste fictício: rever o período de 1981.';
    const conferida = await conferir(criado.id, 'coordenador');
    const devolvida = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/devolver`,
      sessao: sessao('coordenador'),
      corpo: { revisao: conferida.revisao, motivo: motivoConferida },
    });
    expect(devolvida.status, devolvida.corpo).toBe(200);
    const revisaoDevolvida = resultadoTransicaoDtcSchema.parse(JSON.parse(devolvida.corpo)).revisao;
    for (const quem of ['analista', 'coordenador']) {
      const resposta = await ler(quem);
      expect(resposta.status, `${quem}: ${resposta.corpo}`).toBe(200);
      const corpo = JSON.parse(resposta.corpo) as {
        documentoId: string;
        revisao: number;
        devolucao: Record<string, unknown> | null;
      };
      expect(corpo).toMatchObject({ documentoId: criado.id, revisao: revisaoDevolvida });
      expect(corpo.devolucao).toEqual({
        devolvidoPorNome: 'Operador sintético coordenador',
        devolvidoEm: expect.any(String),
        origem: 'conferida',
        motivo: motivoConferida,
      });
      expect(new Date(String(corpo.devolucao?.devolvidoEm)).toISOString()).toBe(corpo.devolucao?.devolvidoEm);
    }
    expect(await leituras()).toBe(3);

    // Quem vê o documento mas não participa: 403 com a frase do contrato; o admin não é participante (P4).
    for (const quem of ['analista2', 'coordenador2', 'admin']) {
      expect((await requisitar({ metodo: 'GET', rota: `dtc/${criado.id}`, sessao: sessao(quem) })).status, quem).toBe(
        200,
      );
      const recusada = await ler(quem);
      expect(recusada.status, `${quem}: ${recusada.corpo}`).toBe(403);
      expect(JSON.parse(recusada.corpo).detail).toBe('Só quem participa do documento vê o motivo da devolução.');
      expect(recusada.corpo).not.toContain(motivoConferida);
    }
    expect(await leituras()).toBe(3);

    // Fora do escopo: inexistente e DTC conferida de outro autor, que o outro analista não vê (404).
    const inexistente = await ler('analista', `dtc/${randomUUID()}/ultima-devolucao`);
    expect(inexistente.status, inexistente.corpo).toBe(404);
    expect((await ler('analista', 'dtc/invalido/ultima-devolucao')).status).toBe(400);
    expect((await requisitar({ metodo: 'GET', rota })).status).toBe(401);
    const alheia = await criarDtc('DTC_IPAM', 'Pessoa DTC Conferida Alheia Fictícia', 1, 'analista');
    await conferir(alheia.id, 'coordenador');
    expect((await ler('analista2', `dtc/${alheia.id}/ultima-devolucao`)).status).toBe(404);

    // Devolução do encaminhamento pelo destinatário (origem "encaminhada"): passa a ser a última.
    const motivoEncaminhada = 'Ajuste fictício do encaminhamento: anexar a certidão.';
    const encaminhada = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: revisaoDevolvida, destinatarioId: idUsuario('coordenador2') },
    });
    expect(encaminhada.status, encaminhada.corpo).toBe(200);
    const revisaoEncaminhada = documentoDtcSchema.parse(JSON.parse(encaminhada.corpo)).revisao;
    const devolvidaEncaminhamento = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/devolver-encaminhamento`,
      sessao: sessao('coordenador2'),
      corpo: { revisao: revisaoEncaminhada, motivo: motivoEncaminhada },
    });
    expect(devolvidaEncaminhamento.status, devolvidaEncaminhamento.corpo).toBe(200);
    // O destinatário que devolveu passa a participar; o coordenador da primeira devolução continua participante.
    for (const quem of ['analista', 'coordenador2', 'coordenador']) {
      const resposta = await ler(quem);
      expect(resposta.status, `${quem}: ${resposta.corpo}`).toBe(200);
      expect(JSON.parse(resposta.corpo).devolucao).toMatchObject({
        devolvidoPorNome: 'Operador sintético coordenador2',
        origem: 'encaminhada',
        motivo: motivoEncaminhada,
      });
    }
    expect((await ler('analista2')).status).toBe(403);

    // A lista não decifra o motivo: a aba Devolvidas traz só quem e quando.
    const lista = await requisitar({
      metodo: 'GET',
      rota: 'documentos/lista?grupo=DTC&aba=devolvidas',
      sessao: sessao('analista'),
    });
    expect(lista.status, lista.corpo).toBe(200);
    const itemLista = listaDocumentosSchema.parse(JSON.parse(lista.corpo)).itens.find((item) => item.id === criado.id);
    expect(itemLista?.devolucao).toEqual({
      devolvidoPorNome: 'Operador sintético coordenador2',
      devolvidoEm: expect.any(String),
    });
    expect(lista.corpo).not.toContain(motivoEncaminhada);
    expect(lista.corpo).not.toContain(motivoConferida);
    // GET /dtc traz os mesmos campos por item (contracts/listas-documentos.md §2), sem o motivo.
    const paginaDtc = await requisitar({ metodo: 'GET', rota: 'dtc?estado=rascunho', sessao: sessao('analista') });
    expect(paginaDtc.status, paginaDtc.corpo).toBe(200);
    const itemDtc = (JSON.parse(paginaDtc.corpo) as { itens: Array<Record<string, unknown>> }).itens.find(
      (item) => item.id === criado.id,
    );
    expect(itemDtc).toMatchObject({
      devolucao: { devolvidoPorNome: 'Operador sintético coordenador2' },
      encaminhamento: null,
      conferencia: null,
    });
    expect(itemDtc && 'emissao' in itemDtc).toBe(true);
    expect(paginaDtc.corpo).not.toContain(motivoEncaminhada);

    // Motivo corrompido: 409 com conflito auditado, sem expor o texto.
    const reencaminhada = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: {
        revisao: (await previa(criado.id, 'analista')).documento.revisao,
        destinatarioId: idUsuario('coordenador'),
      },
    });
    expect(reencaminhada.status, reencaminhada.corpo).toBe(200);
    await banco().query('BEGIN');
    try {
      await banco().query(
        `
        UPDATE documentos.encaminhamento_dof SET recolhido_por = $1, recolhido_em = now(), motivo_cifrado = $2
        WHERE documento_id = $3 AND recolhido_em IS NULL
      `,
        [idUsuario('coordenador'), Buffer.from('cifra sintética inválida'), criado.id],
      );
      await banco().query('UPDATE documentos.documento SET revisao = revisao + 1 WHERE id = $1', [criado.id]);
      await banco().query('COMMIT');
    } catch (erro) {
      await banco().query('ROLLBACK');
      throw erro;
    }
    const corrompida = await ler('analista');
    expect(corrompida.status, corrompida.corpo).toBe(409);
    expect(JSON.parse(corrompida.corpo).detail).toBe('Não foi possível ler o motivo registrado.');
    expect(await auditorias('devolucao_motivo_invalido', criado.id)).toBe(1);

    // Cada leitura gravou uma linha com a pessoa do documento e o documento como entidade, sem o motivo.
    const linhas = await banco().query<{ pessoa_id: string; entidade: string }>(
      `
      SELECT pessoa_id, entidade FROM seguranca.auditoria WHERE acao = 'devolucao_dtc_consultada' AND entidade_id = $1
    `,
      [criado.id],
    );
    expect(linhas.rows).toHaveLength(6);
    expect(linhas.rows.every((linha) => linha.pessoa_id === criado.pessoaId && linha.entidade === 'documento')).toBe(
      true,
    );
    const todas = await banco().query('SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1', [
      criado.id,
    ]);
    expect(JSON.stringify(todas.rows)).not.toContain(motivoConferida);
    expect(JSON.stringify(todas.rows)).not.toContain(motivoEncaminhada);
  });
});
