// Asserções da cadeia de numeração da DOF (tests/emissao-numeracao.test.ts), chamadas nos mesmos pontos em que
// ficavam no corpo de cada teste: nomes dos PDFs do dia, job expirado, histórico, cópia e cancelamento.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { historicoEmissoesSchema, situacaoEmissaoSchema, type SituacaoEmissao } from '@sisdoc/contratos';
import { expect } from 'vitest';
import { ArmazenamentoPdf } from '../../apps/api/dist/documentos/armazenamento-pdf.js';
import { ProcessadorPdfEmissao } from '../../apps/api/dist/documentos/processador-pdf-emissao.js';
import type { SuiteEmissao } from './suite-emissao';

/** Cada emissão baixa com nome próprio; as colisões do mesmo dia ganham _2, _3... */
export async function conferirNomesPdfDoDia(suite: SuiteEmissao, emissoes: SituacaoEmissao[]) {
  const { requisitar, sessao } = suite;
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
}

/** O job com posse expirada e tentativas esgotadas termina como falha e não volta à fila. */
export async function conferirJobComPosseExpirada(
  suite: SuiteEmissao,
  alvo: string,
  original: { status: string; tentativas: number },
) {
  const { api, banco } = suite;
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
      api().pool,
      api().protetor,
      new ArmazenamentoPdf(api().config.pdf?.diretorio ?? ''),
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
}

/** Espera o worker automático concluir o PDF (até 60 s) e devolve a situação final. */
export async function aguardarPdfAutomatico(suite: SuiteEmissao, emitida: SituacaoEmissao): Promise<SituacaoEmissao> {
  const { requisitar, sessao } = suite;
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
  return atual;
}

/** Histórico por perfil: próprio, geral e do administrador, com as flags de cada um. */
export async function conferirHistoricoPorPerfil(suite: SuiteEmissao) {
  const { banco, requisitar, sessao } = suite;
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
  expect(historicoEmissoesSchema.parse(JSON.parse((await historico('analista2', 'proprio')).corpo)).itens).toHaveLength(
    0,
  );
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
}

/** A cópia é recusada ao admin (403), a quem não vê (404) e sem confirmação (400). */
export async function conferirRecusasDaCopia(suite: SuiteEmissao, origem: SituacaoEmissao) {
  const { requisitar, sessao } = suite;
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
}

/** A emissão que originou uma cópia não pode ser excluída fisicamente (409). */
export async function conferirExclusaoComCopia(suite: SuiteEmissao, origem: SituacaoEmissao) {
  const { banco, requisitar, sessao } = suite;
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
}

/** Cancelamento: só o admin, com motivo obrigatório e confirmação explícita. */
export async function conferirRecusasDoCancelamento(suite: SuiteEmissao, rota: string, motivo: string) {
  const { requisitar, sessao } = suite;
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
}

/** O motivo do cancelamento fica cifrado, fora da auditoria, e o histórico mostra a emissão cancelada. */
export async function conferirCancelamentoCifrado(suite: SuiteEmissao, alvo: SituacaoEmissao, motivo: string) {
  const { api, banco, requisitar, sessao, idUsuario, auditorias } = suite;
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
    api()
      .protetor.decifrar(linha.rows[0].motivo_cancelamento_cifrado, {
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
}
