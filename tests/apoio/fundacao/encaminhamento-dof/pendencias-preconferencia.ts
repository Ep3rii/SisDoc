import { preconferenciaDofSchema, rascunhoDofSchema } from '@sisdoc/contratos';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirRascunhoEAdminDoEncaminhamento } from './preparacao-e-admin';

export async function conferirPendenciasDaPreconferencia(
  contexto: SaidaDe<typeof conferirRascunhoEAdminDoEncaminhamento>,
) {
  const { autor, bloco, calculo, cpf, porChave, primeiro, rascunho } = contexto;
  const { portaHttps } = contexto.ambiente;

  const rota = `/api/v1/documentos/${rascunho.id}`;
  const destinatarioId = porChave('primeiro-coordenador').id;
  const outroCoordenadorId = porChave('segundo-coordenador').id;
  const pedido = { revisao: 3, destinatarioId };
  const rotaPreconferencia = `${rota}/preconferencia`;
  const verificar = async (cookie = autor.cookie) => {
    const resposta = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaPreconferencia, cookie });
    expect(resposta.status, resposta.corpo).toBe(200);
    expect(resposta.corpo).not.toContain(cpf);
    expect(resposta.corpo).not.toContain(bloco.texto);
    return preconferenciaDofSchema.parse(JSON.parse(resposta.corpo));
  };
  expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaPreconferencia })).status).toBe(401);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: rotaPreconferencia,
        cookie: primeiro.cookie,
      })
    ).status,
  ).toBe(404);
  const relatorioInicial = await verificar();
  expect(relatorioInicial).toMatchObject({
    documentoId: rascunho.id,
    revisao: 3,
    status: 'nao_conferido',
    conferenciaDisponivel: true,
  });
  expect(relatorioInicial.bloqueios.map((item) => item.codigo)).toEqual(
    expect.arrayContaining(['variaveis_ausentes', 'variaveis_malformadas', 'campos_referencia_ausentes']),
  );
  for (const codigo of [
    'cpf_indisponivel',
    'cpf_invalido',
    'cpf_hash_inconsistente',
    'matricula_inconsistente',
    'admissao_ausente',
    'admissao_alterada',
    'periodo_inconsistente',
    'regra_incompativel',
    'calculo_invalido',
    'calculo_divergente',
    'processo_ausente',
    'mascaras_ausentes',
    'processo_invalido',
  ])
    expect(relatorioInicial.bloqueios.map((item) => item.codigo)).not.toContain(codigo);
  expect(relatorioInicial.avisos.map((item) => item.codigo)).toEqual(
    expect.arrayContaining(['aprovacao_modelo_nao_verificada', 'regra_provisoria', 'dados_sem_data']),
  );

  const semProcesso = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: { calculo, admissaoEsperada: '1980-01-01', motivo: 'Segundo rascunho fictício' },
    ...autor,
  });
  expect(semProcesso.status, semProcesso.corpo).toBe(201);
  const idSemProcesso = rascunhoDofSchema.parse(JSON.parse(semProcesso.corpo)).id;
  const relatorioSemProcesso = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${idSemProcesso}/preconferencia`,
    cookie: autor.cookie,
  });
  expect(relatorioSemProcesso.status, relatorioSemProcesso.corpo).toBe(200);
  expect(
    preconferenciaDofSchema.parse(JSON.parse(relatorioSemProcesso.corpo)).bloqueios.map((item) => item.codigo),
  ).toContain('processo_ausente');
  const ajustado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: {
      calculo: { ...calculo, inicio: '1979-01-01' },
      admissaoEsperada: '1980-01-01',
      motivo: 'Início fictício ajustado',
    },
    ...autor,
  });
  expect(ajustado.status, ajustado.corpo).toBe(201);
  const idAjustado = rascunhoDofSchema.parse(JSON.parse(ajustado.corpo)).id;
  const relatorioAjustado = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${idAjustado}/preconferencia`,
    cookie: autor.cookie,
  });
  expect(relatorioAjustado.status, relatorioAjustado.corpo).toBe(200);
  expect(
    preconferenciaDofSchema.parse(JSON.parse(relatorioAjustado.corpo)).bloqueios.map((item) => item.codigo),
  ).toContain('inicio_ajustado_sem_confirmacao');

  return { ...contexto, destinatarioId, idAjustado, outroCoordenadorId, pedido, rota, rotaPreconferencia, verificar };
}
