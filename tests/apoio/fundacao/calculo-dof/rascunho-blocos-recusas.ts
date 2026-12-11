import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import { requisitarApi } from '../http';

// Recusas da edição dos blocos do rascunho: acesso, propostas inválidas, revisões antigas e lotação.

export type Sessao = { cookie: string; csrf: string };

export type Bloco = { id: string; codigo: string; ativo: boolean; texto: string };

export type PropostaBlocos = { revisao: number; motivo: string; blocos: Bloco[] };

/** O que as etapas dos blocos compartilham: a sessão do analista, a rota e a proposta inicial. */
export type CenarioBlocos = {
  portaHttps: number;
  analista: Sessao;
  rotaBlocos: string;
  motivoBlocos: string;
  proposta: PropostaBlocos;
  primeiroBloco: Bloco;
  segundoBloco: Bloco;
};

/** Prévia exige sessão (o coordenador lê); blocos exigem CSRF e origem válida. */
export async function conferirAcessoAPreviaEAosBlocos(
  { portaHttps, analista, rotaBlocos, proposta }: CenarioBlocos,
  { rotaPrevia, rotaDadosPrevia }: { rotaPrevia: string; rotaDadosPrevia: string },
  coordenador: Sessao,
) {
  expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaPrevia })).status).toBe(401);
  expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaDadosPrevia })).status).toBe(401);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: rotaPrevia,
        cookie: coordenador.cookie,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: rotaDadosPrevia,
        cookie: coordenador.cookie,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaBlocos,
        corpo: proposta,
        cookie: analista.cookie,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaBlocos,
        corpo: proposta,
        ...analista,
        origem: 'https://origem-invalida.local',
      })
    ).status,
  ).toBe(403);
}

/** Motivo vazio, bloco repetido, caractere de controle e status embutido são recusados. */
export async function conferirPropostasInvalidas({
  portaHttps,
  analista,
  rotaBlocos,
  proposta,
  primeiroBloco,
}: CenarioBlocos) {
  for (const invalido of [
    { ...proposta, motivo: ' ' },
    { ...proposta, blocos: [primeiroBloco, primeiroBloco] },
    { ...proposta, blocos: [{ ...primeiroBloco, texto: 'inválido\u0000' }] },
    { ...proposta, status: 'emitido' },
  ]) {
    expect(
      (
        await requisitarApi(portaHttps, caPem, {
          metodo: 'PATCH',
          rota: rotaBlocos,
          corpo: invalido,
          ...analista,
        })
      ).status,
    ).toBe(400);
  }
}

/** Revisões antigas são recusadas com conflito, mesmo repetindo a proposta atual. */
export async function conferirConflitosDeRevisao(
  { portaHttps, analista, rotaBlocos, motivoBlocos, proposta }: CenarioBlocos,
  reordenados: Bloco[],
) {
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaBlocos,
        corpo: { ...proposta, revisao: 2 },
        ...analista,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaBlocos,
        corpo: { revisao: 3, motivo: motivoBlocos, blocos: reordenados },
        ...analista,
      })
    ).status,
  ).toBe(409);
}

/** A proposta máxima ainda cabe no corpo e só esbarra na revisão; blocos de outro rascunho também conflitam. */
export async function conferirLotacaoEOutroRascunho(
  { portaHttps, analista, motivoBlocos, primeiroBloco, rotaBlocos }: CenarioBlocos,
  rascunhoPosteriorId: string,
) {
  const lotacao = {
    revisao: 999,
    motivo: '界'.repeat(2000),
    blocos: Array.from({ length: 200 }, (_, indice) => ({
      id: randomUUID(),
      codigo: 'complementares',
      ativo: true,
      texto: '界'.repeat(indice === 0 || indice === 1 ? 7000 : indice === 2 ? 6000 : 0),
    })),
  };
  expect(Buffer.byteLength(JSON.stringify(lotacao), 'utf8')).toBeLessThan(100 * 1024);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: rotaBlocos,
        corpo: lotacao,
        ...analista,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: `/api/v1/documentos/${rascunhoPosteriorId}/blocos`,
        corpo: { revisao: 2, motivo: motivoBlocos, blocos: [primeiroBloco] },
        ...analista,
      })
    ).status,
  ).toBe(409);
}
