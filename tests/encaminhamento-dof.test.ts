import { randomUUID } from 'node:crypto';
import {
  dadosFontePreviaDofSchema,
  encaminharDocumentoSchema,
  encaminharRascunhoDofSchema,
  listaDocumentosSchema,
  devolverRascunhoDofSchema,
  paginaConferidosDofSchema,
  paginaCoordenadoresDofSchema,
  paginaEncaminhamentosDofSchema,
  preconferenciaDofSchema,
  rascunhoDofSchema,
  recolherDocumentoSchema,
  recolherRascunhoDofSchema,
  resultadoDevolucaoDofSchema,
  ultimaDevolucaoDofSchema,
} from '@sisdoc/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registrarAprovacaoModelo } from '../apps/api/dist/setup/aprovacao-modelo.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { inserirFonteSintetica } from './apoio/fonte-sintetica.js';
import { iniciarServicoDescartavel, type ServicoDescartavel, type SessaoTeste } from './apoio/servico-descartavel';

describe('contratos de encaminhamento de DOF', () => {
  it('exige revisão válida, destinatário identificado e motivo para recolher ou devolver', () => {
    const destinatarioId = randomUUID();
    expect(encaminharRascunhoDofSchema.safeParse({ revisao: 1, destinatarioId }).success).toBe(true);
    for (const invalido of [
      { revisao: 0, destinatarioId },
      { revisao: 2147483648, destinatarioId },
      { revisao: 1, destinatarioId: 'coordenador' },
      { revisao: 1, destinatarioId, status: 'conferido' },
    ])
      expect(encaminharRascunhoDofSchema.safeParse(invalido).success).toBe(false);
    expect(recolherRascunhoDofSchema.safeParse({ revisao: 1, motivo: 'Ajuste necessário' }).success).toBe(true);
    // Fatia 3: os nomes neutros (DOF e DTC) são os mesmos esquemas.
    expect(encaminharDocumentoSchema).toBe(encaminharRascunhoDofSchema);
    expect(recolherDocumentoSchema).toBe(recolherRascunhoDofSchema);
    expect(devolverRascunhoDofSchema.parse({ revisao: 1, motivo: '  Ajuste necessário  ' }).motivo).toBe(
      'Ajuste necessário',
    );
    for (const invalido of [
      { revisao: 0, motivo: 'Ajuste' },
      { revisao: 1, motivo: '  ' },
      { revisao: 1, motivo: 'a'.repeat(2001) },
      { revisao: 1, motivo: 'Ajuste', destinatarioId },
    ]) {
      expect(recolherRascunhoDofSchema.safeParse(invalido).success).toBe(false);
      expect(devolverRascunhoDofSchema.safeParse(invalido).success).toBe(false);
    }
  });

  it('limita as respostas de devolução e exige motivo legível', () => {
    const documentoId = randomUUID();
    const devolvidoEm = '2026-01-01T12:00:00.000Z';
    expect(resultadoDevolucaoDofSchema.safeParse({ documentoId, revisao: 2, devolvidoEm }).success).toBe(true);
    expect(
      resultadoDevolucaoDofSchema.safeParse({ documentoId, revisao: 2, devolvidoEm, motivo: 'indevido' }).success,
    ).toBe(false);
    expect(ultimaDevolucaoDofSchema.safeParse({ documentoId, revisao: 2, devolucao: null }).success).toBe(true);
    expect(
      ultimaDevolucaoDofSchema.safeParse({
        documentoId,
        revisao: 2,
        devolucao: { coordenadorNome: 'Coordenador fictício', devolvidoEm, motivo: '  ' },
      }).success,
    ).toBe(false);
    expect(
      ultimaDevolucaoDofSchema.safeParse({
        documentoId,
        revisao: 2,
        devolucao: {
          coordenadorNome: 'Coordenador fictício',
          devolvidoEm,
          motivo: 'Ajuste fictício',
          cpf: 'indevido',
        },
      }).success,
    ).toBe(false);
  });

  it('rejeita respostas paginadas com campos ou identificadores inesperados', () => {
    const id = randomUUID();
    expect(
      paginaCoordenadoresDofSchema.safeParse({
        itens: [{ id, nome: 'Coordenador fictício', matricula: 'COORD-FICTICIO' }],
        proximoCursor: null,
      }).success,
    ).toBe(true);
    expect(
      paginaCoordenadoresDofSchema.safeParse({
        itens: [{ id, nome: 'Coordenador fictício', matricula: 'COORD-FICTICIO', senha: 'indevida' }],
        proximoCursor: null,
      }).success,
    ).toBe(false);
    expect(
      paginaEncaminhamentosDofSchema.safeParse({
        itens: [
          {
            id,
            pessoaId: randomUUID(),
            vinculoId: randomUUID(),
            nome: 'Pessoa fictícia',
            matricula: 'FICTICIA',
            // Desde a fatia 3 a fila inclui DTCs: cada item diz o tipo do documento.
            revisao: 1,
            atualizadoEm: '2026-01-01T12:00:00.000Z',
            tipo: 'DOF',
            autorNome: 'Autor fictício',
            encaminhadoEm: '2026-01-01T12:00:00.000Z',
          },
        ],
        proximoCursor: null,
      }).success,
    ).toBe(true);
    expect(paginaEncaminhamentosDofSchema.safeParse({ itens: [], proximoCursor: 'inválido' }).success).toBe(false);
  });
});

