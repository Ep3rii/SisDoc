// Apoio comum às suítes descartáveis da emissão da DOF e das DTCs: o acesso ao serviço (banco, sessões e
// requisições), as fontes fictícias numeradas pela suíte, a contagem de auditorias, os 45 anos declarados e o
// ciclo do serviço com o worker de PDF conduzido pelos testes.
import { afterAll, beforeAll } from 'vitest';
import { WorkerPdfEmissao } from '../../apps/api/dist/documentos/worker-pdf-emissao.js';
import { fabricaRascunhosDof, type ContextoDescartavel } from './rascunho-dof-descartavel';
import type { PedidoTeste, ServicoDescartavel } from './servico-descartavel';

/** Banco, requisições, sessões e fontes fictícias com CPF e matrícula a partir da numeração da suíte. */
export function acessoSuite(contexto: ContextoDescartavel, numeracao: { baseCpf: number; prefixoMatricula: string }) {
  const { api, sessao, idUsuario } = contexto;
  const banco = () => api().banco;
  const requisitar = (pedido: PedidoTeste) => api().requisitar(pedido);
  const fabrica = fabricaRascunhosDof(contexto, numeracao);

  async function criarFonte(nome: string): Promise<{ pessoaId: string; vinculoId: string }> {
    const { pessoaId, vinculoId } = await fabrica.fonte(nome);
    return { pessoaId, vinculoId };
  }

  async function auditorias(acao: string, entidadeId: string): Promise<number> {
    const consulta = await banco().query<{ total: string }>(
      'SELECT count(*)::text AS total FROM seguranca.auditoria WHERE acao = $1 AND entidade_id = $2',
      [acao, entidadeId],
    );
    return Number(consulta.rows[0].total);
  }

  return { api, banco, requisitar, sessao, idUsuario, criarFonte, auditorias };
}

export type AcessoSuite = ReturnType<typeof acessoSuite>;

/** Os 45 anos declarados de 1980 a 2024, com 2 faltas em 1983. */
export function anosComFaltasEm1983() {
  return Array.from({ length: 45 }, (_, indice) => ({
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
  }));
}

/**
 * Registra o beforeAll (inicia o serviço, cria o worker de PDF e roda `depoisDoWorker`) e o afterAll (encerra o
 * worker e o serviço). O worker periódico fica desligado: os testes conduzem os ciclos de forma determinística.
 */
export function registrarCicloDaSuite(
  contexto: ContextoDescartavel,
  iniciar: () => Promise<ServicoDescartavel>,
  depoisDoWorker: (servico: ServicoDescartavel) => Promise<void>,
): () => WorkerPdfEmissao {
  let workerPdf: WorkerPdfEmissao | undefined;
  beforeAll(async () => {
    const servico = await iniciar();
    workerPdf = new WorkerPdfEmissao(servico.pool, servico.config);
    await depoisDoWorker(servico);
  });
  afterAll(async () => {
    if (workerPdf) await workerPdf.onModuleDestroy();
    await contexto.encerrar();
  });
  return () => {
    if (!workerPdf) throw new Error('Worker de PDF indisponível.');
    return workerPdf;
  };
}
