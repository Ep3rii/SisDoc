// Suíte descartável da emissão da DOF: serviço com o worker de PDF conduzido pelos testes, os cinco usuários
// sintéticos e os passos do fluxo (rascunho, encaminhamento, conferência e emissão). Com aprovacaoDof, o beforeAll
// registra a aprovação sintética da DOF, o estado em que os testes fora da cadeia de numeração rodavam.
import path from 'node:path';
import {
  dadosFontePreviaDofSchema,
  preconferenciaDofSchema,
  previaConferidaDofSchema,
  rascunhoDofSchema,
  resultadoConferenciaDofSchema,
  type AjustesCadastro,
} from '@sisdoc/contratos';
import { afterAll, beforeAll, expect } from 'vitest';
import { WorkerPdfEmissao } from '../../apps/api/dist/documentos/worker-pdf-emissao.js';
import { registrarAprovacaoModelo } from '../../apps/api/dist/setup/aprovacao-modelo.js';
import { cpfSintetico } from './dados-sinteticos.js';
import { inserirFonteSintetica } from './fonte-sintetica.js';
import { criarContextoDescartavel, USUARIOS_COMPLETOS } from './rascunho-dof-descartavel';
import type { PedidoTeste } from './servico-descartavel';

export type SuiteEmissao = ReturnType<typeof usarSuiteEmissao>;

