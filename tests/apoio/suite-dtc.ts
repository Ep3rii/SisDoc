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
import { afterAll, beforeAll, expect } from 'vitest';
import { WorkerPdfEmissao } from '../../apps/api/dist/documentos/worker-pdf-emissao.js';
import { registrarAprovacaoModelo } from '../../apps/api/dist/setup/aprovacao-modelo.js';
import { corpoDtc } from './corpo-dtc';
import { cpfSintetico } from './dados-sinteticos.js';
import { inserirFonteSintetica } from './fonte-sintetica.js';
import { criarContextoDescartavel, USUARIOS_COMPLETOS } from './rascunho-dof-descartavel';
import type { PedidoTeste } from './servico-descartavel';

export type SuiteDtc = ReturnType<typeof usarSuiteDtc>;

export function usarSuiteDtc(opcoes: { aprovacoes: boolean }) {
  const contexto = criarContextoDescartavel();
  const { api, sessao, idUsuario } = contexto;
  const banco = () => api().banco;
  const requisitar = (pedido: PedidoTeste) => api().requisitar(pedido);
  let workerPdf: WorkerPdfEmissao | undefined;
  const worker = () => {
    if (!workerPdf) throw new Error('Worker de PDF indisponível.');
    return workerPdf;
  };
  let contadorCpf = 0;

  async function criarFonte(nome: string): Promise<{ pessoaId: string; vinculoId: string }> {
    contadorCpf += 1;
    const { pessoaId, vinculoId } = await inserirFonteSintetica(banco(), api().protetor, {
      nome,
      cpf: cpfSintetico(920000000 + contadorCpf),
      matricula: `D${contadorCpf}`,
    });
    return { pessoaId, vinculoId };
  }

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

  async function auditorias(acao: string, entidadeId: string): Promise<number> {
    const consulta = await banco().query<{ total: string }>(
      'SELECT count(*)::text AS total FROM seguranca.auditoria WHERE acao = $1 AND entidade_id = $2',
      [acao, entidadeId],
    );
    return Number(consulta.rows[0].total);
  }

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

  // Fluxo DOF de fatia 5 no máximo de 45 anos, para verificar o PDF da DOF sob as mesmas regras de corte.
  async function prepararDofConferida(): Promise<{ documentoId: string; revisao: number; provaFonte: string }> {
    const { pessoaId, vinculoId } = await criarFonte('Pessoa Dof Fictícia');
    const calculo = {
      pessoaId,
      vinculoId,
      inicio: '1980-01-01',
      fim: '2024-12-31',
      confirmacaoDados: true,
      anos: Array.from({ length: 45 }, (_, indice) => ({
        ano: 1980 + indice,
        abrangencia: 'intervalo_declarado',
        faltas: indice === 3 ? 2 : 0,
        ts: 0,
        pf: 0,
        ip: 0,
        outros: 0,
        pb: 0,
        pv: 0,
        licencaPremio: 0,
      })),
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
    const revisao = rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao;
    const dadosPrevia = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/dados-previa`,
      sessao: sessao('coordenador'),
    });
    const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(dadosPrevia.corpo));
    const relatorio = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/preconferencia`,
      sessao: sessao('coordenador'),
      provaFonte: fonte.provaFonte,
    });
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    const conferido = await requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/conferir`,
      sessao: sessao('coordenador'),
      corpo: { revisao, provaFonte: fonte.provaFonte, provaRelatorio: pre.provaRelatorio, confirmar: true },
    });
    expect(conferido.status, conferido.corpo).toBe(201);
    resultadoConferenciaDofSchema.parse(JSON.parse(conferido.corpo));
    const previaConferida = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/dados-previa-conferida`,
      sessao: sessao('coordenador'),
    });
    const dados = previaConferidaDofSchema.parse(JSON.parse(previaConferida.corpo));
    return { documentoId: rascunho.id, revisao: dados.revisao, provaFonte: dados.fonte.provaFonte };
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

  beforeAll(async () => {
    const servico = await contexto.iniciar('dtc', USUARIOS_COMPLETOS, { tempoLimite: 30000 });
    workerPdf = new WorkerPdfEmissao(servico.pool, servico.config);
    if (!opcoes.aprovacoes) return;
    // As mesmas aprovações que o teste "bloqueia a emissão sem aprovação formal do tipo" registra na cadeia.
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
  });

  afterAll(async () => {
    if (workerPdf) await workerPdf.onModuleDestroy();
    await contexto.encerrar();
  });

  return {
    api,
    banco,
    requisitar,
    sessao,
    idUsuario,
    worker,
    criarFonte,
    criarDtc,
    previa,
    conferir,
    emitirDtc,
    auditorias,
    baixarPdf,
    prepararDofConferida,
    chaveVinculo,
    inserirHistorico,
  };
}
