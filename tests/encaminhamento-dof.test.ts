import { randomUUID } from 'node:crypto';
import {
  dadosFontePreviaDofSchema,
  encaminharDocumentoSchema,
  encaminharRascunhoDofSchema,
  devolverRascunhoDofSchema,
  paginaConferidosDofSchema,
  paginaCoordenadoresDofSchema,
  paginaEncaminhamentosDofSchema,
  preconferenciaDofSchema,
  recolherDocumentoSchema,
  recolherRascunhoDofSchema,
  resultadoDevolucaoDofSchema,
  ultimaDevolucaoDofSchema,
} from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import {
  decifrarMotivo,
  fabricaRascunhosDof,
  USUARIOS_COMPLETOS,
  usarServicoDescartavel,
} from './apoio/rascunho-dof-descartavel';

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
  const contexto = usarServicoDescartavel('encdof', USUARIOS_COMPLETOS);
  const { api, sessao, idUsuario } = contexto;
  const { criar } = fabricaRascunhosDof(contexto, { baseCpf: 930000000, prefixoMatricula: 'ENC' });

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
      motivo: decifrarMotivo(api().protetor, linha),
    }));
  }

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
});
