import { paginaRascunhosDofSchema, rascunhoDofSchema } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { conectarBanco } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirPermissoesDoCalculo } from './calculo-permissoes';
import { conferirGravacaoDuranteEscritaNaFonte } from './rascunho-gravacao-concorrente';

export type Contexto = SaidaDe<typeof conferirPermissoesDoCalculo>;
/** O que as etapas da criação compartilham: a porta, as sessões e o pedido de criação válido. */
export type CenarioCriacao = {
  portaHttps: number;
  analista: Contexto['analista'];
  admin: Contexto['admin'];
  entrada: Contexto['entrada'];
  motivo: string;
  admissaoEsperada: string;
};

export async function criarRascunhoEConferirFonteOcupada(contexto: Contexto) {
  const { admin, analista, anos, entrada, sessoes } = contexto;
  const { portaHttps } = contexto.ambiente;

  const motivo = 'Conferência fictícia das ocorrências por ano';
  const admissaoEsperada = '1980-01-01';
  const cenario: CenarioCriacao = { portaHttps, analista, admin, entrada, motivo, admissaoEsperada };
  await conferirRecusasDaCriacao(cenario);
  const rascunho = await criarEConferirRascunho(contexto, cenario);
  const coordenador = sessoes.get('coordenador');
  if (!coordenador) throw new Error('Sessão sintética de coordenador ausente.');
  await conferirAcessoAoRascunhoPorPerfil(cenario, rascunho, coordenador);

  const alterada = {
    ...entrada,
    anos: anos.map((item, indice) => (indice === 1 ? { ...item, faltas: 2 } : item)),
  };
  await conferirFonteOcupada(contexto, cenario, rascunho, alterada);
  await conferirGravacaoDuranteEscritaNaFonte(contexto, cenario, alterada);

  return { ...contexto, admissaoEsperada, alterada, coordenador, motivo, rascunho };
}

/** O admin não cria rascunho (mas lista); motivo vazio e admissão divergente são recusados. */
async function conferirRecusasDaCriacao({
  portaHttps,
  analista,
  admin,
  entrada,
  motivo,
  admissaoEsperada,
}: CenarioCriacao) {
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/documentos',
        corpo: { calculo: entrada, motivo, admissaoEsperada },
        ...admin,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: '/api/v1/documentos',
        cookie: admin.cookie,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/documentos',
        corpo: { calculo: entrada, admissaoEsperada, motivo: ' ' },
        ...analista,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/documentos',
        corpo: { calculo: entrada, motivo, admissaoEsperada: '1979-01-01' },
        ...analista,
      })
    ).status,
  ).toBe(409);
}

/** Cria o rascunho, que aparece na lista e abre com os 45 anos, sem CPF nem motivo na resposta. */
async function criarEConferirRascunho({ cpf, pessoaId, vinculoId }: Contexto, cenario: CenarioCriacao) {
  const { portaHttps, analista, entrada, motivo, admissaoEsperada } = cenario;
  const criacao = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: { calculo: entrada, motivo, admissaoEsperada },
    ...analista,
  });
  expect(criacao.status, criacao.corpo).toBe(201);
  const rascunho = rascunhoDofSchema.parse(JSON.parse(criacao.corpo));
  expect(rascunho).toMatchObject({
    pessoaId,
    vinculoId,
    status: 'rascunho',
    revisao: 1,
    entrada: { inicio: '1980-01-01', fim: '2024-12-31' },
  });
  expect(rascunho.resultado.periodo.linhas).toHaveLength(45);
  expect(criacao.corpo).not.toContain(cpf);
  expect(criacao.corpo).not.toContain(motivo);
  const listagem = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: '/api/v1/documentos',
    cookie: analista.cookie,
  });
  expect(paginaRascunhosDofSchema.parse(JSON.parse(listagem.corpo)).itens.map((item) => item.id)).toContain(
    rascunho.id,
  );
  const abertura = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${rascunho.id}`,
    cookie: analista.cookie,
  });
  expect(abertura.status, abertura.corpo).toBe(200);
  expect(rascunhoDofSchema.parse(JSON.parse(abertura.corpo)).entrada.anos).toHaveLength(45);
  return rascunho;
}

/** Decisão 030: rascunhos são consultáveis e editáveis por qualquer perfil; a revisão continua protegida. */
async function conferirAcessoAoRascunhoPorPerfil(
  { portaHttps, analista, admin, entrada, motivo, admissaoEsperada }: CenarioCriacao,
  rascunho: { id: string },
  coordenador: Contexto['analista'],
) {
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: `/api/v1/documentos/${rascunho.id}`,
        cookie: coordenador.cookie,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: `/api/v1/documentos/${rascunho.id}`,
        corpo: { calculo: entrada, motivo, admissaoEsperada, revisao: 999 },
        ...coordenador,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: `/api/v1/documentos/${rascunho.id}`,
        cookie: admin.cookie,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: `/api/v1/documentos/${rascunho.id}`,
        corpo: { calculo: entrada, motivo, admissaoEsperada, revisao: 1 },
        cookie: analista.cookie,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: `/api/v1/documentos/${rascunho.id}`,
        corpo: { calculo: entrada, motivo, admissaoEsperada, revisao: 1, status: 'emitido' },
        ...analista,
      })
    ).status,
  ).toBe(400);
}

/** Com a fonte em atualização, criar e editar dão 409 sem gravar nada, inclusive para pessoa inexistente. */
async function conferirFonteOcupada(
  { ambiente, cliente, vinculoId }: Contexto,
  { portaHttps, analista, entrada, motivo, admissaoEsperada }: CenarioCriacao,
  rascunho: { id: string },
  alterada: Contexto['entrada'],
) {
  const fonteOcupada = await conectarBanco(ambiente, 'migrador');
  try {
    await fonteOcupada.query('BEGIN');
    await fonteOcupada.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
    const antes = await cliente.query<{ total: string }>('SELECT count(*) AS total FROM documentos.documento');
    const criacaoOcupada = await requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: '/api/v1/documentos',
      corpo: { calculo: entrada, motivo, admissaoEsperada },
      ...analista,
    });
    expect(criacaoOcupada.status, criacaoOcupada.corpo).toBe(409);
    expect(criacaoOcupada.corpo).toContain('fonte está sendo atualizada');
    const edicaoOcupada = await requisitarApi(portaHttps, caPem, {
      metodo: 'PATCH',
      rota: `/api/v1/documentos/${rascunho.id}`,
      corpo: { calculo: alterada, admissaoEsperada, motivo: 'Correção sintética', revisao: 1 },
      ...analista,
    });
    expect(edicaoOcupada.status, edicaoOcupada.corpo).toBe(409);
    expect(edicaoOcupada.corpo).toContain('fonte está sendo atualizada');
    const pessoaInexistente = await requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: '/api/v1/documentos',
      corpo: {
        calculo: { ...entrada, pessoaId: randomUUID(), vinculoId: randomUUID() },
        motivo,
        admissaoEsperada,
      },
      ...analista,
    });
    expect(pessoaInexistente.status, pessoaInexistente.corpo).toBe(409);
    expect((await cliente.query<{ total: string }>('SELECT count(*) AS total FROM documentos.documento')).rows).toEqual(
      antes.rows,
    );
    expect(
      (await cliente.query('SELECT revisao FROM documentos.documento WHERE id = $1', [rascunho.id])).rows[0].revisao,
    ).toBe(1);
  } finally {
    await fonteOcupada.query('ROLLBACK');
    await fonteOcupada.end();
  }
}
