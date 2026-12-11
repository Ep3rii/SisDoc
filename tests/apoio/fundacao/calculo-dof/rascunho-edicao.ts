import { rascunhoDofSchema } from '@sisdoc/contratos';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { criarRascunhoEConferirFonteOcupada } from './rascunho-criacao-e-fonte-ocupada';

type Contexto = SaidaDe<typeof criarRascunhoEConferirFonteOcupada>;

export async function conferirEdicaoDoRascunho(contexto: Contexto) {
  const { analista, rascunho } = contexto;
  const { portaHttps } = contexto.ambiente;

  await editarEConferirRevisao(contexto);
  await conferirConflitoDeAdmissaoNaFonte(contexto);
  const rascunhoPosterior = await criarPosteriorEAtualizarAdmissao(contexto);
  await conferirEdicoesSimultaneas(contexto);
  await conferirEdicaoCifradaSemEmissao(contexto);

  const ultimo = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${rascunho.id}`,
    cookie: analista.cookie,
  });
  const antesDaReducao = rascunhoDofSchema.parse(JSON.parse(ultimo.corpo));
  const reduzida = {
    ...antesDaReducao.entrada,
    fim: '2023-12-31',
    anos: antesDaReducao.entrada.anos.filter((ano) => ano.ano !== 2024),
  };
  return { ...contexto, antesDaReducao, rascunhoPosterior, reduzida };
}

/** A edição com a revisão atual passa (revisão 2); revisão antiga e admissão divergente dão conflito. */
async function editarEConferirRevisao({
  admissaoEsperada,
  alterada,
  analista,
  entrada,
  motivo,
  rascunho,
  ambiente,
}: Contexto) {
  const { portaHttps } = ambiente;
  const edicao = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: `/api/v1/documentos/${rascunho.id}`,
    corpo: { calculo: alterada, admissaoEsperada, motivo: 'Correção sintética', revisao: 1 },
    ...analista,
  });
  expect(edicao.status, edicao.corpo).toBe(200);
  const revisado = rascunhoDofSchema.parse(JSON.parse(edicao.corpo));
  expect(revisado.revisao).toBe(2);
  expect(revisado.resultado.totais.contribuicaoMunicipio).toBe(16435);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: `/api/v1/documentos/${rascunho.id}`,
        corpo: { calculo: entrada, motivo, admissaoEsperada, revisao: 1 },
        ...analista,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: `/api/v1/documentos/${rascunho.id}`,
        corpo: { calculo: entrada, motivo, admissaoEsperada: '1979-01-01', revisao: 2 },
        ...analista,
      })
    ).status,
  ).toBe(409);
}

/** Com a admissão da fonte alterada, o rascunho abre com a nova admissão e a edição antiga dá conflito. */
async function conferirConflitoDeAdmissaoNaFonte(contexto: Contexto) {
  const { admissaoEsperada, analista, cliente, entrada, motivo, rascunho, vinculoId } = contexto;
  const { portaHttps } = contexto.ambiente;
  await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
  try {
    const fonteAlterada = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: `/api/v1/documentos/${rascunho.id}`,
      cookie: analista.cookie,
    });
    const abertoComFonteAlterada = rascunhoDofSchema.parse(JSON.parse(fonteAlterada.corpo));
    expect(abertoComFonteAlterada.admissao).toBe('1981-01-01');
    expect(abertoComFonteAlterada.resultado.admissaoConsiderada).toBe('1980-01-01');
    const conflitoAdmissao = await requisitarApi(portaHttps, caPem, {
      metodo: 'PATCH',
      rota: `/api/v1/documentos/${rascunho.id}`,
      corpo: { calculo: entrada, motivo, admissaoEsperada, revisao: 2 },
      ...analista,
    });
    expect(conflitoAdmissao.status, conflitoAdmissao.corpo).toBe(409);
  } finally {
    await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
  }
}

/** Cria um rascunho posterior e atualiza a admissão dele pelo coordenador, com o ajuste cifrado. */
async function criarPosteriorEAtualizarAdmissao(contexto: Contexto) {
  const { admissaoEsperada, analista, anos, entrada, motivo } = contexto;
  const { portaHttps } = contexto.ambiente;
  const entradaPosterior = {
    ...entrada,
    inicio: '2000-01-01',
    fim: '2000-12-31',
    anos: [anos[20]],
    acumuladoAnterior: { ts: 0, pf: 0, origem: 'Conferência sintética' },
  };
  const criadoPosterior = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: { calculo: entradaPosterior, motivo, admissaoEsperada },
    ...analista,
  });
  expect(criadoPosterior.status, criadoPosterior.corpo).toBe(201);
  const rascunhoPosterior = rascunhoDofSchema.parse(JSON.parse(criadoPosterior.corpo));
  await atualizarAdmissaoDoPosterior(contexto, rascunhoPosterior, entradaPosterior);
  return rascunhoPosterior;
}

/** O coordenador aceita a nova admissão da fonte; o ajuste guarda os dois valores cifrados. */
async function atualizarAdmissaoDoPosterior(
  { cliente, coordenador, vinculoId, ambiente }: Contexto,
  rascunhoPosterior: { id: string },
  entradaPosterior: object,
) {
  const { portaHttps } = ambiente;
  await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
  try {
    const atualizacaoAdmissao = await requisitarApi(portaHttps, caPem, {
      metodo: 'PATCH',
      rota: `/api/v1/documentos/${rascunhoPosterior.id}`,
      corpo: {
        calculo: entradaPosterior,
        motivo: 'Revisão da admissão fictícia',
        admissaoEsperada: '1981-01-01',
        revisao: 1,
      },
      ...coordenador,
    });
    expect(atualizacaoAdmissao.status, atualizacaoAdmissao.corpo).toBe(200);
    const atualizado = rascunhoDofSchema.parse(JSON.parse(atualizacaoAdmissao.corpo));
    expect(atualizado.revisao).toBe(2);
    expect(atualizado.resultado.admissaoConsiderada).toBe('1981-01-01');
    const ajusteAdmissao = await cliente.query<{ valor_original_cifrado: Buffer; valor_novo_cifrado: Buffer }>(
      `
            SELECT valor_original_cifrado, valor_novo_cifrado FROM documentos.ajuste_campo
            WHERE documento_id = $1 AND campo = 'admissao_considerada'
          `,
      [rascunhoPosterior.id],
    );
    expect(ajusteAdmissao.rowCount).toBe(1);
    expect(ajusteAdmissao.rows[0].valor_original_cifrado.includes(Buffer.from('1980-01-01'))).toBe(false);
    expect(ajusteAdmissao.rows[0].valor_novo_cifrado.includes(Buffer.from('1981-01-01'))).toBe(false);
  } finally {
    await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
  }
}

/** Duas edições simultâneas na mesma revisão: uma passa e a outra dá conflito. */
async function conferirEdicoesSimultaneas({ admissaoEsperada, analista, anos, entrada, rascunho, ambiente }: Contexto) {
  const { portaHttps } = ambiente;
  const simultaneas = await Promise.all(
    [3, 4].map((faltas) =>
      requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: `/api/v1/documentos/${rascunho.id}`,
        corpo: {
          calculo: { ...entrada, anos: anos.map((item, indice) => (indice === 1 ? { ...item, faltas } : item)) },
          motivo: 'Concorrência sintética',
          admissaoEsperada,
          revisao: 2,
        },
        ...analista,
      }),
    ),
  );
  expect(simultaneas.map((resposta) => resposta.status).sort()).toEqual([200, 409]);
}

/** O rascunho fica na revisão 3 com entrada, resultado e motivos cifrados, e nada é emitido. */
async function conferirEdicaoCifradaSemEmissao({ cliente, estadoAntes, motivo, protetor, rascunho }: Contexto) {
  const persistido = await cliente.query<{
    status: string;
    revisao: number;
    entrada_cifrada: Buffer;
    resultado_calculo_cifrado: Buffer;
  }>(
    `
          SELECT status, revisao, entrada_cifrada, resultado_calculo_cifrado
          FROM documentos.documento WHERE id = $1
        `,
    [rascunho.id],
  );
  expect(persistido.rows[0]).toMatchObject({ status: 'rascunho', revisao: 3 });
  expect(persistido.rows[0].entrada_cifrada.includes(Buffer.from('faltas'))).toBe(false);
  expect(persistido.rows[0].resultado_calculo_cifrado.includes(Buffer.from('contribuicaoMunicipio'))).toBe(false);
  const ajustes = await cliente.query<{ id: string; campo: string; motivo_cifrado: Buffer }>(
    `
          SELECT id, campo, motivo_cifrado FROM documentos.ajuste_campo WHERE documento_id = $1
        `,
    [rascunho.id],
  );
  expect(ajustes.rows.filter((item) => item.campo.startsWith('anos.'))).toHaveLength(47);
  const ajusteInicial = ajustes.rows.find((item) => item.campo === 'periodo.inicio');
  if (!ajusteInicial) throw new Error('Ajuste inicial sintético ausente.');
  expect(ajusteInicial.motivo_cifrado.includes(Buffer.from(motivo))).toBe(false);
  const motivoDecifrado = protetor
    .decifrar(ajusteInicial.motivo_cifrado, {
      schema: 'documentos',
      tabela: 'ajuste_campo',
      registroId: ajusteInicial.id,
      campo: 'motivo_cifrado',
    })
    .toString('utf8');
  expect(JSON.parse(motivoDecifrado)).toBe(motivo);
  expect((await cliente.query('SELECT count(*) FROM documentos.emissao')).rows[0].count).toBe(
    estadoAntes.rows[0].emissoes,
  );
}
