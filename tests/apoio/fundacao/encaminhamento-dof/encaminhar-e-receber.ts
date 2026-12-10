import {
  dadosFontePreviaDofSchema,
  paginaCoordenadoresDofSchema,
  paginaEncaminhamentosDofSchema,
  preconferenciaDofSchema,
  rascunhoDofSchema,
} from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from 'vitest';
import { conectarBanco, rejeitarSql } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import { iniciarServico, portaLivre } from '../processos';
import type { conferirRegraELeituraConcorrente } from './regra-e-leitura-concorrente';

export async function encaminharEConferirRecebidos(contexto: SaidaDe<typeof conferirRegraELeituraConcorrente>) {
  const {
    ambiente,
    autor,
    bloco,
    calculo,
    cliente,
    config,
    cpf,
    destinatarioId,
    outroCoordenadorId,
    pedido,
    porChave,
    primeiro,
    rascunho,
    rota,
    rotaPreconferencia,
    segundo,
    sessao,
    verificar,
  } = contexto;
  const { portaHttps, temporario } = contexto.ambiente;

  for (const caso of [
    { nome: 'sem-mascara', processos: undefined, bloqueio: 'mascaras_ausentes' },
    { nome: 'mascara-incompativel', processos: { mascaras: ['##-####'] }, bloqueio: 'processo_invalido' },
  ]) {
    const portaAlternativa = await portaLivre();
    const arquivoAlternativo = path.join(temporario, `config-preconferencia-${caso.nome}.json`);
    await writeFile(
      arquivoAlternativo,
      JSON.stringify({ ...config, porta: portaAlternativa, processos: caso.processos }),
    );
    const encerrarAlternativo = await iniciarServico(portaAlternativa, caPem, arquivoAlternativo);
    try {
      const respostaAlternativa = await requisitarApi(portaAlternativa, caPem, {
        metodo: 'GET',
        rota: rotaPreconferencia,
        cookie: autor.cookie,
      });
      expect(respostaAlternativa.status, respostaAlternativa.corpo).toBe(200);
      expect(
        preconferenciaDofSchema.parse(JSON.parse(respostaAlternativa.corpo)).bloqueios.map((item) => item.codigo),
      ).toContain(caso.bloqueio);
    } finally {
      await encerrarAlternativo();
    }
  }
  expect(
    (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/documentos/encaminhados' })).status,
  ).toBe(401);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: '/api/v1/documentos/encaminhados',
        cookie: autor.cookie,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/encaminhar`,
        corpo: pedido,
        cookie: autor.cookie,
      })
    ).status,
  ).toBe(403);
  const candidatos = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: '/api/v1/documentos/coordenadores?limite=50',
    cookie: autor.cookie,
  });
  expect(candidatos.status, candidatos.corpo).toBe(200);
  const coordenadores = paginaCoordenadoresDofSchema.parse(JSON.parse(candidatos.corpo)).itens;
  expect(coordenadores.map((item) => item.id)).toEqual(expect.arrayContaining([destinatarioId, outroCoordenadorId]));
  expect(coordenadores.map((item) => item.id)).not.toContain(porChave('outro-analista').id);
  for (const invalido of [
    { ...pedido, destinatarioId: porChave('outro-analista').id },
    { ...pedido, destinatarioId: porChave('autor').id },
    { ...pedido, destinatarioId: randomUUID() },
    { ...pedido, status: 'conferido' },
  ]) {
    expect(
      (
        await requisitarApi(portaHttps, caPem, {
          metodo: 'POST',
          rota: `${rota}/encaminhar`,
          corpo: invalido,
          ...autor,
        })
      ).status,
    ).toBe(400);
  }
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/encaminhar`,
        corpo: pedido,
        ...sessao('outro-analista'),
      })
    ).status,
  ).toBe(404);
  const enviado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `${rota}/encaminhar`,
    corpo: pedido,
    ...autor,
  });
  expect(enviado.status, enviado.corpo).toBe(201);
  expect(rascunhoDofSchema.parse(JSON.parse(enviado.corpo))).toMatchObject({
    status: 'rascunho',
    revisao: 4,
    encaminhamento: { destinatarioId, destinatarioDisponivel: true },
  });
  const recebidos = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: '/api/v1/documentos/encaminhados',
    cookie: primeiro.cookie,
  });
  expect(paginaEncaminhamentosDofSchema.parse(JSON.parse(recebidos.corpo)).itens.map((item) => item.id)).toContain(
    rascunho.id,
  );
  const outrosRecebidos = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: '/api/v1/documentos/encaminhados',
    cookie: segundo.cookie,
  });
  expect(
    paginaEncaminhamentosDofSchema.parse(JSON.parse(outrosRecebidos.corpo)).itens.map((item) => item.id),
  ).not.toContain(rascunho.id);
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
  // Decisão 030: outros perfis consultam o rascunho; a edição segue bloqueada pelo encaminhamento ativo (409).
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
  return contexto;
}