describe('criação sem motivo, conferência do autor e escopo do admin na DOF (fatia 2)', () => {
  let servico: ServicoDescartavel | undefined;
  const usuarios = new Map<string, { id: string; sessao: SessaoTeste }>();
  let contador = 0;

  const api = () => {
    if (!servico) throw new Error('Serviço descartável indisponível.');
    return servico;
  };
  const sessao = (chave: string) => {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.sessao;
  };
  const idUsuario = (chave: string) => {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.id;
  };

  async function calculo(nome: string) {
    contador += 1;
    const { pessoaId, vinculoId } = await inserirFonteSintetica(api().banco, api().protetor, {
      nome,
      cpf: cpfSintetico(930000000 + contador),
      matricula: `ENC${contador}`,
    });
    return {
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
  }

  async function criar(nome: string, autor: string, extras: Record<string, unknown> = {}) {
    const resposta = await api().requisitar({
      metodo: 'POST',
      rota: 'documentos',
      sessao: sessao(autor),
      corpo: { calculo: await calculo(nome), admissaoEsperada: '1980-01-01', ...extras },
    });
    expect(resposta.status, resposta.corpo).toBe(201);
    return rascunhoDofSchema.parse(JSON.parse(resposta.corpo));
  }

  async function motivosDe(documentoId: string) {
    const linhas = await api().banco.query<{
      id: string;
      campo: string;
      motivo_cifrado: Buffer;
      usuario_id: string;
      em: Date;
    }>(
      'SELECT id, campo, motivo_cifrado, usuario_id, em FROM documentos.ajuste_campo WHERE documento_id = $1 ORDER BY campo',
      [documentoId],
    );
    return linhas.rows.map((linha) => ({
      campo: linha.campo,
      usuarioId: linha.usuario_id,
      em: linha.em,
      motivo: JSON.parse(
        api()
          .protetor.decifrar(linha.motivo_cifrado, {
            schema: 'documentos',
            tabela: 'ajuste_campo',
            registroId: linha.id,
            campo: 'motivo_cifrado',
          })
          .toString('utf8'),
      ) as string,
    }));
  }

  beforeAll(async () => {
    servico = await iniciarServicoDescartavel('encdof');
    for (const [chave, papel] of [
      ['analista', 'analista'],
      ['analista2', 'analista'],
      ['coordenador', 'coordenador'],
      ['coordenador2', 'coordenador'],
      ['admin', 'admin'],
    ] as const) {
      usuarios.set(chave, await servico.criarUsuario(chave, papel));
    }
  }, 300000);

  afterAll(async () => {
    if (servico) await servico.encerrar();
  });

  it('cria a DOF sem motivo com o texto fixo, grava o motivo informado e aceita blocos e processo na criação', async () => {
    const semMotivo = await criar('Pessoa Criação Sem Motivo Fictícia', 'analista');
    expect(semMotivo.revisao).toBe(1);
    const registros = await motivosDe(semMotivo.id);
    expect(registros.length).toBeGreaterThan(0);
    for (const registro of registros) {
      expect(registro).toMatchObject({ motivo: 'Criação do rascunho de DOF.', usuarioId: idUsuario('analista') });
      expect(registro.em).toBeInstanceOf(Date);
    }
    const auditoria = await api().banco.query(
      "SELECT count(*)::int AS total FROM seguranca.auditoria WHERE acao = 'rascunho_criado' AND entidade_id = $1",
      [semMotivo.id],
    );
    expect(auditoria.rows[0].total).toBe(1);

    const comMotivo = await criar('Pessoa Criação Com Motivo Fictícia', 'analista', {
      motivo: 'Motivo informado na criação',
    });
    expect((await motivosDe(comMotivo.id)).every((registro) => registro.motivo === 'Motivo informado na criação')).toBe(
      true,
    );

    const bloco = { id: randomUUID(), codigo: 'complementares', ativo: true, texto: 'Bloco fictício da criação' };
    const completo = await criar('Pessoa Criação Completa Fictícia', 'coordenador', {
      blocos: [bloco],
      processo: '1234/5678',
    });
    expect(completo).toMatchObject({ revisao: 1, processo: '1234/5678', blocos: [bloco] });
    const campos = (await motivosDe(completo.id)).map((registro) => registro.campo);
    expect(campos).toEqual(expect.arrayContaining([`blocos.${bloco.id}`, 'processo']));
    expect((await motivosDe(completo.id)).every((registro) => registro.motivo === 'Criação do rascunho de DOF.')).toBe(
      true,
    );
  });

  it('exige motivo nas alterações seguintes do rascunho (PATCH, blocos e processo)', async () => {
    const rascunho = await criar('Pessoa Alteração Sem Motivo Fictícia', 'analista');
    const rota = `documentos/${rascunho.id}`;
    for (const pedido of [
      { rota, corpo: { calculo: rascunho.entrada, admissaoEsperada: '1980-01-01', revisao: rascunho.revisao } },
      { rota: `${rota}/blocos`, corpo: { revisao: rascunho.revisao, blocos: [] } },
      { rota: `${rota}/processo`, corpo: { revisao: rascunho.revisao, processo: '1234/5678' } },
    ]) {
      const resposta = await api().requisitar({ metodo: 'PATCH', ...pedido, sessao: sessao('analista') });
      expect(resposta.status, `${pedido.rota}: ${resposta.corpo}`).toBe(400);
    }
    const intacto = await api().banco.query('SELECT revisao FROM documentos.documento WHERE id = $1', [rascunho.id]);
    expect(intacto.rows[0].revisao).toBe(rascunho.revisao);
  });

  it('o analista confere a própria DOF; outro analista recebe 404; a DOF conferida pelo autor aparece aos coordenadores', async () => {
    const rascunho = await criar('Pessoa Conferência Autor Fictícia', 'analista', { processo: '1234/5678' });
    // Outro analista lê o rascunho compartilhado, mas não o confere (R14).
    expect(
      (await api().requisitar({ metodo: 'GET', rota: `documentos/${rascunho.id}`, sessao: sessao('analista2') }))
        .status,
    ).toBe(200);
    const previa = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/dados-previa`,
      sessao: sessao('analista'),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
    const relatorio = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/preconferencia`,
      sessao: sessao('analista'),
      provaFonte: fonte.provaFonte,
    });
    expect(relatorio.status, relatorio.corpo).toBe(200);
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    expect(pre.bloqueios).toEqual([]);
    const corpo = {
      revisao: rascunho.revisao,
      provaFonte: fonte.provaFonte,
      provaRelatorio: pre.provaRelatorio,
      confirmar: true,
    };
    const alheia = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/conferir`,
      sessao: sessao('analista2'),
      corpo,
    });
    expect(alheia.status, alheia.corpo).toBe(404);
    expect(JSON.parse(alheia.corpo).detail).toBe('Rascunho não encontrado para conferência.');
    const propria = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/conferir`,
      sessao: sessao('analista'),
      corpo,
    });
    expect(propria.status, propria.corpo).toBe(201);
    const conferencia = await api().banco.query<{ conferido_por: string }>(
      'SELECT conferido_por FROM documentos.conferencia_dof WHERE documento_id = $1',
      [rascunho.id],
    );
    expect(conferencia.rows).toEqual([{ conferido_por: idUsuario('analista') }]);
    for (const coordenador of ['coordenador', 'coordenador2']) {
      const lista = await api().requisitar({
        metodo: 'GET',
        rota: 'documentos/conferidos?limite=50',
        sessao: sessao(coordenador),
      });
      expect(lista.status, lista.corpo).toBe(200);
      expect(
        paginaConferidosDofSchema.parse(JSON.parse(lista.corpo)).itens.find((item) => item.id === rascunho.id),
      ).toMatchObject({ conferidoPorNome: 'Operador sintético analista', autorNome: 'Operador sintético analista' });
    }
    const outroAnalista = await api().requisitar({
      metodo: 'GET',
      rota: 'documentos/conferidos?limite=50',
      sessao: sessao('analista2'),
    });
    expect(
      paginaConferidosDofSchema.parse(JSON.parse(outroAnalista.corpo)).itens.some((item) => item.id === rascunho.id),
    ).toBe(false);
    // Fatia 3 (R14, item opcional decidido): qualquer coordenador ativo devolve a DOF conferida pelo autor sem encaminhamento.
    const revisaoConferida = (
      await api().banco.query<{ revisao: number }>('SELECT revisao FROM documentos.documento WHERE id = $1', [
        rascunho.id,
      ])
    ).rows[0].revisao;
    const devolucao = { revisao: revisaoConferida, motivo: 'Devolução fictícia por outro coordenador' };
    const doAnalista = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/devolver-conferido`,
      sessao: sessao('analista2'),
      corpo: devolucao,
    });
    expect(doAnalista.status, doAnalista.corpo).toBe(403);
    const devolvida = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/devolver-conferido`,
      sessao: sessao('coordenador2'),
      corpo: devolucao,
    });
    expect(devolvida.status, devolvida.corpo).toBe(201);
    const situacao = await api().banco.query<{ status: string; devolvido_por: string }>(
      `
      SELECT d.status, v.devolvido_por FROM documentos.documento d
      JOIN documentos.devolucao_conferido_dof v ON v.documento_id = d.id WHERE d.id = $1`,
      [rascunho.id],
    );
    expect(situacao.rows).toEqual([{ status: 'rascunho', devolvido_por: idUsuario('coordenador2') }]);
  });

  it('recusa o admin (403) em encaminhar, recolher, devolver e nas filas do coordenador, mantendo a consulta', async () => {
    const rascunho = await criar('Pessoa Escopo Admin Fictícia', 'analista', { processo: '1234/5678' });
    const rota = `documentos/${rascunho.id}`;
    const admin = sessao('admin');
    const encaminhar = await api().requisitar({
      metodo: 'POST',
      rota: `${rota}/encaminhar`,
      sessao: admin,
      corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(encaminhar.status, encaminhar.corpo).toBe(403);
    const encaminhado = await api().requisitar({
      metodo: 'POST',
      rota: `${rota}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(encaminhado.status, encaminhado.corpo).toBe(201);
    const revisao = rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao;
    for (const destino of ['recolher', 'devolver', 'devolver-conferido']) {
      const resposta = await api().requisitar({
        metodo: 'POST',
        rota: `${rota}/${destino}`,
        sessao: admin,
        corpo: { revisao, motivo: 'Tentativa administrativa fictícia' },
      });
      expect(resposta.status, `${destino}: ${resposta.corpo}`).toBe(403);
    }
    for (const fila of [
      'documentos/encaminhados?limite=50',
      'documentos/coordenadores?limite=50',
      'documentos/conferidos?limite=50',
    ]) {
      expect((await api().requisitar({ metodo: 'GET', rota: fila, sessao: admin })).status, fila).toBe(403);
    }
    const lido = await api().requisitar({ metodo: 'GET', rota, sessao: admin });
    expect(lido.status, lido.corpo).toBe(200);
    expect(rascunhoDofSchema.parse(JSON.parse(lido.corpo)).encaminhamento?.destinatarioId).toBe(
      idUsuario('coordenador'),
    );
    expect((await api().requisitar({ metodo: 'GET', rota: `${rota}/dados-previa`, sessao: admin })).status).toBe(200);
    const encaminhamentos = await api().banco.query(
      'SELECT count(*)::int AS total FROM documentos.encaminhamento_dof WHERE documento_id = $1 AND recolhido_em IS NULL',
      [rascunho.id],
    );
    expect(encaminhamentos.rows[0].total).toBe(1);
  });

  async function conferirPeloAutor(documento: { id: string; revisao: number }, autor: string) {
    const previa = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/${documento.id}/dados-previa`,
      sessao: sessao(autor),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
    const relatorio = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/${documento.id}/preconferencia`,
      sessao: sessao(autor),
      provaFonte: fonte.provaFonte,
    });
    expect(relatorio.status, relatorio.corpo).toBe(200);
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    const conferido = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${documento.id}/conferir`,
      sessao: sessao(autor),
      corpo: {
        revisao: documento.revisao,
        provaFonte: fonte.provaFonte,
        provaRelatorio: pre.provaRelatorio,
        confirmar: true,
      },
    });
    expect(conferido.status, conferido.corpo).toBe(201);
  }

  async function lista(quem: string, aba: string) {
    const resposta = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/lista?grupo=DOF&aba=${aba}`,
      sessao: sessao(quem),
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    return { corpo: resposta.corpo, dados: listaDocumentosSchema.parse(JSON.parse(resposta.corpo)) };
  }

  // Fatia 5 (T093; contracts/dtc-encaminhamento-e-devolucao.md §2; SC-008).
  it('mostra o motivo da devolução da DOF só aos participantes: 403 para quem não participa e para o admin', async () => {
    const rascunho = await criar('Pessoa Motivo Participante Fictícia', 'analista', { processo: '1234/5678' });
    const rota = `documentos/${rascunho.id}/ultima-devolucao`;
    const encaminhado = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(encaminhado.status, encaminhado.corpo).toBe(201);
    const motivo = 'Ajuste fictício da DOF: rever o ano de 1999.';
    const devolvido = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/devolver`,
      sessao: sessao('coordenador'),
      corpo: { revisao: rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao, motivo },
    });
    expect(devolvido.status, devolvido.corpo).toBe(201);
    for (const quem of ['analista', 'coordenador']) {
      const resposta = await api().requisitar({ metodo: 'GET', rota, sessao: sessao(quem) });
      expect(resposta.status, `${quem}: ${resposta.corpo}`).toBe(200);
      expect(ultimaDevolucaoDofSchema.parse(JSON.parse(resposta.corpo)).devolucao).toMatchObject({
        coordenadorNome: 'Operador sintético coordenador',
        motivo,
      });
    }
    for (const quem of ['analista2', 'coordenador2', 'admin']) {
      // Quem não participa continua lendo o rascunho compartilhado, mas não o motivo.
      expect(
        (await api().requisitar({ metodo: 'GET', rota: `documentos/${rascunho.id}`, sessao: sessao(quem) })).status,
        quem,
      ).toBe(200);
      const recusada = await api().requisitar({ metodo: 'GET', rota, sessao: sessao(quem) });
      expect(recusada.status, `${quem}: ${recusada.corpo}`).toBe(403);
      expect(JSON.parse(recusada.corpo).detail).toBe('Só quem participa do documento vê o motivo da devolução.');
      expect(recusada.corpo).not.toContain(motivo);
    }
    const leituras = await api().banco.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM seguranca.auditoria WHERE acao = 'devolucao_dof_consultada' AND entidade_id = $1",
      [rascunho.id],
    );
    expect(leituras.rows[0].total).toBe(2);
  });

  // Fatia 5 (T095; contracts/listas-documentos.md §1-§2; FR-017).
  it('traz nas filas quem devolveu, a quem foi encaminhada e a elegibilidade da emissão, sem decifrar o motivo', async () => {
    // Devolvidas: quem e quando, sem o motivo.
    const devolvida = await criar('Pessoa Fila Devolvida Fictícia', 'analista', { processo: '1234/5678' });
    const enviada = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${devolvida.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: devolvida.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(enviada.status, enviada.corpo).toBe(201);
    const motivo = 'Motivo fictício que a lista não pode decifrar.';
    expect(
      (
        await api().requisitar({
          metodo: 'POST',
          rota: `documentos/${devolvida.id}/devolver`,
          sessao: sessao('coordenador'),
          corpo: { revisao: rascunhoDofSchema.parse(JSON.parse(enviada.corpo)).revisao, motivo },
        })
      ).status,
    ).toBe(201);
    const devolvidas = await lista('analista', 'devolvidas');
    expect(devolvidas.dados.itens.find((item) => item.id === devolvida.id)).toMatchObject({
      devolucao: { devolvidoPorNome: 'Operador sintético coordenador', devolvidoEm: expect.any(String) },
      encaminhamento: null,
      conferencia: null,
    });
    expect(devolvidas.corpo).not.toContain(motivo);
    const leituras = await api().banco.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM seguranca.auditoria WHERE acao = 'devolucao_dof_consultada' AND entidade_id = $1",
      [devolvida.id],
    );
    expect(leituras.rows[0].total).toBe(0);

    // Encaminhadas: destinatário e data, para o autor e para o destinatário.
    const encaminhada = await criar('Pessoa Fila Encaminhada Fictícia', 'analista', { processo: '1234/5678' });
    expect(
      (
        await api().requisitar({
          metodo: 'POST',
          rota: `documentos/${encaminhada.id}/encaminhar`,
          sessao: sessao('analista'),
          corpo: { revisao: encaminhada.revisao, destinatarioId: idUsuario('coordenador') },
        })
      ).status,
    ).toBe(201);
    for (const quem of ['analista', 'coordenador']) {
      const item = (await lista(quem, 'encaminhadas')).dados.itens.find((linha) => linha.id === encaminhada.id);
      expect(item, quem).toMatchObject({
        encaminhamento: { destinatarioNome: 'Operador sintético coordenador', encaminhadoEm: expect.any(String) },
        devolucao: null,
      });
    }

    // Conferidas: o modelo sem aprovação torna a emissão inelegível; com aprovação, elegível; a fonte que mudou
    // depois da conferência também, e o documento continua na lista.
    const conferida = await criar('Pessoa Fila Conferida Fictícia', 'analista', { processo: '1234/5678' });
    await conferirPeloAutor(conferida, 'analista');
    const semAprovacao = (await lista('analista', 'conferidas')).dados.itens.find((item) => item.id === conferida.id);
    expect(semAprovacao).toMatchObject({
      conferencia: {
        conferidoPorNome: 'Operador sintético analista',
        conferidoEm: expect.any(String),
        peloAutor: true,
      },
      emissao: { elegivel: false, motivo: 'modelo_sem_aprovacao' },
      acoes: { emitir: true },
    });
    // Fatia 11 (T169): o campo `conferenciaDof` saiu; a conferência e a elegibilidade vêm só pelos campos acima.
    expect(semAprovacao).not.toHaveProperty('conferenciaDof');
    await registrarAprovacaoModelo(api().banco, {
      tipo: 'DOF',
      aprovadoPor: 'Aprovador fictício da fila',
      referenciaDecisao: 'Decisão sintética da fatia 5',
    });
    expect(
      (await lista('analista', 'conferidas')).dados.itens.find((item) => item.id === conferida.id)?.emissao,
    ).toEqual({ elegivel: true, motivo: null });
    await api().banco.query('UPDATE nucleo.pessoa SET revisao_fonte = revisao_fonte + 1 WHERE id = $1', [
      conferida.pessoaId,
    ]);
    for (const quem of ['analista', 'coordenador']) {
      const item = (await lista(quem, 'conferidas')).dados.itens.find((linha) => linha.id === conferida.id);
      expect(item?.emissao, quem).toEqual({ elegivel: false, motivo: 'dados_mudaram' });
      expect(item?.conferencia?.peloAutor, quem).toBe(true);
    }
  });
});
