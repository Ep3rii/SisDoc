import { preconferenciaDofSchema, rascunhoDofSchema } from '@sisdoc/contratos';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirRascunhoEAdminDoEncaminhamento } from './preparacao-e-admin';

type Contexto = SaidaDe<typeof conferirRascunhoEAdminDoEncaminhamento>;
type Verificar = ReturnType<typeof criarVerificacaoDaPreconferencia>;

export async function conferirPendenciasDaPreconferencia(contexto: Contexto) {
  const { porChave, rascunho } = contexto;

  const rota = `/api/v1/documentos/${rascunho.id}`;
  const destinatarioId = porChave('primeiro-coordenador').id;
  const outroCoordenadorId = porChave('segundo-coordenador').id;
  const pedido = { revisao: 3, destinatarioId };
  const rotaPreconferencia = `${rota}/preconferencia`;
  const verificar = criarVerificacaoDaPreconferencia(contexto, rotaPreconferencia);
  await conferirRelatorioInicial(contexto, rotaPreconferencia, verificar);
  await conferirRascunhoSemProcesso(contexto);
  const idAjustado = await criarRascunhoComInicioAjustado(contexto);

  return { ...contexto, destinatarioId, idAjustado, outroCoordenadorId, pedido, rota, rotaPreconferencia, verificar };
}

/** Pede a pré-conferência (por padrão, como o autor) e confere que a resposta não traz CPF nem texto de bloco. */
function criarVerificacaoDaPreconferencia({ autor, bloco, cpf, ambiente }: Contexto, rotaPreconferencia: string) {
  const { portaHttps } = ambiente;
  return async (cookie = autor.cookie) => {
    const resposta = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaPreconferencia, cookie });
    expect(resposta.status, resposta.corpo).toBe(200);
    expect(resposta.corpo).not.toContain(cpf);
    expect(resposta.corpo).not.toContain(bloco.texto);
    return preconferenciaDofSchema.parse(JSON.parse(resposta.corpo));
  };
}

/** Sem sessão, 401; fora do documento, 404; o relatório inicial só traz os bloqueios e avisos esperados. */
async function conferirRelatorioInicial(
  { primeiro, rascunho, ambiente }: Contexto,
  rotaPreconferencia: string,
  verificar: Verificar,
) {
  const { portaHttps } = ambiente;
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
}

/** Um rascunho sem processo é bloqueado por processo ausente. */
async function conferirRascunhoSemProcesso({ autor, calculo, ambiente }: Contexto) {
  const { portaHttps } = ambiente;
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
}

/** Um rascunho com início antes da admissão é bloqueado até a confirmação; devolve o id dele. */
async function criarRascunhoComInicioAjustado({ autor, calculo, ambiente }: Contexto): Promise<string> {
  const { portaHttps } = ambiente;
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
  return idAjustado;
}
