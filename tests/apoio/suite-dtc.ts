// Suíte descartável das DTCs: serviço com tempo-limite maior (os PDFs nos máximos), o worker de PDF conduzido pelos
// testes, os cinco usuários sintéticos e os passos do fluxo (criar, prévia, conferir, emitir e baixar o PDF). Com
// aprovacoes, o beforeAll registra as aprovações da DOF e das três DTCs, o estado em que os testes fora da cadeia de
// emissão rodavam depois do teste "bloqueia a emissão sem aprovação formal do tipo".
import { randomUUID } from 'node:crypto';
import {
  dadosFontePreviaDofSchema,
  documentoDtcSchema,
  preconferenciaDofSchema,
  previaConferidaDofSchema,
  previaDtcSchema,
  rascunhoDofSchema,
  resultadoConferenciaDofSchema,
  resultadoTransicaoDtcSchema,
  type TipoDtc,
} from '@sisdoc/contratos';
import type { Client } from 'pg';
import { expect } from 'vitest';
import { registrarAprovacaoModelo } from '../../apps/api/dist/setup/aprovacao-modelo.js';
import { corpoDtc } from './corpo-dtc';
import { criarContextoDescartavel, USUARIOS_COMPLETOS } from './rascunho-dof-descartavel';
import type { ServicoDescartavel } from './servico-descartavel';
import { acessoSuite, anosComFaltasEm1983, registrarCicloDaSuite, type AcessoSuite } from './suite-acesso';

export type SuiteDtc = ReturnType<typeof usarSuiteDtc>;

/** Passos do fluxo da DTC: criar (com fonte nova), prévia, conferir e emitir. */
function passosDtc({ requisitar, sessao, criarFonte }: AcessoSuite) {
  async function criarDtc(tipo: TipoDtc, nome: string, quantidade = 4, autor = 'analista') {
    const fonte = await criarFonte(nome);
    const criado = await requisitar({
      metodo: 'POST',
      rota: 'dtc',
      sessao: sessao(autor),
      corpo: corpoDtc(tipo, fonte, quantidade),
    });
    expect(criado.status, criado.corpo).toBe(201);
    return documentoDtcSchema.parse(JSON.parse(criado.corpo));
  }

  async function previa(documentoId: string, quem = 'coordenador') {
    const resposta = await requisitar({ metodo: 'GET', rota: `dtc/${documentoId}/previa`, sessao: sessao(quem) });
    expect(resposta.status, resposta.corpo).toBe(200);
    return previaDtcSchema.parse(JSON.parse(resposta.corpo));
  }

  async function conferir(
    documentoId: string,
    quem = 'coordenador',
  ): Promise<{ documentoId: string; revisao: number }> {
    const dados = await previa(documentoId, quem);
    const resposta = await requisitar({
      metodo: 'POST',
      rota: `dtc/${documentoId}/conferir`,
      sessao: sessao(quem),
      corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, confirmar: true },
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    const resultado = resultadoTransicaoDtcSchema.parse(JSON.parse(resposta.corpo));
    expect(resultado.status).toBe('conferido');
    return { documentoId, revisao: resultado.revisao };
  }

  async function emitirDtc(documentoId: string, quem = 'coordenador', chave = randomUUID()) {
    const dados = await previa(documentoId, quem === 'coordenador' || quem === 'coordenador2' ? quem : 'coordenador');
    return requisitar({
      metodo: 'POST',
      rota: `dtc/${documentoId}/emitir`,
      sessao: sessao(quem),
      chave,
      corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte },
    });
  }

  return { criarDtc, previa, conferir, emitirDtc };
}

