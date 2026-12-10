import { rascunhoDofSchema } from '@sisdoc/contratos';
import { expect } from 'vitest';
import { conectarBanco } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirPendenciasDaPreconferencia } from './pendencias-preconferencia';

export async function conferirConfirmacaoDeInicio(contexto: SaidaDe<typeof conferirPendenciasDaPreconferencia>) {
  const { ambiente, autor, cliente, idAjustado, porChave, protetor, rota, sessao, vinculoId } = contexto;
  const { portaHttps } = contexto.ambiente;

  const rotaConfirmarInicio = `/api/v1/documentos/${idAjustado}/confirmar-inicio`;
  const confirmacaoInicial = { revisao: 1, confirmar: true };
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: rotaConfirmarInicio,
        corpo: confirmacaoInicial,
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: rotaConfirmarInicio,
        corpo: confirmacaoInicial,
        cookie: autor.cookie,
      })
    ).status,
  ).toBe(403);
  // Outros perfis podem editar o rascunho (decisão 030), mas só o autor confirma o início (decisão 012).
  for (const chave of ['outro-analista', 'primeiro-coordenador']) {
    expect(
      (
        await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: rotaConfirmarInicio,
          corpo: confirmacaoInicial,
          ...sessao(chave),
        })
      ).status,
    ).toBe(403);
  }
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: rotaConfirmarInicio,
        corpo: { revisao: 1, confirmar: false },
        ...autor,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/confirmar-inicio`,
        corpo: { revisao: 3, confirmar: true },
        ...autor,
      })
    ).status,
  ).toBe(400);
  await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: rotaConfirmarInicio,
        corpo: confirmacaoInicial,
        ...autor,
      })
    ).status,
  ).toBe(409);
  await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
  const escritaDuranteConfirmacao = await conectarBanco(ambiente, 'migrador');
  try {
    await escritaDuranteConfirmacao.query('BEGIN');
    await escritaDuranteConfirmacao.query('UPDATE nucleo.vinculo SET cargo_descricao = cargo_descricao WHERE id = $1', [
      vinculoId,
    ]);
    const ocupada = await requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: rotaConfirmarInicio,
      corpo: confirmacaoInicial,
      ...autor,
    });
    expect(ocupada.status, ocupada.corpo).toBe(409);
  } finally {
    await escritaDuranteConfirmacao.query('ROLLBACK');
    await escritaDuranteConfirmacao.end();
  }
  const confirmacoes = await Promise.all(
    [1, 2].map(() =>
      requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: rotaConfirmarInicio,
        corpo: confirmacaoInicial,
        ...autor,
      }),
    ),
  );
  expect(confirmacoes.map((item) => item.status).sort()).toEqual([201, 409]);
  const confirmada = confirmacoes.find((item) => item.status === 201);
  if (!confirmada) throw new Error('Confirmação sintética ausente.');
  expect(rascunhoDofSchema.parse(JSON.parse(confirmada.corpo))).toMatchObject({
    revisao: 2,
    inicioAjustadoConfirmado: true,
    status: 'rascunho',
  });
  const confirmadoJson = JSON.parse(confirmada.corpo);
  expect(rascunhoDofSchema.safeParse({ ...confirmadoJson, admissao: '1981-01-01' }).success).toBe(false);
  expect(
    rascunhoDofSchema.safeParse({
      ...confirmadoJson,
      entrada: { ...confirmadoJson.entrada, inicio: '1980-01-01' },
    }).success,
  ).toBe(false);
  const confirmacaoProtegida = await cliente.query<{ confirmacao_inicio_cifrada: Buffer }>(
    'SELECT confirmacao_inicio_cifrada FROM documentos.documento WHERE id = $1',
    [idAjustado],
  );
  const cifraInicio = confirmacaoProtegida.rows[0].confirmacao_inicio_cifrada;
  expect(cifraInicio.includes(Buffer.from('1979-01-01'))).toBe(false);
  const confirmacaoDecifrada = JSON.parse(
    protetor
      .decifrar(cifraInicio, {
        schema: 'documentos',
        tabela: 'documento',
        registroId: idAjustado,
        campo: 'confirmacao_inicio_cifrada',
      })
      .toString('utf8'),
  );
  expect(confirmacaoDecifrada).toMatchObject({
    inicio: '1979-01-01',
    admissao: '1980-01-01',
    confirmadoPor: porChave('autor').id,
  });
  try {
    const autorIncorreto = protetor.cifrar(
      Buffer.from(
        JSON.stringify({
          ...confirmacaoDecifrada,
          confirmadoPor: porChave('outro-analista').id,
        }),
      ),
      { schema: 'documentos', tabela: 'documento', registroId: idAjustado, campo: 'confirmacao_inicio_cifrada' },
    );
    await cliente.query('UPDATE documentos.documento SET confirmacao_inicio_cifrada = $1 WHERE id = $2', [
      autorIncorreto,
      idAjustado,
    ]);
    const inconsistente = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: `/api/v1/documentos/${idAjustado}`,
      cookie: autor.cookie,
    });
    expect(inconsistente.status, inconsistente.corpo).toBe(500);
    expect(inconsistente.corpo).not.toContain('1979-01-01');
  } finally {
    await cliente.query('UPDATE documentos.documento SET confirmacao_inicio_cifrada = $1 WHERE id = $2', [
      cifraInicio,
      idAjustado,
    ]);
  }
  return { ...contexto, rotaConfirmarInicio };
}
