// DTCs: o admin só consulta, o coordenador e o analista conferem e emitem conforme a autoria (fatias 2 e 3). A suíte
// começa com as aprovações da DOF e das três DTCs, como depois do teste "bloqueia" da cadeia de emissão.
import { randomUUID } from 'node:crypto';
import { situacaoEmissaoSchema } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { conteudoEditavelDtc } from './apoio/corpo-dtc';
import { usarSuiteDtc } from './apoio/suite-dtc';

describe('DTC IPAM, Comissionado e INSS de ponta a ponta', () => {
  const { banco, requisitar, sessao, idUsuario, criarDtc, previa, conferir, emitirDtc, auditorias } = usarSuiteDtc({
    aprovacoes: true,
  });

  it('admin consulta DTC de outro autor mas não edita, não confere, não devolve nem emite (403); o coordenador sim, com revisão e auditoria', async () => {
    for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
      const criado = await criarDtc(tipo, `Pessoa Admin ${tipo} Fictícia`, 1, 'analista2');
      const conteudo = conteudoEditavelDtc(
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
});
