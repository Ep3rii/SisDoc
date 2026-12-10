import { rascunhoDofSchema, resultadoDevolucaoDofSchema, ultimaDevolucaoDofSchema } from '@sisdoc/contratos';
import { expect } from 'vitest';
import { rejeitarSql } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { recolherEConferirConcorrencia } from './recolher-e-concorrencia';

export async function devolverEConferirMotivo(contexto: SaidaDe<typeof recolherEConferirConcorrencia>) {
  const { autor, cliente, destinatarioId, outroCoordenadorId, primeiro, protetor, rascunho, rota, segundo, sessao } =
    contexto;
  const { portaHttps } = contexto.ambiente;

  const abertoParaDevolucao = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota,
    cookie: autor.cookie,
  });
  const antesDeDevolver = rascunhoDofSchema.parse(JSON.parse(abertoParaDevolucao.corpo));
  expect(antesDeDevolver.encaminhamento?.destinatarioId).toBe(destinatarioId);
  const rotaUltimaDevolucao = `${rota}/ultima-devolucao`;
  const semDevolucao = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: rotaUltimaDevolucao,
    cookie: autor.cookie,
  });
  expect(semDevolucao.status, semDevolucao.corpo).toBe(200);
  expect(ultimaDevolucaoDofSchema.parse(JSON.parse(semDevolucao.corpo))).toEqual({
    documentoId: rascunho.id,
    revisao: antesDeDevolver.revisao,
    devolucao: null,
  });
  expect(semDevolucao.headers['cache-control']).toContain('no-store');
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: rotaUltimaDevolucao,
        cookie: primeiro.cookie,
      })
    ).status,
  ).toBe(200);
  // Fatia 5 (contracts/dtc-encaminhamento-e-devolucao.md §2): só quem participa do documento lê o motivo;
  // o destinatário do encaminhamento participa, outro analista não.
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: rotaUltimaDevolucao,
        cookie: sessao('outro-analista').cookie,
      })
    ).status,
  ).toBe(403);
  const motivoDevolucao = 'Ajuste fictício: revisar a data e os lançamentos.';
  const pedidoDevolucao = { revisao: antesDeDevolver.revisao, motivo: motivoDevolucao };
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/devolver`,
        corpo: pedidoDevolucao,
        ...autor,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/devolver`,
        corpo: pedidoDevolucao,
        ...segundo,
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/devolver`,
        corpo: pedidoDevolucao,
        cookie: primeiro.cookie,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/devolver`,
        corpo: { ...pedidoDevolucao, motivo: ' ' },
        ...primeiro,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/devolver`,
        corpo: { ...pedidoDevolucao, revisao: antesDeDevolver.revisao - 1 },
        ...primeiro,
      })
    ).status,
  ).toBe(409);

  const encaminhamentoParaDevolver = await cliente.query<{ id: string }>(
    `
          SELECT id FROM documentos.encaminhamento_dof WHERE documento_id = $1 AND recolhido_em IS NULL
        `,
    [rascunho.id],
  );
  const idEncaminhamento = encaminhamentoParaDevolver.rows[0].id;
  const tentativaSql = `
          UPDATE documentos.encaminhamento_dof
          SET recolhido_por = $1, recolhido_em = now(), motivo_cifrado = $2 WHERE id = $3
        `;
  await cliente.query('BEGIN');
  try {
    await rejeitarSql(cliente, tentativaSql, [outroCoordenadorId, Buffer.from('teste'), idEncaminhamento], '55000');
    await cliente.query("UPDATE seguranca.usuario SET papel = 'analista' WHERE id = $1", [destinatarioId]);
    await rejeitarSql(cliente, tentativaSql, [destinatarioId, Buffer.from('teste'), idEncaminhamento], '23514');
  } finally {
    await cliente.query('ROLLBACK');
  }

  const devolvido = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `${rota}/devolver`,
    corpo: pedidoDevolucao,
    ...primeiro,
  });
  expect(devolvido.status, devolvido.corpo).toBe(201);
  expect(resultadoDevolucaoDofSchema.parse(JSON.parse(devolvido.corpo))).toMatchObject({
    documentoId: rascunho.id,
    revisao: antesDeDevolver.revisao + 1,
  });
  expect(devolvido.corpo).not.toContain(motivoDevolucao);
  expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: primeiro.cookie })).status).toBe(200);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/devolver`,
        corpo: pedidoDevolucao,
        ...primeiro,
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/recolher`,
        corpo: { revisao: antesDeDevolver.revisao + 1, motivo: 'Recolhimento tardio fictício' },
        ...autor,
      })
    ).status,
  ).toBe(409);
  const consultaDevolucao = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: rotaUltimaDevolucao,
    cookie: autor.cookie,
  });
  expect(consultaDevolucao.status, consultaDevolucao.corpo).toBe(200);
  expect(ultimaDevolucaoDofSchema.parse(JSON.parse(consultaDevolucao.corpo))).toMatchObject({
    documentoId: rascunho.id,
    revisao: antesDeDevolver.revisao + 1,
    devolucao: { coordenadorNome: 'Usuário fictício primeiro-coordenador', motivo: motivoDevolucao },
  });
  const registroDevolucao = await cliente.query<{
    recolhido_por: string;
    motivo_cifrado: Buffer;
  }>('SELECT recolhido_por, motivo_cifrado FROM documentos.encaminhamento_dof WHERE id = $1', [idEncaminhamento]);
  expect(registroDevolucao.rows[0].recolhido_por).toBe(destinatarioId);
  expect(registroDevolucao.rows[0].motivo_cifrado.includes(Buffer.from(motivoDevolucao))).toBe(false);
  expect(
    JSON.parse(
      protetor
        .decifrar(registroDevolucao.rows[0].motivo_cifrado, {
          schema: 'documentos',
          tabela: 'encaminhamento_dof',
          registroId: idEncaminhamento,
          campo: 'motivo_cifrado',
        })
        .toString('utf8'),
    ),
  ).toBe(motivoDevolucao);
  await cliente.query('BEGIN');
  try {
    await rejeitarSql(cliente, tentativaSql, [destinatarioId, Buffer.from('novo'), idEncaminhamento], '55000');
  } finally {
    await cliente.query('ROLLBACK');
  }
  const rascunhoDevolvido = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: autor.cookie });
  expect(rascunhoDofSchema.parse(JSON.parse(rascunhoDevolvido.corpo))).toMatchObject({
    revisao: antesDeDevolver.revisao + 1,
    status: 'rascunho',
    encaminhamento: null,
  });
  const alteradoDepois = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: `${rota}/processo`,
    corpo: { revisao: antesDeDevolver.revisao + 1, processo: '4321/8765', motivo: 'Ajuste fictício solicitado' },
    ...autor,
  });
  expect(alteradoDepois.status, alteradoDepois.corpo).toBe(200);
  const depoisDoAjuste = rascunhoDofSchema.parse(JSON.parse(alteradoDepois.corpo));
  const reencaminhado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `${rota}/encaminhar`,
    corpo: { revisao: depoisDoAjuste.revisao, destinatarioId },
    ...autor,
  });
  expect(reencaminhado.status, reencaminhado.corpo).toBe(201);
  const paraCorrida = rascunhoDofSchema.parse(JSON.parse(reencaminhado.corpo));
  return { ...contexto, motivoDevolucao, paraCorrida, rotaUltimaDevolucao, tentativaSql };
}
