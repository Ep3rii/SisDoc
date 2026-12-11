import { dadosFontePreviaDofSchema, rascunhoDofSchema } from '@sisdoc/contratos';
import { expect } from 'vitest';
import { conectarBanco, rejeitarSql } from '../banco';
import { caPem } from '../constantes';
import { requisitarApi } from '../http';
import type { Contexto } from './encaminhar-e-receber';

// O documento já encaminhado: leitura pelo destinatário, edição bloqueada e destinatário sem perfil.

/** O destinatário abre o documento, a pré-conferência, a prévia e os dados; outro coordenador não pré-confere. */
export async function conferirLeituraPeloDestinatario(contexto: Contexto) {
  const { cpf, primeiro, rascunho, rota, rotaPreconferencia, segundo, verificar } = contexto;
  const { portaHttps } = contexto.ambiente;
  const recebido = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: primeiro.cookie });
  expect(recebido.status, recebido.corpo).toBe(200);
  expect(rascunhoDofSchema.parse(JSON.parse(recebido.corpo)).resultado.periodo.linhas).toHaveLength(45);
  expect((await verificar(primeiro.cookie)).revisao).toBe(4);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: rotaPreconferencia,
        cookie: segundo.cookie,
      })
    ).status,
  ).toBe(404);
  const previa = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `${rota}/previa`,
    cookie: primeiro.cookie,
  });
  expect(previa.status, previa.corpo).toBe(200);
  expect(previa.headers['x-sisdoc-revisao']).toBe('4');
  expect(previa.corpo).toContain('Bloco fictício');
  const dadosRecebidos = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `${rota}/dados-previa`,
    cookie: primeiro.cookie,
  });
  expect(dadosRecebidos.status, dadosRecebidos.corpo).toBe(200);
  expect(dadosFontePreviaDofSchema.parse(JSON.parse(dadosRecebidos.corpo))).toMatchObject({
    documentoId: rascunho.id,
    revisao: 4,
    cpf,
  });
}

/** Decisão 030: outros perfis consultam o rascunho; a edição segue bloqueada pelo encaminhamento ativo (409). */
export async function conferirConsultaEEdicaoBloqueadas(contexto: Contexto) {
  const { autor, bloco, calculo, primeiro, rota, segundo, sessao } = contexto;
  const { portaHttps } = contexto.ambiente;
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: `${rota}/dados-previa`,
        cookie: segundo.cookie,
      })
    ).status,
  ).toBe(200);
  expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: segundo.cookie })).status).toBe(200);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota,
        cookie: sessao('outro-analista').cookie,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/recolher`,
        corpo: { revisao: 4, motivo: 'Tentativa indevida' },
        ...primeiro,
      })
    ).status,
  ).toBe(404);
  for (const alteracao of [
    { rota, corpo: { revisao: 4, calculo, admissaoEsperada: '1980-01-01', motivo: 'Tentativa' } },
    {
      rota: `${rota}/blocos`,
      corpo: { revisao: 4, blocos: [{ ...bloco, texto: 'Alteração' }], motivo: 'Tentativa' },
    },
    { rota: `${rota}/processo`, corpo: { revisao: 4, processo: '4321/8765', motivo: 'Tentativa' } },
  ]) {
    expect((await requisitarApi(portaHttps, caPem, { metodo: 'PATCH', ...alteracao, ...autor })).status).toBe(409);
    expect((await requisitarApi(portaHttps, caPem, { metodo: 'PATCH', ...alteracao, ...primeiro })).status).toBe(409);
  }
}

/** O aplicativo não consegue alterar no banco a entrada, o processo, a confirmação, os períodos nem os blocos. */
export async function conferirRascunhoEncaminhadoImutavel(contexto: Contexto) {
  const { ambiente, bloco, rascunho } = contexto;
  const aplicativo = await conectarBanco(ambiente, 'aplicativo');
  try {
    await aplicativo.query('BEGIN');
    await rejeitarSql(
      aplicativo,
      'UPDATE documentos.documento SET entrada_cifrada = $1 WHERE id = $2',
      [Buffer.from('alteração fictícia'), rascunho.id],
      '55000',
    );
    await rejeitarSql(
      aplicativo,
      'UPDATE documentos.documento SET processo_cifrado = $1 WHERE id = $2',
      [Buffer.from('alteração fictícia'), rascunho.id],
      '55000',
    );
    await rejeitarSql(
      aplicativo,
      'UPDATE documentos.documento SET confirmacao_inicio_cifrada = $1 WHERE id = $2',
      [Buffer.from('confirmação fictícia'), rascunho.id],
      '55000',
    );
    await rejeitarSql(
      aplicativo,
      'UPDATE documentos.documento_periodo SET fim = fim WHERE documento_id = $1',
      [rascunho.id],
      '55000',
    );
    await rejeitarSql(
      aplicativo,
      'UPDATE documentos.documento_bloco SET ativo = false WHERE id = $1',
      [bloco.id],
      '55000',
    );
    await aplicativo.query('ROLLBACK');
  } finally {
    await aplicativo.end();
  }
}

/** Se o destinatário deixa de ser coordenador, ele só consulta, e o autor vê o destinatário indisponível. */
export async function conferirDestinatarioSemPerfil(contexto: Contexto) {
  const { autor, cliente, destinatarioId, primeiro, rota, rotaPreconferencia } = contexto;
  const { portaHttps } = contexto.ambiente;
  await cliente.query("UPDATE seguranca.usuario SET papel = 'analista' WHERE id = $1", [destinatarioId]);
  try {
    expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: primeiro.cookie })).status).toBe(200);
    expect(
      (
        await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: rotaPreconferencia,
          cookie: primeiro.cookie,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `${rota}/dados-previa`,
          cookie: primeiro.cookie,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: '/api/v1/documentos/encaminhados',
          cookie: primeiro.cookie,
        })
      ).status,
    ).toBe(403);
    const indisponivel = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: autor.cookie });
    expect(rascunhoDofSchema.parse(JSON.parse(indisponivel.corpo)).encaminhamento?.destinatarioDisponivel).toBe(false);
  } finally {
    await cliente.query("UPDATE seguranca.usuario SET papel = 'coordenador' WHERE id = $1", [destinatarioId]);
  }
}