export function usarSuiteEmissao(opcoes: { aprovacaoDof: boolean }) {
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
      cpf: cpfSintetico(910000000 + contadorCpf),
      matricula: `E${contadorCpf}`,
    });
    return { pessoaId, vinculoId };
  }

  // Cria a DOF com processo (e, se pedido, início ajustado confirmado pelo próprio autor); devolve id e revisão.
  async function prepararRascunho(
    nome: string,
    autor: string,
    ajustesCadastro?: AjustesCadastro,
    inicioAjustado = false,
  ): Promise<{
    documentoId: string;
    revisao: number;
  }> {
    const { pessoaId, vinculoId } = await criarFonte(nome);
    const calculo = {
      ...(ajustesCadastro ? { ajustesCadastro } : {}),
      pessoaId,
      vinculoId,
      inicio: inicioAjustado ? '1979-01-01' : '1980-01-01',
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
      sessao: sessao(autor),
      corpo: {
        calculo,
        admissaoEsperada: ajustesCadastro?.admissao ?? '1980-01-01',
        motivo: 'Cálculo sintético de 45 anos',
      },
    });
    expect(criado.status, criado.corpo).toBe(201);
    let rascunho = rascunhoDofSchema.parse(JSON.parse(criado.corpo));
    if (inicioAjustado) {
      // A confirmação do início é do autor (decisão 012); o admin deixou de escrever em documentos (fatia 2).
      const confirmado = await requisitar({
        metodo: 'POST',
        rota: `documentos/${rascunho.id}/confirmar-inicio`,
        sessao: sessao(autor),
        corpo: { revisao: rascunho.revisao, confirmar: true },
      });
      expect(confirmado.status, confirmado.corpo).toBe(201);
      rascunho = rascunhoDofSchema.parse(JSON.parse(confirmado.corpo));
      expect(rascunho.inicioAjustadoConfirmado).toBe(true);
    }
    const processo = await requisitar({
      metodo: 'PATCH',
      rota: `documentos/${rascunho.id}/processo`,
      sessao: sessao(autor),
      corpo: { revisao: rascunho.revisao, processo: '1234/5678', motivo: 'Processo fictício' },
    });
    expect(processo.status, processo.corpo).toBe(200);
    return { documentoId: rascunho.id, revisao: rascunhoDofSchema.parse(JSON.parse(processo.corpo)).revisao };
  }

  // Encaminha o rascunho ao coordenador indicado e devolve a nova revisão.
  async function encaminhar(
    documentoId: string,
    revisao: number,
    autor: string,
    destinatario: string,
  ): Promise<number> {
    const encaminhado = await requisitar({
      metodo: 'POST',
      rota: `documentos/${documentoId}/encaminhar`,
      sessao: sessao(autor),
      corpo: { revisao, destinatarioId: idUsuario(destinatario) },
    });
    expect(encaminhado.status, encaminhado.corpo).toBe(201);
    return rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao;
  }

  // Provas da prévia e da pré-conferência que a emissão direta exige (contracts/permissoes-e-emissao.md §3).
  async function provasPreconferencia(
    documentoId: string,
    quem: string,
  ): Promise<{
    revisao: number;
    provaFonte: string;
    provaRelatorio: string;
  }> {
    const previa = await requisitar({
      metodo: 'GET',
      rota: `documentos/${documentoId}/dados-previa`,
      sessao: sessao(quem),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
    const relatorio = await requisitar({
      metodo: 'GET',
      rota: `documentos/${documentoId}/preconferencia`,
      sessao: sessao(quem),
      provaFonte: fonte.provaFonte,
    });
    expect(relatorio.status, relatorio.corpo).toBe(200);
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    expect(pre.bloqueios).toEqual([]);
    if (!pre.provaRelatorio) throw new Error('Pré-conferência sem prova do relatório.');
    return { revisao: fonte.revisao, provaFonte: fonte.provaFonte, provaRelatorio: pre.provaRelatorio };
  }

  // Cria, completa e encaminha a DOF ao coordenador, que a confere; devolve a prova atual para emitir.
  // Com o mesmo usuário como autor e coordenador, o coordenador confere o próprio rascunho sem encaminhar.
  async function prepararConferida(
    nome = 'Pessoa Emissão Fictícia',
    autor = 'analista',
    coordenador = 'coordenador',
    ajustesCadastro?: AjustesCadastro,
  ): Promise<{
    documentoId: string;
    revisao: number;
    provaFonte: string;
  }> {
    const preparado = await prepararRascunho(nome, autor, ajustesCadastro, Boolean(ajustesCadastro?.admissao));
    const rascunho = { id: preparado.documentoId };
    let revisao = preparado.revisao;
    if (autor !== coordenador) revisao = await encaminhar(rascunho.id, revisao, autor, coordenador);
    const previa = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/dados-previa`,
      sessao: sessao(coordenador),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
    const relatorio = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/preconferencia`,
      sessao: sessao(coordenador),
      provaFonte: fonte.provaFonte,
    });
    expect(relatorio.status, relatorio.corpo).toBe(200);
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    expect(pre.bloqueios).toEqual([]);
    const conferido = await requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/conferir`,
      sessao: sessao(coordenador),
      corpo: { revisao, provaFonte: fonte.provaFonte, provaRelatorio: pre.provaRelatorio, confirmar: true },
    });
    expect(conferido.status, conferido.corpo).toBe(201);
    const resultado = resultadoConferenciaDofSchema.parse(JSON.parse(conferido.corpo));
    const previaConferida = await requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/dados-previa-conferida`,
      sessao: sessao(coordenador),
    });
    expect(previaConferida.status, previaConferida.corpo).toBe(200);
    const dados = previaConferidaDofSchema.parse(JSON.parse(previaConferida.corpo));
    expect(dados.revisao).toBe(resultado.revisao);
    return { documentoId: rascunho.id, revisao: dados.revisao, provaFonte: dados.fonte.provaFonte };
  }

  function emitir(
    alvo: { documentoId: string; revisao: number; provaFonte: string },
    chave: string,
    quem = 'coordenador',
  ) {
    return requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/emitir`,
      sessao: sessao(quem),
      chave,
      corpo: { revisao: alvo.revisao, provaFonte: alvo.provaFonte },
    });
  }

  async function auditorias(acao: string, entidadeId: string): Promise<number> {
    const consulta = await banco().query<{ total: string }>(
      'SELECT count(*)::text AS total FROM seguranca.auditoria WHERE acao = $1 AND entidade_id = $2',
      [acao, entidadeId],
    );
    return Number(consulta.rows[0].total);
  }

  beforeAll(async () => {
    const servico = await contexto.iniciar('emissao', USUARIOS_COMPLETOS);
    expect(servico.config.pdf?.diretorio.toLowerCase()).toBe(path.join(servico.raiz, 'pdf').toLowerCase());
    // O worker periódico fica desligado para que os testes conduzam os ciclos de forma determinística.
    workerPdf = new WorkerPdfEmissao(servico.pool, servico.config);
    if (!opcoes.aprovacaoDof) return;
    // A mesma aprovação que o teste "emite DOF com mais de 41 anos" registra na cadeia de numeração.
    await registrarAprovacaoModelo(servico.banco, {
      tipo: 'DOF',
      aprovadoPor: 'Aprovador fictício de testes',
      referenciaDecisao: 'docs/decisoes/022 (sintética)',
    });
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
    prepararRascunho,
    encaminhar,
    provasPreconferencia,
    prepararConferida,
    emitir,
    auditorias,
  };
}
