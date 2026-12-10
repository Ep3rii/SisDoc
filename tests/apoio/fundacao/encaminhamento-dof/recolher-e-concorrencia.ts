import { rascunhoDofSchema } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from 'vitest';
import { conectarBanco, criarCliente, rejeitarSql } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { encaminharEConferirRecebidos } from './encaminhar-e-receber';

export async function recolherEConferirConcorrencia(contexto: SaidaDe<typeof encaminharEConferirRecebidos>) {
  const {
    ambiente,
    autor,
    cliente,
    cpf,
    destinatarioId,
    outroCoordenadorId,
    porChave,
    primeiro,
    protetor,
    rascunho,
    rota,
    segundo,
  } = contexto;
  const { portaHttps } = contexto.ambiente;

  const motivo = 'Necessário corrigir dados fictícios';
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/recolher`,
        corpo: { revisao: 4, motivo: ' ' },
        ...autor,
      })
    ).status,
  ).toBe(400);
  const recolhido = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `${rota}/recolher`,
    corpo: { revisao: 4, motivo },
    ...autor,
  });
  expect(recolhido.status, recolhido.corpo).toBe(201);
  expect(rascunhoDofSchema.parse(JSON.parse(recolhido.corpo))).toMatchObject({
    revisao: 5,
    encaminhamento: null,
  });
  expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: primeiro.cookie })).status).toBe(200);
  const historico = await cliente.query<{ id: string; motivo_cifrado: Buffer }>(
    `
          SELECT id, motivo_cifrado FROM documentos.encaminhamento_dof WHERE documento_id = $1
        `,
    [rascunho.id],
  );
  expect(historico.rows).toHaveLength(1);
  expect(historico.rows[0].motivo_cifrado.includes(Buffer.from(motivo))).toBe(false);
  expect(
    JSON.parse(
      protetor
        .decifrar(historico.rows[0].motivo_cifrado, {
          schema: 'documentos',
          tabela: 'encaminhamento_dof',
          registroId: historico.rows[0].id,
          campo: 'motivo_cifrado',
        })
        .toString('utf8'),
    ),
  ).toBe(motivo);
  await cliente.query('BEGIN');
  try {
    await rejeitarSql(
      cliente,
      'UPDATE documentos.encaminhamento_dof SET motivo_cifrado = $1 WHERE id = $2',
      [Buffer.from('alteração fictícia'), historico.rows[0].id],
      '55000',
    );
    await rejeitarSql(
      cliente,
      'DELETE FROM documentos.encaminhamento_dof WHERE id = $1',
      [historico.rows[0].id],
      '55000',
    );
    await rejeitarSql(cliente, 'TRUNCATE documentos.encaminhamento_dof', [], '55000');
  } finally {
    await cliente.query('ROLLBACK');
  }
  const usuarioOcupado = await conectarBanco(ambiente, 'migrador');
  try {
    await usuarioOcupado.query('BEGIN');
    await usuarioOcupado.query('SELECT id FROM seguranca.usuario WHERE id = $1 FOR UPDATE', [destinatarioId]);
    const ocupado = await requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: `${rota}/encaminhar`,
      corpo: { revisao: 5, destinatarioId },
      ...autor,
    });
    expect(ocupado.status, ocupado.corpo).toBe(409);
    expect(ocupado.corpo).toContain('destinatário está em outra operação');
  } finally {
    await usuarioOcupado.query('ROLLBACK');
    await usuarioOcupado.end();
  }
  const concorrentes = await Promise.all(
    [destinatarioId, outroCoordenadorId].map((destino) =>
      requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/encaminhar`,
        corpo: { revisao: 5, destinatarioId: destino },
        ...autor,
      }),
    ),
  );
  expect(concorrentes.map((resposta) => resposta.status).sort()).toEqual([201, 409]);
  const vencedor = concorrentes.find((resposta) => resposta.status === 201);
  if (!vencedor) throw new Error('Encaminhamento concorrente sintético ausente.');
  const ativo = rascunhoDofSchema.parse(JSON.parse(vencedor.corpo));
  const destinatarioAtivo = ativo.encaminhamento?.destinatarioId;
  if (!destinatarioAtivo) throw new Error('Destinatário sintético ausente.');
  const receptor = destinatarioAtivo === destinatarioId ? primeiro : segundo;
  const bloqueador = await conectarBanco(ambiente, 'migrador');
  let confirmado = false;
  try {
    await bloqueador.query('BEGIN');
    await bloqueador.query('SELECT id FROM documentos.documento WHERE id = $1 FOR UPDATE', [rascunho.id]);
    const encaminhamentoAtivo = await bloqueador.query<{ id: string }>(
      `
            SELECT id FROM documentos.encaminhamento_dof WHERE documento_id = $1 AND recolhido_em IS NULL
          `,
      [rascunho.id],
    );
    const encaminhamentoId = encaminhamentoAtivo.rows[0].id;
    await bloqueador.query(
      `
            UPDATE documentos.encaminhamento_dof SET recolhido_por = $1, recolhido_em = now(), motivo_cifrado = $2 WHERE id = $3
          `,
      [
        porChave('autor').id,
        protetor.cifrar(Buffer.from(JSON.stringify('Recolhimento concorrente fictício')), {
          schema: 'documentos',
          tabela: 'encaminhamento_dof',
          registroId: encaminhamentoId,
          campo: 'motivo_cifrado',
        }),
        encaminhamentoId,
      ],
    );
    await bloqueador.query('UPDATE documentos.documento SET revisao = revisao + 1 WHERE id = $1', [rascunho.id]);
    let leituraFinalizada = false;
    const leitura = requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: receptor.cookie });
    void leitura.then(
      () => {
        leituraFinalizada = true;
      },
      () => {
        leituraFinalizada = true;
      },
    );
    await delay(200);
    expect(leituraFinalizada).toBe(false);
    await bloqueador.query('COMMIT');
    confirmado = true;
    const resposta = await leitura;
    expect(resposta.status, resposta.corpo).toBe(200);
  } finally {
    if (!confirmado) await bloqueador.query('ROLLBACK');
    await bloqueador.end();
  }
  const eventos = await cliente.query<{ acao: string; detalhes: unknown }>(
    `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1
        `,
    [rascunho.id],
  );
  expect(eventos.rows.map((evento) => evento.acao)).toEqual(
    expect.arrayContaining([
      'rascunho_encaminhado',
      'rascunho_recolhido',
      'rascunho_aberto',
      'previa_dof_aberta',
      'preconferencia_verificada',
      'preconferencia_fonte_ocupada',
    ]),
  );
  expect(JSON.stringify(eventos.rows)).not.toContain(motivo);
  expect(JSON.stringify(eventos.rows)).not.toContain(cpf);
  expect(
    (await cliente.query('SELECT count(*) FROM documentos.emissao WHERE documento_id = $1', [rascunho.id])).rows[0]
      .count,
  ).toBe('0');

  const gravador = criarCliente(ambiente, 'aplicativo');
  const encaminhador = criarCliente(ambiente, 'migrador');
  await gravador.connect();
  await encaminhador.connect();
  let encaminhamentoConfirmado = false;
  try {
    await encaminhador.query('BEGIN');
    await encaminhador.query('SELECT id FROM documentos.documento WHERE id = $1 FOR UPDATE', [rascunho.id]);
    await encaminhador.query(
      `
            INSERT INTO documentos.encaminhamento_dof (id, documento_id, encaminhado_por, destinatario_id)
            VALUES ($1, $2, $3, $4)
          `,
      [randomUUID(), rascunho.id, porChave('autor').id, destinatarioId],
    );
    let alteracaoFinalizada = false;
    const alteracao = gravador.query(
      `
            UPDATE documentos.documento_periodo SET fim = '2024-12-30' WHERE documento_id = $1
          `,
      [rascunho.id],
    );
    void alteracao.then(
      () => {
        alteracaoFinalizada = true;
      },
      () => {
        alteracaoFinalizada = true;
      },
    );
    await delay(200);
    expect(alteracaoFinalizada).toBe(false);
    await encaminhador.query('COMMIT');
    encaminhamentoConfirmado = true;
    await expect(alteracao).rejects.toMatchObject({ code: '55000' });
    expect(
      (
        await cliente.query(
          `
            SELECT to_char(fim, 'YYYY-MM-DD') AS fim FROM documentos.documento_periodo WHERE documento_id = $1
          `,
          [rascunho.id],
        )
      ).rows[0].fim,
    ).toBe('2024-12-31');
  } finally {
    if (!encaminhamentoConfirmado) await encaminhador.query('ROLLBACK');
    await gravador.end();
    await encaminhador.end();
  }
  return contexto;
}
