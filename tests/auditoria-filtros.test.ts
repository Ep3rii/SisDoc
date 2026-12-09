// Fatia 9 (T139; contracts/auditoria.md §1-§3; research.md R9; FR-029; US8 cena 2): auditoria filtrada no servidor,
// com frase, nome e matrícula do usuário, alvo legível e exportação em CSV, num cluster descartável com dados fictícios.
import {
  FRASES_AUDITORIA,
  paginaAuditoriaSchema,
  previaDtcSchema,
  documentoDtcSchema,
  situacaoEmissaoSchema,
  type SituacaoEmissao,
} from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registrarAprovacaoModelo } from '../apps/api/dist/setup/aprovacao-modelo.js';
import { codigosAuditoriaDoFonte } from './apoio/codigos-auditoria';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { inserirFonteSintetica } from './apoio/fonte-sintetica.js';
import { iniciarServicoDescartavel, type ServicoDescartavel, type SessaoTeste } from './apoio/servico-descartavel';

type Chave = 'analista' | 'coordenador' | 'admin' | 'formula';
const SEM_PERIODO = 'Informe um período de até 92 dias ou filtre por usuário, matrícula ou documento.';

/** Data de hoje (aaaa-mm-dd) no fuso de São Paulo. */
const hoje = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

describe('todo código de auditoria do código-fonte tem frase (contracts/auditoria.md §3)', () => {
  it('lê os códigos gravados em apps/api/src e acha uma frase para cada um', () => {
    const { codigos, naoResolvidos } = codigosAuditoriaDoFonte(process.cwd());
    expect(naoResolvidos).toEqual([]);
    expect(codigos.size).toBeGreaterThanOrEqual(100);
    for (const conhecido of [
      'login',
      'dof_conferida',
      'dtc_emitida',
      'documento_excluido_fisicamente',
      'emissao_dof_direta_com_pendencias',
      'historico_geral_consultado',
      'auditoria_exportada',
      'troca_senha_falhou',
    ])
      expect(codigos, conhecido).toContain(conhecido);
    const semFrase = [...codigos].filter((codigo) => !Object.hasOwn(FRASES_AUDITORIA, codigo));
    expect(semFrase).toEqual([]);
  });
});

