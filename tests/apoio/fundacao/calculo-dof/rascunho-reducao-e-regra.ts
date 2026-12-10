import { rascunhoDofSchema } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirEdicaoDoRascunho } from './rascunho-edicao';

export async function conferirReducaoERegraDoRascunho(contexto: SaidaDe<typeof conferirEdicaoDoRascunho>) {
  const { admissaoEsperada, alterada, analista, antesDaReducao, cliente, motivo, protetor, rascunho, reduzida } =
    contexto;
  const { portaHttps } = contexto.ambiente;

  for (const confirmados of [undefined, [2023]]) {
    const semConfirmacao = await requisitarApi(portaHttps, caPem, {
      metodo: 'PATCH',
      rota: `/api/v1/documentos/${rascunho.id}`,
      corpo: {
        calculo: reduzida,
        motivo: 'Redução fictícia do intervalo',
        admissaoEsperada,
        revisao: 3,
        ...(confirmados ? { anosRemovidosConfirmados: confirmados } : {}),
      },
      ...analista,
    });
    expect(semConfirmacao.status, semConfirmacao.corpo).toBe(400);
  }
  const reducao = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: `/api/v1/documentos/${rascunho.id}`,
    corpo: {
      calculo: reduzida,
      motivo: 'Redução fictícia do intervalo',
      admissaoEsperada,
      revisao: 3,
      anosRemovidosConfirmados: [2024],
    },
    ...analista,
  });
  expect(reducao.status, reducao.corpo).toBe(200);
  const rascunhoAtual = rascunhoDofSchema.parse(JSON.parse(reducao.corpo));
  expect(rascunhoAtual.revisao).toBe(4);
  expect(rascunhoAtual.entrada.anos).toHaveLength(44);
  const anoRemovido = await cliente.query<{
    id: string;
    valor_original_cifrado: Buffer;
    valor_novo_cifrado: Buffer;
  }>(
    `
          SELECT id, valor_original_cifrado, valor_novo_cifrado FROM documentos.ajuste_campo
          WHERE documento_id = $1 AND campo = 'anos.2024' AND valor_original_cifrado IS NOT NULL
        `,
    [rascunho.id],
  );
  expect(anoRemovido.rowCount).toBe(1);
  const registroRemovido = anoRemovido.rows[0];
  const decifrarAjuste = (campo: string, valor: Buffer): unknown =>
    JSON.parse(
      protetor
        .decifrar(valor, {
          schema: 'documentos',
          tabela: 'ajuste_campo',
          registroId: registroRemovido.id,
          campo,
        })
        .toString('utf8'),
    );
  expect(decifrarAjuste('valor_original_cifrado', registroRemovido.valor_original_cifrado)).toEqual(
    antesDaReducao.entrada.anos.find((ano) => ano.ano === 2024),
  );
  expect(decifrarAjuste('valor_novo_cifrado', registroRemovido.valor_novo_cifrado)).toBeNull();
  const periodoReduzido = await cliente.query<{ fim: string }>(
    `
          SELECT to_char(fim, 'YYYY-MM-DD') AS fim FROM documentos.documento_periodo WHERE documento_id = $1
        `,
    [rascunho.id],
  );
  expect(periodoReduzido.rows).toEqual([{ fim: '2023-12-31' }]);
  const regraAntigaId = randomUUID();
  const versaoAntiga = `anterior-ficticia-${randomUUID()}`;
  await cliente.query(
    `
          INSERT INTO documentos.regra_versao (id, codigo, versao, configuracao, evidencia, vigente_de)
          SELECT $1, r.codigo, $2, r.configuracao, r.evidencia, r.vigente_de
          FROM documentos.regra_versao r
          JOIN documentos.documento d ON d.regra_versao_id = r.id WHERE d.id = $3
        `,
    [regraAntigaId, versaoAntiga, rascunho.id],
  );
  const resultadoAntigo = {
    ...rascunhoAtual.resultado,
    regra: { ...rascunhoAtual.resultado.regra, versao: versaoAntiga },
  };
  const resultadoCifrado = protetor.cifrar(Buffer.from(JSON.stringify(resultadoAntigo)), {
    schema: 'documentos',
    tabela: 'documento',
    registroId: rascunho.id,
    campo: 'resultado_calculo_cifrado',
  });
  await cliente.query(
    'UPDATE documentos.documento SET regra_versao_id = $1, resultado_calculo_cifrado = $2 WHERE id = $3',
    [regraAntigaId, resultadoCifrado, rascunho.id],
  );
  const aberturaAntiga = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${rascunho.id}`,
    cookie: analista.cookie,
  });
  expect(rascunhoDofSchema.parse(JSON.parse(aberturaAntiga.corpo)).resultado.regra.versao).toBe(versaoAntiga);
  const edicaoRegraAntiga = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: `/api/v1/documentos/${rascunho.id}`,
    corpo: { calculo: alterada, motivo, admissaoEsperada, revisao: 4 },
    ...analista,
  });
  expect(edicaoRegraAntiga.status, edicaoRegraAntiga.corpo).toBe(409);
  expect(edicaoRegraAntiga.corpo).toContain('versão de regra');
  const aposBloqueio = await cliente.query<{
    revisao: number;
    regra_versao_id: string;
    resultado_calculo_cifrado: Buffer;
  }>('SELECT revisao, regra_versao_id, resultado_calculo_cifrado FROM documentos.documento WHERE id = $1', [
    rascunho.id,
  ]);
  expect(aposBloqueio.rows[0]).toMatchObject({
    revisao: 4,
    regra_versao_id: regraAntigaId,
    resultado_calculo_cifrado: resultadoCifrado,
  });
  const acoes = await cliente.query<{ acao: string }>('SELECT acao FROM seguranca.auditoria WHERE entidade_id = $1', [
    rascunho.id,
  ]);
  expect(acoes.rows.map((item) => item.acao)).toEqual(
    expect.arrayContaining([
      'rascunho_criado',
      'rascunho_aberto',
      'rascunho_editado',
      'rascunho_conflito',
      'rascunho_regra_incompativel',
      'rascunho_admissao_alterada',
    ]),
  );

  return contexto;
}