/** Download do PDF pelo coordenador e escrita no histórico funcional como a carga escreveria. */
function pdfEHistoricoDtc({ banco, requisitar, sessao }: AcessoSuite) {
  async function baixarPdf(emissaoId: string): Promise<Buffer> {
    const baixado = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emissaoId}/pdf`,
      sessao: sessao('coordenador'),
    });
    expect(baixado.status, baixado.corpo).toBe(200);
    expect(baixado.headers['content-type']).toBe('application/pdf');
    expect(baixado.bruto.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    return baixado.bruto;
  }

  /** Chave natural do vínculo da DTC, para escrever no histórico como a carga escreveria. */
  async function chaveVinculo(vinculoId: string): Promise<{ matricula: string; numero: number }> {
    const linha = await banco().query<{ matricula: string; numero_vinculo: number }>(
      'SELECT matricula, numero_vinculo FROM nucleo.vinculo WHERE id = $1',
      [vinculoId],
    );
    return { matricula: linha.rows[0].matricula, numero: linha.rows[0].numero_vinculo };
  }
  let proximoHistorico = 9_000_000;
  async function inserirHistorico(
    executor: { query: Client['query'] },
    vinculoId: string,
    inicio: string,
  ): Promise<number> {
    const { matricula, numero } = await chaveVinculo(vinculoId);
    proximoHistorico += 1;
    await executor.query(
      `
      INSERT INTO nucleo.historico_funcional (id, matricula, numero_vinculo, tipo, data_inicio)
      VALUES ($1, $2, $3, 'FERIAS', $4)
    `,
      [proximoHistorico, matricula, numero, inicio],
    );
    return proximoHistorico;
  }

  return { baixarPdf, chaveVinculo, inserirHistorico };
}

/** DOF de 45 anos criada pelo analista, com processo, encaminhada ao coordenador; devolve id e revisão. */
async function criarDofEncaminhada({ requisitar, sessao, idUsuario, criarFonte }: AcessoSuite) {
  const { pessoaId, vinculoId } = await criarFonte('Pessoa Dof Fictícia');
  const calculo = {
    pessoaId,
    vinculoId,
    inicio: '1980-01-01',
    fim: '2024-12-31',
    confirmacaoDados: true,
    anos: anosComFaltasEm1983(),
  };
  const criado = await requisitar({
    metodo: 'POST',
    rota: 'documentos',
    sessao: sessao('analista'),
    corpo: { calculo, admissaoEsperada: '1980-01-01', motivo: 'Cálculo sintético de 45 anos' },
  });
  expect(criado.status, criado.corpo).toBe(201);
  const rascunho = rascunhoDofSchema.parse(JSON.parse(criado.corpo));
  const processo = await requisitar({
    metodo: 'PATCH',
    rota: `documentos/${rascunho.id}/processo`,
    sessao: sessao('analista'),
    corpo: { revisao: rascunho.revisao, processo: '1234/5678', motivo: 'Processo fictício' },
  });
  expect(processo.status, processo.corpo).toBe(200);
  const encaminhado = await requisitar({
    metodo: 'POST',
    rota: `documentos/${rascunho.id}/encaminhar`,
    sessao: sessao('analista'),
    corpo: {
      revisao: rascunhoDofSchema.parse(JSON.parse(processo.corpo)).revisao,
      destinatarioId: idUsuario('coordenador'),
    },
  });
  expect(encaminhado.status, encaminhado.corpo).toBe(201);
  return { id: rascunho.id, revisao: rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao };
}

// Fluxo DOF de fatia 5 no máximo de 45 anos, para verificar o PDF da DOF sob as mesmas regras de corte.
async function prepararDofConferida(
  acesso: AcessoSuite,
): Promise<{ documentoId: string; revisao: number; provaFonte: string }> {
  const { requisitar, sessao } = acesso;
  const { id, revisao } = await criarDofEncaminhada(acesso);
  const dadosPrevia = await requisitar({
    metodo: 'GET',
    rota: `documentos/${id}/dados-previa`,
    sessao: sessao('coordenador'),
  });
  const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(dadosPrevia.corpo));
  const relatorio = await requisitar({
    metodo: 'GET',
    rota: `documentos/${id}/preconferencia`,
    sessao: sessao('coordenador'),
    provaFonte: fonte.provaFonte,
  });
  const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
  const conferido = await requisitar({
    metodo: 'POST',
    rota: `documentos/${id}/conferir`,
    sessao: sessao('coordenador'),
    corpo: { revisao, provaFonte: fonte.provaFonte, provaRelatorio: pre.provaRelatorio, confirmar: true },
  });
  expect(conferido.status, conferido.corpo).toBe(201);
  resultadoConferenciaDofSchema.parse(JSON.parse(conferido.corpo));
  const previaConferida = await requisitar({
    metodo: 'GET',
    rota: `documentos/${id}/dados-previa-conferida`,
    sessao: sessao('coordenador'),
  });
  const dados = previaConferidaDofSchema.parse(JSON.parse(previaConferida.corpo));
  return { documentoId: id, revisao: dados.revisao, provaFonte: dados.fonte.provaFonte };
}

/** As mesmas aprovações que o teste "bloqueia a emissão sem aprovação formal do tipo" registra na cadeia. */
async function registrarAprovacoes(servico: ServicoDescartavel): Promise<void> {
  await registrarAprovacaoModelo(servico.banco, {
    tipo: 'DOF',
    aprovadoPor: 'Responsável fictício',
    referenciaDecisao: 'Decisão fictícia DOF',
  });
  for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
    await registrarAprovacaoModelo(servico.banco, {
      tipo,
      aprovadoPor: 'Responsável fictício',
      referenciaDecisao: `Decisão fictícia ${tipo}`,
    });
  }
}

export function usarSuiteDtc(opcoes: { aprovacoes: boolean }) {
  const contexto = criarContextoDescartavel();
  const acesso = acessoSuite(contexto, { baseCpf: 920000000, prefixoMatricula: 'D' });
  const worker = registrarCicloDaSuite(
    contexto,
    () => contexto.iniciar('dtc', USUARIOS_COMPLETOS, { tempoLimite: 30000 }),
    async (servico) => {
      if (opcoes.aprovacoes) await registrarAprovacoes(servico);
    },
  );
  return {
    ...acesso,
    worker,
    ...passosDtc(acesso),
    ...pdfEHistoricoDtc(acesso),
    prepararDofConferida: () => prepararDofConferida(acesso),
  };
}
