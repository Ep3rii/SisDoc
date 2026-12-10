// Emissão da DOF, conferência (fatia 2, FR-015b): emissão direta, conferência pelo coordenador e recusas da emissão
// direta. A suíte já começa com a aprovação da DOF.
import { randomUUID } from 'node:crypto';
import { situacaoEmissaoSchema } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { ferramentasEmissaoDireta } from './apoio/emissao-direta-dof';
import { usarSuiteEmissao } from './apoio/suite-emissao';

describe('emissão da DOF em recursos descartáveis', () => {
  const suite = usarSuiteEmissao({ aprovacaoDof: true });
  const {
    banco,
    requisitar,
    sessao,
    idUsuario,
    prepararRascunho,
    encaminhar,
    provasPreconferencia,
    prepararConferida,
    emitir,
  } = suite;

  const { snapshotDe, tempos, emitirDireto } = ferramentasEmissaoDireta(suite);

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
});
