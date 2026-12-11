import {
  paginaCoordenadoresDofSchema,
  paginaEncaminhamentosDofSchema,
  preconferenciaDofSchema,
  rascunhoDofSchema,
} from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import { iniciarServico, portaLivre } from '../processos';
import type { conferirRegraELeituraConcorrente } from './regra-e-leitura-concorrente';
import {
  conferirConsultaEEdicaoBloqueadas,
  conferirDestinatarioSemPerfil,
  conferirLeituraPeloDestinatario,
  conferirRascunhoEncaminhadoImutavel,
} from './recebido-leitura-e-bloqueios';

export type Contexto = SaidaDe<typeof conferirRegraELeituraConcorrente>;

export async function encaminharEConferirRecebidos(contexto: Contexto) {
  await conferirPreconferenciaSemMascaraValida(contexto);
  await conferirAcessoAoEncaminhamento(contexto);
  await conferirCandidatosEDestinatariosInvalidos(contexto);
  await encaminharEConferirListas(contexto);
  await conferirLeituraPeloDestinatario(contexto);
  await conferirConsultaEEdicaoBloqueadas(contexto);
  await conferirRascunhoEncaminhadoImutavel(contexto);
  await conferirDestinatarioSemPerfil(contexto);
  return contexto;
}

/** Sem máscara configurada ou com máscara incompatível, a pré-conferência traz o bloqueio correspondente. */
async function conferirPreconferenciaSemMascaraValida(contexto: Contexto) {
  const { autor, config, rotaPreconferencia } = contexto;
  const { temporario } = contexto.ambiente;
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
}

/** A lista de encaminhados exige sessão de coordenador; encaminhar exige CSRF. */
async function conferirAcessoAoEncaminhamento(contexto: Contexto) {
  const { autor, pedido, rota } = contexto;
  const { portaHttps } = contexto.ambiente;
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
}

/** Os candidatos são só coordenadores; destinatário inválido ou status embutido são recusados; outro analista não acha. */
async function conferirCandidatosEDestinatariosInvalidos(contexto: Contexto) {
  const { autor, destinatarioId, outroCoordenadorId, pedido, porChave, rota, sessao } = contexto;
  const { portaHttps } = contexto.ambiente;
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
}

/** O autor encaminha (revisão 4); o documento aparece só nos recebidos do destinatário. */
async function encaminharEConferirListas(contexto: Contexto) {
  const { autor, destinatarioId, pedido, primeiro, rascunho, rota, segundo } = contexto;
  const { portaHttps } = contexto.ambiente;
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
}
