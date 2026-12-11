// Asserções da cadeia de numeração da DOF (tests/emissao-numeracao.test.ts), chamadas nos mesmos pontos em que
// ficavam no corpo de cada teste: aprovação só pelo migrador, recusas, snapshot, HTML e download do PDF.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { situacaoEmissaoSchema, snapshotEmissaoDofSchema, type SituacaoEmissao } from '@sisdoc/contratos';
import { renderizarEmissaoDof } from '@sisdoc/templates';
import { expect } from 'vitest';
import { MENSAGEM_SEM_APROVACAO } from '../../apps/api/dist/documentos/emissoes.js';
import { consultarModeloVigente } from '../../apps/api/dist/setup/aprovacao-modelo.js';
import type { SuiteEmissao } from './suite-emissao';

type Alvo = { documentoId: string; revisao: number; provaFonte: string };
type SnapshotDof = ReturnType<typeof snapshotEmissaoDofSchema.parse>;

/** Aprovação antiga não vale e a conexão do aplicativo não grava nem altera aprovações. */
export async function conferirAprovacaoSoPeloMigrador(suite: SuiteEmissao, alvo: Alvo) {
  const { api, banco, emitir } = suite;
  const aplicativo = await api().conectar('aplicativo');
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
}

/** Antes de emitir: autor alheio, sem chave, revisão antiga e prova alterada são recusados. */
export async function conferirRecusasDaEmissao(suite: SuiteEmissao, alvo: Alvo) {
  const { banco, requisitar, sessao, emitir } = suite;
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
}

/** Linha da emissão gravada: documento emitido, quem e quando nas colunas e o snapshot cifrado sem texto aberto. */
async function conferirRegistroDaEmissao(suite: SuiteEmissao, alvo: Alvo): Promise<Buffer> {
  const linha = await suite.banco().query<{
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
  return linha.rows[0].snapshot_cifrado;
}

/** Snapshot decifrado: número, processo, aprovação, template, fonte com matrícula e vínculo, resultado e assinaturas. */
function conferirSnapshotDecifrado(
  suite: SuiteEmissao,
  { alvo, emitida, aprovacao }: { alvo: Alvo; emitida: SituacaoEmissao; aprovacao: { id: string } },
  cifrado: Buffer,
): SnapshotDof {
  const snapshot = snapshotEmissaoDofSchema.parse(
    JSON.parse(
      suite
        .api()
        .protetor.decifrar(cifrado, {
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
  expect(snapshot.assinaturas.emitente.id).toBe(suite.idUsuario('coordenador'));
  expect(snapshot.assinaturas.autor.id).toBe(suite.idUsuario('analista'));
  return snapshot;
}

/** Emissão gravada: snapshot cifrado com quem, quando, matrícula e vínculo, e o HTML oficial. */
export async function conferirSnapshotDofEmitido(
  suite: SuiteEmissao,
  alvo: Alvo,
  emitida: SituacaoEmissao,
  aprovacao: { id: string },
): Promise<SnapshotDof> {
  const cifrado = await conferirRegistroDaEmissao(suite, alvo);
  const snapshot = conferirSnapshotDecifrado(suite, { alvo, emitida, aprovacao }, cifrado);
  const html = renderizarEmissaoDof(snapshot);
  expect(html).toContain('DECLARO');
  expect(html).toMatch(/<span class="rotulo">Vínculo<\/span><span class="valor">1<\/span>/);
  expect(html).toContain('São Luís - MA');
  expect(html).toContain('SEMAD');
  expect(html).toContain('Coordenador (a) de Análise de Processos');
  expect(html).toContain('Secretário (a) Adjunto (a)');
  expect(html).not.toContain('PRÉVIA');
  await expect(
    suite.banco().query('UPDATE documentos.documento SET status = $2 WHERE id = $1', [alvo.documentoId, 'conferido']),
  ).rejects.toBeDefined();
  return snapshot;
}

/** PDF: indisponível antes do ciclo, depois concluído, baixado por perfil e auditado. */
export async function conferirPdfDaEmissao(
  suite: SuiteEmissao,
  emitida: SituacaoEmissao,
  snapshot: SnapshotDof,
): Promise<SituacaoEmissao> {
  const { api, requisitar, sessao, worker, auditorias } = suite;
  const indisponivel = await requisitar({
    metodo: 'GET',
    rota: `emissoes/${emitida.emissaoId}/pdf`,
    sessao: sessao('analista'),
  });
  expect(indisponivel.status).toBe(409);
  await worker().ciclo();
  const situacao = await requisitar({
    metodo: 'GET',
    rota: `emissoes/${emitida.emissaoId}`,
    sessao: sessao('analista'),
  });
  expect(situacao.status, situacao.corpo).toBe(200);
  const concluida = situacaoEmissaoSchema.parse(JSON.parse(situacao.corpo));
  expect(concluida.pdf).toMatchObject({ status: 'concluido', disponivel: true, tentativas: 1, erro: null });
  expect(await readdir(path.join(api().raiz, 'pdf'))).not.toHaveLength(0);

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
  return concluida;
}
