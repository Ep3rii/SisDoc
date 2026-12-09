// Fatia 8 (T128, T129; contracts/pendencias.md §1-§3; US5 cenas 1 a 3; FR-003, FR-023, FR-024): pendências do Início,
// "Continuar de onde parei" e painel do admin, num cluster descartável com dados exclusivamente fictícios.
import {
  dadosFontePreviaDofSchema,
  documentoDtcSchema,
  OBSERVACAO_PADRAO_INSS,
  listaDocumentosSchema,
  painelAdminSchema,
  pendenciasSchema,
  preconferenciaDofSchema,
  rascunhoDofSchema,
  recentesSchema,
  type TipoDtc,
} from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registrarAprovacaoModelo } from '../apps/api/dist/setup/aprovacao-modelo.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { inserirFonteSintetica } from './apoio/fonte-sintetica.js';
import { iniciarServicoDescartavel, type ServicoDescartavel, type SessaoTeste } from './apoio/servico-descartavel';

type Chave = 'analista' | 'analista2' | 'coordenador' | 'coordenador2' | 'admin';

describe('pendências do Início, recentes e painel do admin (fatia 8)', () => {
  let servico: ServicoDescartavel | undefined;
  const usuarios = new Map<string, { id: string; sessao: SessaoTeste }>();
  let contador = 0;
  const api = () => {
    if (!servico) throw new Error('Serviço descartável indisponível.');
    return servico;
  };
  const sessao = (chave: Chave) => {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.sessao;
  };
  const idUsuario = (chave: Chave) => {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.id;
  };

  async function fonte(nome: string) {
    contador += 1;
    return inserirFonteSintetica(api().banco, api().protetor, {
      nome,
      cpf: cpfSintetico(940000000 + contador),
      matricula: `PEN${contador}`,
    });
  }

  /** Rascunho de DOF pelo autor (45 anos sem ocorrências), como em tests/encaminhamento-dof.test.ts. */
  async function criarDof(nome: string, autor: Chave) {
    const { pessoaId, vinculoId } = await fonte(nome);
    const resposta = await api().requisitar({
      metodo: 'POST',
      rota: 'documentos',
      sessao: sessao(autor),
      corpo: {
        calculo: {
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
        },
        admissaoEsperada: '1980-01-01',
        processo: '1234/5678',
      },
    });
    expect(resposta.status, resposta.corpo).toBe(201);
    return rascunhoDofSchema.parse(JSON.parse(resposta.corpo));
  }

  /** Rascunho de DTC (IPAM por padrão) com um período, como em tests/dtc.test.ts (corpoDtc). */
  async function criarDtc(nome: string, autor: Chave, tipo: TipoDtc = 'DTC_IPAM') {
    const { pessoaId, vinculoId } = await fonte(nome);
    const resposta = await api().requisitar({
      metodo: 'POST',
      rota: 'dtc',
      sessao: sessao(autor),
      corpo: {
        tipo,
        pessoaId,
        vinculoId,
        confirmacaoDados: true,
        periodos: [
          {
            inicio: '1980-01-01',
            fim: '1984-12-31',
            categoria: tipo === 'DTC_INSS' ? 'efetivo' : null,
            cargo: tipo === 'DTC_INSS' ? 'Cargo fictício das pendências' : null,
            anos: Array.from({ length: 5 }, (_, posicao) => ({
              ano: 1980 + posicao,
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
        inss:
          tipo === 'DTC_INSS'
            ? {
                licencas: { possui: false, descricao: null },
                documentacao: { nomeacao: true, ctps: false, folha: false, frequencia: false, outros: null },
                observacao: OBSERVACAO_PADRAO_INSS,
              }
            : null,
      },
    });
    expect(resposta.status, resposta.corpo).toBe(201);
    return documentoDtcSchema.parse(JSON.parse(resposta.corpo));
  }

  async function encaminharDof(documento: { id: string; revisao: number }, autor: Chave, destinatario: Chave) {
    const resposta = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${documento.id}/encaminhar`,
      sessao: sessao(autor),
      corpo: { revisao: documento.revisao, destinatarioId: idUsuario(destinatario) },
    });
    expect(resposta.status, resposta.corpo).toBe(201);
    return rascunhoDofSchema.parse(JSON.parse(resposta.corpo));
  }

  /** DTC encaminhada ao coordenador e devolvida por ele: cai em Devolvidas do autor. */
  async function dtcDevolvida(nome: string, autor: Chave, coordenador: Chave) {
    const criada = await criarDtc(nome, autor);
    const enviada = await api().requisitar({
      metodo: 'POST',
      rota: `dtc/${criada.id}/encaminhar`,
      sessao: sessao(autor),
      corpo: { revisao: criada.revisao, destinatarioId: idUsuario(coordenador) },
    });
    expect(enviada.status, enviada.corpo).toBe(200);
    const devolvida = await api().requisitar({
      metodo: 'POST',
      rota: `dtc/${criada.id}/devolver-encaminhamento`,
      sessao: sessao(coordenador),
      corpo: {
        revisao: documentoDtcSchema.parse(JSON.parse(enviada.corpo)).revisao,
        motivo: 'Devolução sintética do encaminhamento',
      },
    });
    expect(devolvida.status, devolvida.corpo).toBe(200);
    return criada;
  }

  async function conferirPeloAutor(documento: { id: string; revisao: number }, autor: Chave) {
    const previa = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/${documento.id}/dados-previa`,
      sessao: sessao(autor),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const dadosFonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
    const relatorio = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/${documento.id}/preconferencia`,
      sessao: sessao(autor),
      provaFonte: dadosFonte.provaFonte,
    });
    expect(relatorio.status, relatorio.corpo).toBe(200);
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    const conferido = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${documento.id}/conferir`,
      sessao: sessao(autor),
      corpo: {
        revisao: documento.revisao,
        provaFonte: dadosFonte.provaFonte,
        provaRelatorio: pre.provaRelatorio,
        confirmar: true,
      },
    });
    expect(conferido.status, conferido.corpo).toBe(201);
  }

  async function pendencias(quem: Chave) {
    const resposta = await api().requisitar({ metodo: 'GET', rota: 'pendencias', sessao: sessao(quem) });
    expect(resposta.status, resposta.corpo).toBe(200);
    return pendenciasSchema.parse(JSON.parse(resposta.corpo));
  }

  async function lista(quem: Chave, grupo: 'DOF' | 'DTC', aba = 'rascunhos') {
    const resposta = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/lista?grupo=${grupo}&aba=${aba}`,
      sessao: sessao(quem),
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    return listaDocumentosSchema.parse(JSON.parse(resposta.corpo));
  }

  async function totalAuditoria(acao?: string): Promise<number> {
    const linhas = await api().banco.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM seguranca.auditoria${acao ? ' WHERE acao = $1' : ''}`,
      acao ? [acao] : [],
    );
    return linhas.rows[0].total;
  }

  const exclusaoAnterior = process.env.SISDOC_WORKER_EXCLUSAO;
  const documentos: Record<string, { id: string; revisao: number; pessoaId: string; vinculoId: string }> = {};

  beforeAll(async () => {
    // O ciclo de exclusões fica parado: o painel conta as solicitações pendentes, sem o worker concluí-las.
    process.env.SISDOC_WORKER_EXCLUSAO = 'desligado';
    servico = await iniciarServicoDescartavel('pendencias');
    for (const [chave, papel] of [
      ['analista', 'analista'],
      ['analista2', 'analista'],
      ['coordenador', 'coordenador'],
      ['coordenador2', 'coordenador'],
      ['admin', 'admin'],
    ] as const)
      usuarios.set(chave, await servico.criarUsuario(chave, papel));

    // Analista: 2 DOFs em rascunho, 2 DTCs devolvidas (US5 cena 1), 1 DOF encaminhada ao coordenador e 1 DOF conferida por ele.
    documentos.rascunho1 = await criarDof('Pessoa Rascunho Um Fictícia', 'analista');
    documentos.rascunho2 = await criarDof('Pessoa Rascunho Dois Fictícia', 'analista');
    documentos.dtcDevolvida1 = await dtcDevolvida('Pessoa DTC Devolvida Um Fictícia', 'analista', 'coordenador');
    documentos.dtcDevolvida2 = await dtcDevolvida('Pessoa DTC Devolvida Dois Fictícia', 'analista', 'coordenador');
    const paraEncaminhar = await criarDof('Pessoa DOF Encaminhada Fictícia', 'analista');
    documentos.encaminhada = {
      ...paraEncaminhar,
      revisao: (await encaminharDof(paraEncaminhar, 'analista', 'coordenador')).revisao,
    };
    documentos.conferida = await criarDof('Pessoa DOF Conferida Fictícia', 'analista');
    await conferirPeloAutor(documentos.conferida, 'analista');
    // Terceiros: rascunho do outro analista e do coordenador (que nunca contam como "meus" para o analista).
    documentos.alheio = await criarDof('Pessoa Rascunho Alheio Fictícia', 'analista2');
    documentos.doCoordenador = await criarDof('Pessoa Rascunho Coordenador Fictícia', 'coordenador');
  }, 600000);

  afterAll(async () => {
    if (servico) await servico.encerrar();
    if (exclusaoAnterior === undefined) delete process.env.SISDOC_WORKER_EXCLUSAO;
    else process.env.SISDOC_WORKER_EXCLUSAO = exclusaoAnterior;
  });

  it('conta as pendências do analista sem rascunhos de terceiros, consistente com a lista do próprio autor (US5 cena 1)', async () => {
    const dados = await pendencias('analista');
    expect(dados.meusRascunhos).toEqual({ DOF: 2, DTC: 0, unicoDocumentoId: null, tiposDtc: [] });
    expect(dados.devolvidasAMim).toEqual({ DOF: 0, DTC: 2, unicoDocumentoId: null, tiposDtc: ['DTC_IPAM'] });
    expect(dados.encaminhadasPorMim).toEqual({
      DOF: 1,
      DTC: 0,
      unicoDocumentoId: documentos.encaminhada.id,
      tiposDtc: [],
    });
    // O analista não recebe encaminhamentos (receber_encaminhamento só do coordenador).
    expect(dados.aguardandoMinhaConferencia).toBeNull();
    // Fatia 3 (B1): o analista emite o próprio documento conferido.
    expect(dados.prontasParaEmitir).toEqual({
      DOF: 1,
      DTC: 0,
      unicoDocumentoId: documentos.conferida.id,
      tiposDtc: [],
    });
    expect(dados.prontasComDadosAlterados).toEqual({ DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] });

    // Para o próprio autor analista, as contagens da lista (visibilidade) coincidem com os cartões.
    for (const grupo of ['DOF', 'DTC'] as const) {
      const contagens = (await lista('analista', grupo)).contagens;
      expect(contagens.rascunhos, grupo).toBe(dados.meusRascunhos![grupo]);
      expect(contagens.devolvidas, grupo).toBe(dados.devolvidasAMim![grupo]);
      expect(contagens.encaminhadas, grupo).toBe(dados.encaminhadasPorMim![grupo]);
      expect(contagens.conferidas, grupo).toBe(
        dados.prontasParaEmitir![grupo] + dados.prontasComDadosAlterados![grupo],
      );
    }
    const doOutro = await pendencias('analista2');
    expect(doOutro.meusRascunhos).toEqual({ DOF: 1, DTC: 0, unicoDocumentoId: documentos.alheio.id, tiposDtc: [] });
    expect(doOutro.devolvidasAMim).toEqual({ DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] });
    expect(doOutro.prontasParaEmitir).toEqual({ DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] });
  });

  it('mostra ao coordenador o que aguarda a conferência dele e só os próprios rascunhos como "meus" (US5 cena 2)', async () => {
    const dados = await pendencias('coordenador');
    expect(dados.aguardandoMinhaConferencia).toEqual({
      DOF: 1,
      DTC: 0,
      unicoDocumentoId: documentos.encaminhada.id,
      tiposDtc: [],
    });
    // A lista de Rascunhos do coordenador mostra os de todos (visibilidade), mas o cartão conta só os dele.
    expect((await lista('coordenador', 'DOF')).contagens.rascunhos).toBeGreaterThan(1);
    expect(dados.meusRascunhos).toEqual({
      DOF: 1,
      DTC: 0,
      unicoDocumentoId: documentos.doCoordenador.id,
      tiposDtc: [],
    });
    expect(dados.devolvidasAMim).toEqual({ DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] });
    expect(dados.encaminhadasPorMim).toEqual({ DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] });
    // A DOF conferida pelo próprio autor, sem encaminhamento, fica visível e emitível pelos coordenadores (R14).
    expect(dados.prontasParaEmitir).toEqual({
      DOF: 1,
      DTC: 0,
      unicoDocumentoId: documentos.conferida.id,
      tiposDtc: [],
    });
    const outro = await pendencias('coordenador2');
    expect(outro.aguardandoMinhaConferencia).toEqual({ DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] });
    expect(outro.meusRascunhos).toEqual({ DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] });
  });

  it('separa as conferidas com dados alterados e informa a aprovação do modelo por tipo (FR-018)', async () => {
    let dados = await pendencias('analista');
    expect(dados.modeloAprovado).toEqual({ DOF: false, DTC_IPAM: false, DTC_COMISSIONADO: false, DTC_INSS: false });
    await registrarAprovacaoModelo(api().banco, {
      tipo: 'DOF',
      aprovadoPor: 'Aprovador fictício das pendências',
      referenciaDecisao: 'Decisão sintética da fatia 8',
    });
    dados = await pendencias('analista');
    expect(dados.modeloAprovado).toEqual({ DOF: true, DTC_IPAM: false, DTC_COMISSIONADO: false, DTC_INSS: false });

    await api().banco.query('UPDATE nucleo.pessoa SET revisao_fonte = revisao_fonte + 1 WHERE id = $1', [
      documentos.conferida.pessoaId,
    ]);
    dados = await pendencias('analista');
    expect(dados.prontasParaEmitir).toEqual({ DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] });
    expect(dados.prontasComDadosAlterados).toEqual({
      DOF: 1,
      DTC: 0,
      unicoDocumentoId: documentos.conferida.id,
      tiposDtc: [],
    });
  });

  it('informa os tipos das DTCs contadas em cada cartão, sem repetir, para o aviso do modelo (FR-018)', async () => {
    // O aviso do modelo sem aprovação só pode citar os tipos que o cartão tem de fato (revisão da fatia 8, achado 3).
    await criarDtc('Pessoa DTC IPAM Um Fictícia', 'analista2', 'DTC_IPAM');
    await criarDtc('Pessoa DTC IPAM Dois Fictícia', 'analista2', 'DTC_IPAM');
    let dados = await pendencias('analista2');
    expect(dados.meusRascunhos).toEqual({ DOF: 1, DTC: 2, unicoDocumentoId: null, tiposDtc: ['DTC_IPAM'] });
    await criarDtc('Pessoa DTC INSS Fictícia', 'analista2', 'DTC_INSS');
    dados = await pendencias('analista2');
    expect(dados.meusRascunhos).toEqual({ DOF: 1, DTC: 3, unicoDocumentoId: null, tiposDtc: ['DTC_INSS', 'DTC_IPAM'] });
    // Os cartões sem DTC continuam sem tipos.
    expect(dados.devolvidasAMim).toEqual({ DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] });
  });

  it('devolve todas as filas nulas ao admin, não grava auditoria e exige sessão (P7)', async () => {
    const antes = await totalAuditoria();
    const dados = await pendencias('admin');
    expect(dados).toMatchObject({
      meusRascunhos: null,
      devolvidasAMim: null,
      encaminhadasPorMim: null,
      aguardandoMinhaConferencia: null,
      prontasParaEmitir: null,
      prontasComDadosAlterados: null,
    });
    await pendencias('analista');
    await pendencias('coordenador');
    expect(await totalAuditoria()).toBe(antes);
    const semSessao = await api().requisitar({ metodo: 'GET', rota: 'pendencias' });
    expect(semSessao.status).toBe(401);
    // Só números e identificadores: nenhum nome de pessoa ou de usuário na resposta.
    const corpo = (await api().requisitar({ metodo: 'GET', rota: 'pendencias', sessao: sessao('coordenador') })).corpo;
    expect(corpo).not.toMatch(/Fictícia|Operador sintético/);
  });

  it('resolve os recentes só com identificadores, descarta os sem acesso e audita cada pessoa resolvida (FR-024)', async () => {
    const rascunho = documentos.rascunho1;
    const dtc = documentos.dtcDevolvida1;
    const inexistente = randomUUID();
    const itens = [
      `s:${rascunho.pessoaId}:${rascunho.vinculoId}`,
      `d:${rascunho.id}`,
      `t:${dtc.id}`,
      `d:${documentos.alheio.id}`,
      `s:${inexistente}`,
    ];
    const antes = await totalAuditoria('recentes_consultados');
    const resposta = await api().requisitar({
      metodo: 'GET',
      rota: `recentes?${itens.map((item) => `item=${encodeURIComponent(item)}`).join('&')}`,
      sessao: sessao('analista'),
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    const dados = recentesSchema.parse(JSON.parse(resposta.corpo));
    expect(dados.itens.map((item) => item.item)).toEqual(itens.slice(0, 3));
    expect(dados.descartados).toEqual([`d:${documentos.alheio.id}`, `s:${inexistente}`]);
    expect(dados.itens[0]).toMatchObject({ situacao: null });
    expect(dados.itens[0].rotulo).toContain('Pessoa Rascunho Um Fictícia');
    expect(dados.itens[0].rotulo).toContain('vínculo 1');
    expect(dados.itens[1]).toMatchObject({ situacao: 'rascunhos' });
    expect(dados.itens[1].rotulo).toMatch(/^DOF · Pessoa Rascunho Um Fictícia/);
    expect(dados.itens[2]).toMatchObject({ situacao: 'devolvidas' });
    expect(dados.itens[2].rotulo).toMatch(/^DTC IPAM · Pessoa DTC Devolvida Um Fictícia/);
    // Nenhum CPF na resposta.
    // Sem hex nem hífen antes e depois: os dígitos finais de um UUID aleatório não contam como CPF.
    expect(resposta.corpo).not.toMatch(/(?<![0-9a-f-])\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?![0-9a-f-])/);
    // Uma linha por pessoa resolvida (o servidor e o rascunho são a mesma pessoa), com pessoa_id.
    const linhas = await api().banco.query<{ pessoa_id: string; usuario_id: string; entidade: string }>(
      "SELECT pessoa_id, usuario_id, entidade FROM seguranca.auditoria WHERE acao = 'recentes_consultados' ORDER BY id DESC LIMIT 2",
    );
    expect(await totalAuditoria('recentes_consultados')).toBe(antes + 2);
    expect(linhas.rows.map((linha) => linha.pessoa_id).sort()).toEqual([rascunho.pessoaId, dtc.pessoaId].sort());
    expect(linhas.rows.every((linha) => linha.usuario_id === idUsuario('analista'))).toBe(true);

    // Vínculo que não é da pessoa: descartado; tipo trocado (DTC pedida como DOF): descartado.
    const cruzado = await api().requisitar({
      metodo: 'GET',
      rota: `recentes?item=${encodeURIComponent(`s:${rascunho.pessoaId}:${dtc.vinculoId}`)}&item=${encodeURIComponent(`d:${dtc.id}`)}`,
      sessao: sessao('analista'),
    });
    expect(cruzado.status, cruzado.corpo).toBe(200);
    expect(recentesSchema.parse(JSON.parse(cruzado.corpo))).toEqual({
      itens: [],
      descartados: [`s:${rascunho.pessoaId}:${dtc.vinculoId}`, `d:${dtc.id}`],
    });

    // Até 5 itens, só no formato do contrato (nunca CPF, nome ou termo de busca); sem sessão, 401.
    const seis = Array.from({ length: 6 }, () => `item=s:${randomUUID()}`).join('&');
    expect(
      (await api().requisitar({ metodo: 'GET', rota: `recentes?${seis}`, sessao: sessao('analista') })).status,
    ).toBe(400);
    for (const invalido of [
      's:abc',
      `x:${randomUUID()}`,
      cpfSintetico(940000001),
      'Pessoa Fictícia',
      `d:${rascunho.id}:${rascunho.vinculoId}`,
    ]) {
      const recusado = await api().requisitar({
        metodo: 'GET',
        rota: `recentes?item=${encodeURIComponent(invalido)}`,
        sessao: sessao('analista'),
      });
      expect(recusado.status, invalido).toBe(400);
    }
    expect((await api().requisitar({ metodo: 'GET', rota: `recentes?item=d:${rascunho.id}` })).status).toBe(401);
    const vazio = await api().requisitar({ metodo: 'GET', rota: 'recentes', sessao: sessao('analista') });
    expect(vazio.status, vazio.corpo).toBe(200);
    expect(recentesSchema.parse(JSON.parse(vazio.corpo))).toEqual({ itens: [], descartados: [] });
  });

  it('mostra o painel do admin só com contagens e datas, sem auditoria, e recusa os demais perfis (US5 cena 3)', async () => {
    for (const quem of ['analista', 'coordenador'] as const) {
      expect((await api().requisitar({ metodo: 'GET', rota: 'admin/painel', sessao: sessao(quem) })).status, quem).toBe(
        403,
      );
    }
    expect((await api().requisitar({ metodo: 'GET', rota: 'admin/painel' })).status).toBe(401);
    const ler = async () => {
      const resposta = await api().requisitar({ metodo: 'GET', rota: 'admin/painel', sessao: sessao('admin') });
      expect(resposta.status, resposta.corpo).toBe(200);
      return { corpo: resposta.corpo, dados: painelAdminSchema.parse(JSON.parse(resposta.corpo)) };
    };
    const inicial = (await ler()).dados;
    expect(inicial.ultimaCarga).toBeNull();
    // A instalação descartável não configura o pull: a situação vem da configuração do serviço.
    expect(inicial.atualizacaoAutomatica).toEqual({ configurada: false, proximaEm: null, situacao: 'nao_configurada' });
    expect(inicial.usuariosBloqueados).toBe(0);
    expect(inicial.exclusoes).toEqual({ pendentes: 0, comFalha: 0 });

    // Duas cargas (a mais recente com 2 ocorrências), um usuário bloqueado e outro com bloqueio vencido.
    const antiga = randomUUID();
    const recente = randomUUID();
    await api().banco.query(
      `INSERT INTO importacao.carga (id, canal, modo, usuario_id, situacao, iniciada_em, concluida_em)
      VALUES ($1, 'arquivo', 'completa', $3, 'gravada', now() - interval '2 days', now() - interval '2 days'),
        ($2, 'api', 'incremental', NULL, 'falhou', now() - interval '1 hour', now() - interval '50 minutes')`,
      [antiga, recente, idUsuario('admin')],
    );
    await api().banco.query(
      `INSERT INTO importacao.carga_ocorrencia (carga_id, tabela, posicao, tipo, motivo)
      VALUES ($1, 'pessoa', 1, 'rejeitada', 'Motivo sintético 1'), ($1, 'vinculo', 2, 'divergente', 'Motivo sintético 2'),
        ($2, 'pessoa', 3, 'rejeitada', 'Motivo sintético 3')`,
      [recente, antiga],
    );
    await api().banco.query("UPDATE seguranca.usuario SET bloqueado_ate = now() + interval '1 hour' WHERE id = $1", [
      idUsuario('analista2'),
    ]);
    await api().banco.query("UPDATE seguranca.usuario SET bloqueado_ate = now() - interval '1 hour' WHERE id = $1", [
      idUsuario('coordenador2'),
    ]);
    // Duas exclusões pendentes, uma delas com falha registrada (erro_sanitizado preenchido pela função do banco).
    const excluir = async (documento: { id: string; revisao: number }) =>
      (
        await api().banco.query<{ id: string }>(
          'SELECT documentos.solicitar_exclusao_documento_admin($1, $2, $3, $4, $5) AS id',
          [
            documento.id,
            idUsuario('admin'),
            documento.revisao,
            'Exclusão sintética do painel do admin',
            `EXCLUIR DOCUMENTO ${documento.id}`,
          ],
        )
      ).rows[0].id;
    await excluir(await criarDof('Pessoa Exclusão Um Fictícia', 'coordenador2'));
    const comFalha = await excluir(await criarDof('Pessoa Exclusão Dois Fictícia', 'coordenador2'));
    await api().banco.query('SELECT documentos.registrar_falha_exclusao_documento_admin($1)', [comFalha]);

    const antes = await totalAuditoria();
    const { corpo, dados } = await ler();
    expect(await totalAuditoria()).toBe(antes);
    expect(dados.ultimaCarga).toMatchObject({ id: recente, canal: 'api', situacao: 'falhou', ocorrencias: 2 });
    expect(dados.usuariosBloqueados).toBe(1);
    expect(dados.exclusoes).toEqual({ pendentes: 2, comFalha: 1 });
    // Sem dado pessoal: nenhum nome, matrícula ou motivo.
    expect(corpo).not.toMatch(/Fictícia|Operador sintético|PENDENCIAS-|Motivo sintético|Exclusão sintética/);
    // As exclusões pendentes não contam nas pendências de quem as criou.
    expect((await pendencias('coordenador2')).meusRascunhos).toEqual({
      DOF: 0,
      DTC: 0,
      unicoDocumentoId: null,
      tiposDtc: [],
    });
  });
});