describe('auditoria filtrada no servidor e exportação em CSV (fatia 9)', () => {
  let servico: ServicoDescartavel | undefined;
  const usuarios = new Map<Chave, { id: string; sessao: SessaoTeste }>();
  let marcadorId = '';
  let emitida: SituacaoEmissao;
  const pessoas: Array<{ pessoaId: string; vinculoId: string; matricula: string }> = [];
  const api = () => {
    if (!servico) throw new Error('Serviço descartável indisponível.');
    return servico;
  };
  const sessao = (chave: Chave) => usuarios.get(chave)!.sessao;
  const matriculaDe = (chave: Chave) => `AUDITORIAFILTROS-${chave.toUpperCase()}`;

  async function consultar(quem: Chave, parametros: Record<string, string>) {
    return api().requisitar({
      metodo: 'GET',
      rota: `admin/auditoria?${new URLSearchParams(parametros).toString()}`,
      sessao: sessao(quem),
    });
  }
  async function pagina(parametros: Record<string, string>) {
    const resposta = await consultar('admin', parametros);
    expect(resposta.status, resposta.corpo).toBe(200);
    const corpo = JSON.parse(resposta.corpo) as { itens: Array<Record<string, unknown>> };
    for (const item of corpo.itens) {
      expect(Object.keys(item)).not.toContain('detalhes');
      expect(Object.keys(item)).not.toContain('ip');
    }
    return paginaAuditoriaSchema.parse(corpo);
  }
  async function exportar(quem: Chave, parametros: Record<string, string>) {
    return api().requisitar({
      metodo: 'GET',
      rota: `admin/auditoria/exportacao?${new URLSearchParams(parametros).toString()}`,
      sessao: sessao(quem),
    });
  }

  // A API roda neste processo: o pg 8 avisa (DeprecationWarning) quando um mesmo cliente recebe consultas simultâneas,
  // uso que deixa de funcionar no pg@9. Os rótulos dos alvos da auditoria rodam na transação, uma consulta por vez.
  const avisosPg: string[] = [];
  const ouvirAviso = (aviso: Error) => {
    if (aviso.name === 'DeprecationWarning' && /pg@9/.test(aviso.message)) avisosPg.push(aviso.message);
  };

  beforeAll(async () => {
    process.on('warning', ouvirAviso);
    servico = await iniciarServicoDescartavel('auditoriafiltros');
    // Eventos antigos, gravados antes de tudo (o id cresce com o tempo, como na Produção): limites do dia em São Paulo
    // (UTC-3) e um lote de 10.001 eventos para o limite da exportação.
    marcadorId = randomUUID();
    await servico.banco.query(
      `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
      VALUES ($1, 'MARCADOR-FICTICIO', 'Operador marcador fictício', 'x', 'analista', false)`,
      [marcadorId],
    );
    await servico.banco.query(
      `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, ip, detalhes, em) VALUES
      ($1, 'logout', 'autenticacao', '10.9.8.7', '{"segredo":"Detalhe fictício que nunca sai"}', '2024-01-16T02:59:59Z'),
      ($1, 'logout', 'autenticacao', '10.9.8.7', '{}', '2024-01-16T03:00:00Z')`,
      [marcadorId],
    );
    await servico.banco.query(
      `INSERT INTO seguranca.auditoria (usuario_id, acao, entidade, em)
      SELECT $1, 'login', 'autenticacao', '2024-02-20T12:00:00Z'::timestamptz + (n || ' milliseconds')::interval
      FROM generate_series(1, 10001) AS n`,
      [marcadorId],
    );

    for (const [chave, papel] of [
      ['analista', 'analista'],
      ['coordenador', 'coordenador'],
      ['admin', 'admin'],
      ['formula', 'analista'],
    ] as const) {
      usuarios.set(chave, await servico.criarUsuario(chave, papel));
    }
    // Nomes que começam como fórmula de planilha: o CSV os escapa.
    await servico.banco.query("UPDATE seguranca.usuario SET nome = '=SOMA(1;2) fictícia' WHERE id = $1", [
      usuarios.get('formula')!.id,
    ]);
    await registrarAprovacaoModelo(servico.banco, {
      tipo: 'DTC_IPAM',
      aprovadoPor: 'Aprovador fictício',
      referenciaDecisao: 'Decisão sintética',
    });
    for (const [indice, matricula] of ['AUD1', 'AUD2'].entries()) {
      const fonte = await inserirFonteSintetica(servico.banco, servico.protetor, {
        nome: `Pessoa Auditoria ${indice + 1} Fictícia`,
        cpf: cpfSintetico(960000000 + indice),
        matricula,
      });
      pessoas.push(fonte);
    }
    // O coordenador cria e emite direto uma DTC IPAM da pessoa 1.
    const criada = await servico.requisitar({
      metodo: 'POST',
      rota: 'dtc',
      sessao: sessao('coordenador'),
      corpo: {
        tipo: 'DTC_IPAM',
        pessoaId: pessoas[0].pessoaId,
        vinculoId: pessoas[0].vinculoId,
        confirmacaoDados: true,
        periodos: [
          {
            inicio: '1980-01-01',
            fim: '1981-12-31',
            categoria: null,
            cargo: null,
            anos: [1980, 1981].map((ano) => ({
              ano,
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
          },
        ],
        cargos: [],
        processo: '1234/5678',
        confirmarInicioAjustado: false,
        inss: null,
      },
    });
    expect(criada.status, criada.corpo).toBe(201);
    const documento = documentoDtcSchema.parse(JSON.parse(criada.corpo));
    const previa = previaDtcSchema.parse(
      JSON.parse(
        (
          await servico.requisitar({
            metodo: 'GET',
            rota: `dtc/${documento.id}/previa`,
            sessao: sessao('coordenador'),
          })
        ).corpo,
      ),
    );
    const resposta = await servico.requisitar({
      metodo: 'POST',
      rota: `dtc/${documento.id}/emitir`,
      sessao: sessao('coordenador'),
      chave: randomUUID(),
      corpo: { revisao: previa.documento.revisao, provaFonte: previa.fonte.provaFonte, revisaoConfirmada: true },
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    // O analista abre a ficha da pessoa 2.
    const ficha = await servico.requisitar({
      metodo: 'GET',
      rota: `servidores/${pessoas[1].pessoaId}/ficha`,
      sessao: sessao('analista'),
    });
    expect(ficha.status, ficha.corpo).toBe(200);
  }, 600000);

  afterAll(async () => {
    process.off('warning', ouvirAviso);
    if (servico) await servico.encerrar();
  });

  it('sem filtros, o comportamento atual continua: cursor e limite (tests/fundacao.test.ts)', async () => {
    const primeira = await pagina({ limite: '2' });
    expect(primeira.itens).toHaveLength(2);
    expect(primeira.proximoCursor).not.toBeNull();
    const segunda = await pagina({ limite: '2', cursor: primeira.proximoCursor! });
    expect(segunda.itens.some((item) => primeira.itens.some((anterior) => anterior.id === item.id))).toBe(false);
    expect(Number(segunda.itens[0].id)).toBeLessThan(Number(primeira.itens[1].id));
  });

  it('filtra pelo usuário (matrícula do operador) e mostra frase, nome e matrícula', async () => {
    const resultado = await pagina({ usuario: matriculaDe('coordenador').toLowerCase(), limite: '50' });
    expect(resultado.itens.length).toBeGreaterThan(2);
    const coordenador = usuarios.get('coordenador')!.id;
    expect(
      resultado.itens.every(
        (item) =>
          item.usuarioId === coordenador &&
          item.usuarioNome === 'Operador sintético coordenador' &&
          item.usuarioMatricula === matriculaDe('coordenador'),
      ),
    ).toBe(true);
    const emissao = resultado.itens.find((item) => item.acao === 'dtc_emitida');
    expect(emissao, JSON.stringify(resultado.itens.map((item) => item.acao))).toBeDefined();
    expect(emissao!.frase).toBe(`Emitiu a DTC IPAM ${emitida.numero}`);
    expect(emissao!.alvo).toEqual({ tipo: 'documento', rotulo: `DTC IPAM ${emitida.numero}` });
    // A máscara atual de entidadeId continua: só o alvo administrativo (usuário) aparece.
    expect(emissao!.entidadeId).toBeNull();
    const login = resultado.itens.find((item) => item.acao === 'login');
    expect(login).toMatchObject({ frase: 'Entrou no sistema', alvo: null });
    expect((await pagina({ usuario: 'INEXISTENTE-FICTICIO' })).itens).toEqual([]);
  });

  it('filtra pela matrícula do servidor e pelo documento (UUID e número)', async () => {
    const daPessoa2 = await pagina({ matricula: 'AUD2' });
    expect(daPessoa2.itens.map((item) => item.acao)).toContain('ficha_servidor_consultada');
    const ficha = daPessoa2.itens.find((item) => item.acao === 'ficha_servidor_consultada')!;
    expect(ficha).toMatchObject({
      usuarioNome: 'Operador sintético analista',
      alvo: { tipo: 'pessoa', rotulo: 'matrícula AUD2-1' },
      frase: 'Abriu a ficha do servidor (matrícula AUD2-1)',
    });
    expect(daPessoa2.itens.some((item) => item.acao === 'dtc_emitida')).toBe(false);
    const porUuid = await pagina({ documento: emitida.documentoId });
    const acoes = porUuid.itens.map((item) => item.acao);
    expect(acoes).toEqual(expect.arrayContaining(['dtc_criada', 'previa_dtc_aberta', 'dtc_emitida']));
    expect(acoes).not.toContain('ficha_servidor_consultada');
    for (const forma of [emitida.numero, emitida.numero.replace('N° ', '')]) {
      const porNumero = await pagina({ documento: forma });
      expect(
        porNumero.itens.map((item) => item.id),
        forma,
      ).toEqual(porUuid.itens.map((item) => item.id));
    }
    // Documento e usuário juntos (US8 cena 2).
    const juntos = await pagina({ documento: emitida.numero, usuario: matriculaDe('coordenador') });
    expect(juntos.itens.length).toBe(porUuid.itens.length);
    expect((await pagina({ documento: emitida.numero, usuario: matriculaDe('analista') })).itens).toEqual([]);
    expect((await pagina({ documento: randomUUID() })).itens).toEqual([]);
  });

  it('filtra o período em dias inteiros de São Paulo e a ação; período longo sem outro filtro → 400', async () => {
    const dia16 = await pagina({ de: '2024-01-16', ate: '2024-01-16', acao: 'logout' });
    expect(dia16.itens).toHaveLength(1);
    expect(dia16.itens[0]).toMatchObject({
      em: '2024-01-16T03:00:00.000Z',
      usuarioNome: 'Operador marcador fictício',
      frase: 'Saiu do sistema',
    });
    const dia15 = await pagina({ de: '2024-01-15', ate: '2024-01-15', acao: 'logout' });
    expect(dia15.itens.map((item) => item.em)).toEqual(['2024-01-16T02:59:59.000Z']);
    const hojeLogin = await pagina({ de: hoje(), ate: hoje(), acao: 'login', limite: '50' });
    expect(hojeLogin.itens.length).toBe(4);
    expect(hojeLogin.itens.every((item) => item.acao === 'login')).toBe(true);
    const lote = await pagina({ de: '2024-02-20', ate: '2024-02-20', limite: '50' });
    expect(lote.itens).toHaveLength(50);
    expect(lote.proximoCursor).not.toBeNull();
    const seguinte = await pagina({ de: '2024-02-20', ate: '2024-02-20', limite: '50', cursor: lote.proximoCursor! });
    expect(Number(seguinte.itens[0].id)).toBeLessThan(Number(lote.itens[49].id));
    for (const parametros of <Array<Record<string, string>>>[
      { de: '2024-01-01', ate: '2024-04-02', acao: 'login' },
      { acao: 'login' },
      { de: '2024-01-01' },
    ]) {
      const recusada = await consultar('admin', parametros);
      expect(recusada.status, JSON.stringify(parametros)).toBe(400);
      expect(JSON.parse(recusada.corpo).detail).toBe(SEM_PERIODO);
    }
    // Com usuário, o período pode ser longo (índice auditoria_usuario_data).
    expect(
      (await pagina({ usuario: 'MARCADOR-FICTICIO', de: '2024-01-01', ate: '2024-12-31', acao: 'logout' })).itens,
    ).toHaveLength(2);
  });

  it('a consulta é auditada só com os nomes dos filtros; não-admin recebe 403', async () => {
    await pagina({ documento: emitida.numero, usuario: matriculaDe('coordenador') });
    const ultima = await api().banco.query<{ acao: string; detalhes: Record<string, unknown> }>(
      'SELECT acao, detalhes FROM seguranca.auditoria ORDER BY id DESC LIMIT 1',
    );
    expect(ultima.rows[0]).toMatchObject({
      acao: 'auditoria_consultada',
      detalhes: { filtros: ['usuario', 'documento'] },
    });
    expect(JSON.stringify(ultima.rows[0])).not.toContain(emitida.numero);
    for (const quem of ['analista', 'coordenador'] as const) {
      expect((await consultar(quem, { usuario: matriculaDe('admin') })).status).toBe(403);
      expect((await exportar(quem, { usuario: matriculaDe('admin') })).status).toBe(403);
    }
  });

  it('exporta CSV com cabeçalho, nome do arquivo, escape de fórmulas, limite de 10.000 linhas e auditoria', async () => {
    const resposta = await exportar('admin', { de: hoje(), ate: hoje() });
    expect(resposta.status, resposta.corpo).toBe(200);
    expect(resposta.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(resposta.headers['content-disposition']).toMatch(/^attachment; filename="auditoria-\d{8}-\d{6}\.csv"$/);
    const linhas = resposta.corpo.replace(/^﻿/, '').trimEnd().split('\r\n');
    expect(linhas[0]).toBe('Data;Usuário;Matrícula do usuário;Ação;Alvo');
    expect(linhas.length).toBeGreaterThan(5);
    expect(linhas.some((linha) => linha.includes(`Emitiu a DTC IPAM ${emitida.numero}`))).toBe(true);
    const formula = linhas.find((linha) => linha.includes('SOMA'));
    expect(formula).toContain('"\'=SOMA(1;2) fictícia"');
    for (const linha of linhas)
      for (const celula of linha.split(';')) expect(celula.replace(/^"/, ''), linha).not.toMatch(/^[=+\-@]/);
    expect(resposta.corpo).not.toContain('10.9.8.7');
    expect(resposta.corpo).not.toContain('Detalhe fictício');
    const auditada = await api().banco.query<{ acao: string; detalhes: Record<string, unknown> }>(
      "SELECT acao, detalhes FROM seguranca.auditoria WHERE acao = 'auditoria_exportada' ORDER BY id DESC LIMIT 1",
    );
    expect(auditada.rows[0]).toMatchObject({ detalhes: { filtros: ['periodo'], linhas: linhas.length - 1 } });

    const marcador = await exportar('admin', { usuario: 'MARCADOR-FICTICIO', de: '2024-01-15', ate: '2024-01-16' });
    expect(marcador.status, marcador.corpo).toBe(200);
    expect(marcador.corpo.replace(/^﻿/, '').trimEnd().split('\r\n').slice(1)).toEqual([
      '16/01/2024 00:00:00;Operador marcador fictício;MARCADOR-FICTICIO;Saiu do sistema;',
      '15/01/2024 23:59:59;Operador marcador fictício;MARCADOR-FICTICIO;Saiu do sistema;',
    ]);
    const grande = await exportar('admin', { de: '2024-02-20', ate: '2024-02-20' });
    expect(grande.status).toBe(400);
    expect(JSON.parse(grande.corpo).detail).toBe('Reduza o período: o limite é 10.000 linhas.');
    const semFiltro = await exportar('admin', {});
    expect(semFiltro.status).toBe(400);
    expect(JSON.parse(semFiltro.corpo).detail).toBe(SEM_PERIODO);
  });

  it('a consulta e a exportação com alvos não fazem consultas simultâneas no mesmo cliente do pg', async () => {
    const comAlvos = await pagina({ de: hoje(), ate: hoje() });
    expect(comAlvos.itens.some((item) => item.alvo !== null)).toBe(true);
    const csv = await exportar('admin', { de: hoje(), ate: hoje() });
    expect(csv.status, csv.corpo).toBe(200);
    // O aviso é emitido no próximo ciclo do event loop.
    await new Promise((resolve) => setImmediate(resolve));
    expect(avisosPg).toEqual([]);
  });
});
