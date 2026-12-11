import { rascunhoDofSchema } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirReducaoERegraDoRascunho } from './rascunho-reducao-e-regra';
import {
  type Bloco,
  type CenarioBlocos,
  conferirAcessoAPreviaEAosBlocos,
  conferirConflitosDeRevisao,
  conferirLotacaoEOutroRascunho,
  conferirPropostasInvalidas,
} from './rascunho-blocos-recusas';

type Contexto = SaidaDe<typeof conferirReducaoERegraDoRascunho>;
export async function conferirBlocosDoRascunho(contexto: Contexto) {
  const { admissaoEsperada, analista, coordenador, entrada, motivo } = contexto;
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
  const { nomeMaePrevia, cifraMaePrevia } = await gravarDadosDaPrevia(contexto);
  const { primeiroBloco, segundoBloco } = montarBlocosPropostos();
  const motivoBlocos = 'Motivo sintético dos blocos';
  const proposta = { revisao: 1, motivo: motivoBlocos, blocos: [primeiroBloco, segundoBloco] };
  const cenario: CenarioBlocos = {
    portaHttps,
    analista,
    rotaBlocos,
    motivoBlocos,
    proposta,
    primeiroBloco,
    segundoBloco,
  };
  await conferirAcessoAPreviaEAosBlocos(cenario, { rotaPrevia, rotaDadosPrevia }, coordenador);
  await conferirPropostasInvalidas(cenario);
  await gravarEConferirBlocosCifrados(contexto, cenario, rascunhoBlocos.id);
  await conferirAjustesCifradosDosBlocos(contexto, motivoBlocos, rascunhoBlocos.id);
  const reordenados = await reordenarEConferirBlocos(cenario);
  await conferirConflitosDeRevisao(cenario, reordenados);
  await conferirLotacaoEOutroRascunho(cenario, contexto.rascunhoPosterior.id);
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

/** Grava na fonte a data de nascimento, a mãe cifrada e campos do vínculo com marcação, para a prévia. */
async function gravarDadosDaPrevia({ cliente, pessoaId, protetor, vinculoId }: Contexto) {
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
  return { nomeMaePrevia, cifraMaePrevia };
}

/** Um bloco contratual simples e outro com script e todos os marcadores da prévia. */
function montarBlocosPropostos(): { primeiroBloco: Bloco; segundoBloco: Bloco } {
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
  return { primeiroBloco, segundoBloco };
}

/** Grava os blocos (revisão 2) e confere que o texto fica cifrado no banco e decifra para o proposto. */
async function gravarEConferirBlocosCifrados(
  { cliente, protetor }: Contexto,
  cenario: CenarioBlocos,
  documentoId: string,
) {
  const { portaHttps, analista, rotaBlocos, proposta, primeiroBloco, segundoBloco } = cenario;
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
    [documentoId],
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
}

/** Cada bloco gera um ajuste com valor e motivo cifrados. */
async function conferirAjustesCifradosDosBlocos(
  { cliente, protetor }: Contexto,
  motivoBlocos: string,
  documentoId: string,
) {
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
    [documentoId],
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
}

/** Reordena e desativa o primeiro bloco (revisão 3); recusa remover ou trocar o código de um bloco. */
async function reordenarEConferirBlocos({
  portaHttps,
  analista,
  rotaBlocos,
  motivoBlocos,
  primeiroBloco,
  segundoBloco,
}: CenarioBlocos): Promise<Bloco[]> {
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
  return reordenados;
}
