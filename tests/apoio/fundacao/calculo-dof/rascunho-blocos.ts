import { rascunhoDofSchema } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirReducaoERegraDoRascunho } from './rascunho-reducao-e-regra';

export async function conferirBlocosDoRascunho(contexto: SaidaDe<typeof conferirReducaoERegraDoRascunho>) {
  const {
    admissaoEsperada,
    analista,
    cliente,
    coordenador,
    entrada,
    motivo,
    pessoaId,
    protetor,
    rascunhoPosterior,
    vinculoId,
  } = contexto;
  const { portaHttps } = contexto.ambiente;

  const criacaoBlocos = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: { calculo: entrada, motivo, admissaoEsperada },
    ...analista,
  });
  expect(criacaoBlocos.status, criacaoBlocos.corpo).toBe(201);
  const rascunhoBlocos = rascunhoDofSchema.parse(JSON.parse(criacaoBlocos.corpo));
  expect(rascunhoBlocos.blocos).toEqual([]);
  const rotaBlocos = `/api/v1/documentos/${rascunhoBlocos.id}/blocos`;
  const rotaPrevia = `/api/v1/documentos/${rascunhoBlocos.id}/previa`;
  const rotaDadosPrevia = `/api/v1/documentos/${rascunhoBlocos.id}/dados-previa`;
  const nomeMaePrevia = 'Mãe fictícia <script>não executar</script>';
  const cifraMaePrevia = protetor.cifrar(Buffer.from(nomeMaePrevia, 'utf8'), {
    schema: 'nucleo',
    tabela: 'pessoa',
    registroId: pessoaId,
    campo: 'nome_mae_cifrado',
  });
  await cliente.query("UPDATE nucleo.pessoa SET data_nascimento = '1960-05-04', nome_mae_cifrado = $1 WHERE id = $2", [
    cifraMaePrevia,
    pessoaId,
  ]);
  await cliente.query(
    `
          UPDATE nucleo.vinculo SET regime_juridico = 'Regime fictício', cargo_descricao = 'Cargo <b>fictício</b>',
            referencia = 'UNICA', orgao = 'Órgão & fictício' WHERE id = $1
        `,
    [vinculoId],
  );
  const primeiroBloco = {
    id: randomUUID(),
    codigo: 'contratacao',
    ativo: true,
    texto: 'Texto contratual fictício',
  };
  const segundoBloco = {
    id: randomUUID(),
    codigo: 'progressao',
    ativo: true,
    texto:
      '<script>window.top.intrusao=1</script> {{nome}} {{cpf}} {{nascimento}} {{nome_mae}} ' +
      '{{regime_juridico}} {{cargo}} {{referencia}} {{orgao}}',
  };
  const motivoBlocos = 'Motivo sintético dos blocos';
  const proposta = { revisao: 1, motivo: motivoBlocos, blocos: [primeiroBloco, segundoBloco] };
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
  const blocosCriados = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: rotaBlocos,
    corpo: proposta,
    ...analista,
  });
  expect(blocosCriados.status, blocosCriados.corpo).toBe(200);
  const comBlocos = rascunhoDofSchema.parse(JSON.parse(blocosCriados.corpo));
  expect(comBlocos.revisao).toBe(2);
  expect(comBlocos.blocos).toEqual([primeiroBloco, segundoBloco]);
  const protegidos = await cliente.query<{ id: string; texto_final_cifrado: Buffer }>(
    `
          SELECT id, texto_final_cifrado FROM documentos.documento_bloco WHERE documento_id = $1 ORDER BY ordem
        `,
    [rascunhoBlocos.id],
  );
  expect(protegidos.rows).toHaveLength(2);
  for (const [indice, protegido] of protegidos.rows.entries()) {
    const esperado = proposta.blocos[indice];
    expect(protegido.texto_final_cifrado.includes(Buffer.from(esperado.texto))).toBe(false);
    expect(
      JSON.parse(
        protetor
          .decifrar(protegido.texto_final_cifrado, {
            schema: 'documentos',
            tabela: 'documento_bloco',
            registroId: protegido.id,
            campo: 'texto_final_cifrado',
          })
          .toString('utf8'),
      ),
    ).toBe(esperado.texto);
  }
  const ajustesBlocos = await cliente.query<{
    id: string;
    campo: string;
    valor_novo_cifrado: Buffer;
    motivo_cifrado: Buffer;
  }>(
    `
          SELECT id, campo, valor_novo_cifrado, motivo_cifrado FROM documentos.ajuste_campo
          WHERE documento_id = $1 AND campo LIKE 'blocos.%'
        `,
    [rascunhoBlocos.id],
  );
  expect(ajustesBlocos.rows).toHaveLength(2);
  for (const ajuste of ajustesBlocos.rows) {
    expect(ajuste.motivo_cifrado.includes(Buffer.from(motivoBlocos))).toBe(false);
    expect(ajuste.valor_novo_cifrado.includes(Buffer.from('texto'))).toBe(false);
    expect(
      JSON.parse(
        protetor
          .decifrar(ajuste.motivo_cifrado, {
            schema: 'documentos',
            tabela: 'ajuste_campo',
            registroId: ajuste.id,
            campo: 'motivo_cifrado',
          })
          .toString('utf8'),
      ),
    ).toBe(motivoBlocos);
  }
  const reordenados = [segundoBloco, { ...primeiroBloco, ativo: false }];
  const reordenacao = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: rotaBlocos,
    corpo: { revisao: 2, motivo: motivoBlocos, blocos: reordenados },
    ...analista,
  });
  expect(reordenacao.status, reordenacao.corpo).toBe(200);
  expect(rascunhoDofSchema.parse(JSON.parse(reordenacao.corpo))).toMatchObject({
    revisao: 3,
    blocos: reordenados,
  });
  for (const invalido of [
    { revisao: 3, motivo: motivoBlocos, blocos: [segundoBloco] },
    { revisao: 3, motivo: motivoBlocos, blocos: [{ ...segundoBloco, codigo: 'complementares' }, reordenados[1]] },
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
        rota: `/api/v1/documentos/${rascunhoPosterior.id}/blocos`,
        corpo: { revisao: 2, motivo: motivoBlocos, blocos: [primeiroBloco] },
        ...analista,
      })
    ).status,
  ).toBe(409);
  return {
    ...contexto,
    cifraMaePrevia,
    motivoBlocos,
    nomeMaePrevia,
    primeiroBloco,
    rascunhoBlocos,
    reordenados,
    rotaBlocos,
    rotaDadosPrevia,
    rotaPrevia,
    segundoBloco,
  };
}
