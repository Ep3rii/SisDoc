// Conferência do pacote no processo da importação (spec 003, R1, R4 a R7; FR-022, FR-044, FR-067): lê cada
// arquivo do ZIP em fluxo, na ordem de carga, aplica a etapa (a), grava no preparo em lotes e confere o
// manifesto; depois cruza o preparo nas etapas (b), (c) e (f). Recusa,
// cancelamento e falha esvaziam o preparo; o pacote é apagado em qualquer desfecho.
import { PLANILHAS_BASE, type ConfiguracaoImportacao, type PlanilhaBase } from '@sisdoc/contratos';
import type { Pool } from 'pg';
import type { ProtetorDados } from '../../../seguranca/protecao-dados';
import { abrirFonteZip, type FontePacote } from '../leitura/fonte-pacote';
import { conferirComManifesto, lerManifesto, type ManifestoLido } from '../leitura/manifesto';
import { motivoRecusa, RecusaPacote } from '../leitura/recusa-pacote';
import type { ArquivoDoPacote } from '../leitura/regras-pacote';
import { carregarArquivoNoPreparo } from '../preparo/carga-arquivo-preparo';
import type { ClienteSql } from '../preparo/escritor-preparo';
import { atualizarEstatisticasPreparo } from '../preparo/estatisticas-preparo';
import { gravarOcorrencias } from '../regras/registro-ocorrencias';
import { consultar } from '../regras/sql-preparo';
import { esvaziarPreparo } from '../preparo/limpeza-preparo';
import { apagarPacote, caminhoPacote } from '../recebimento/limpeza-pacotes';
import { CancelamentoPedido, conferirCancelamento } from './cancelamento-carga';
import { cruzarPreparo } from './etapas-conferencia';
import { registrarArquivoLido, registrarLidas, registrarProgresso } from './progresso-carga';
import { iniciarPulso } from './pulso-carga';
import { concluirConferencia, descartarCarga, mudarFase, recusarCarga } from './transicoes-carga';

/** Limite de linhas por arquivo (padrão, a confirmar; FR-007, P11). */
export const LIMITE_LINHAS_ARQUIVO = 10_000_000;

export type DependenciasTarefa = {
  pool: Pool;
  protetor: ProtetorDados;
  importacao: ConfiguracaoImportacao;
  limiteLinhas?: number;
};

export type DesfechoConferencia = 'conferida' | 'recusada' | 'descartada';

type Execucao = {
  cliente: ClienteSql;
  deps: DependenciasTarefa;
  cargaId: string;
  dataCorte: string;
  manifesto: ManifestoLido | null;
};

const pausa = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms));

async function lerPlanilha(execucao: Execucao, fonte: FontePacote, planilha: PlanilhaBase): Promise<void> {
  const { cliente, cargaId, manifesto } = execucao;
  const arquivos = fonte.arquivos.filter((arquivo) => arquivo.planilha === planilha.nome);
  const linhasTotal = arquivos.reduce(
    (soma, arquivo) => soma + (manifesto?.porArquivo.get(arquivo.nome)?.linhas ?? 0),
    0,
  );
  const progresso = { planilha: planilha.nome, fase: 'lendo', linhasTotal, linhasFeitas: 0, lotesFeitos: 0 };
  await registrarProgresso(cliente, cargaId, progresso);
  for (const arquivo of arquivos) await lerArquivo(execucao, fonte, planilha, arquivo, progresso);
  await registrarLidas(cliente, cargaId, planilha.nome, progresso.linhasFeitas);
  await atualizarEstatisticasPreparo(cliente);
}

async function lerArquivo(
  execucao: Execucao,
  fonte: FontePacote,
  planilha: PlanilhaBase,
  arquivo: ArquivoDoPacote,
  progresso: Parameters<typeof registrarProgresso>[2],
): Promise<void> {
  const { cliente, deps, cargaId } = execucao;
  const base = { linhas: progresso.linhasFeitas, lotes: progresso.lotesFeitos };
  const resumo = await carregarArquivoNoPreparo(
    { cliente, protetor: deps.protetor, cargaId },
    {
      planilha,
      ano: arquivo.ano,
      nome: arquivo.nome,
      fonte: fonte.abrir(arquivo),
      limiteLinhas: deps.limiteLinhas ?? LIMITE_LINHAS_ARQUIVO,
      etapa: {
        contexto: { dataCorte: execucao.dataCorte, ano: arquivo.ano },
        registrar: (ocorrencias) => gravarOcorrencias(cliente, deps.protetor, cargaId, ocorrencias),
      },
    },
    async (linhas, lotes) => {
      progresso.linhasFeitas = base.linhas + linhas;
      progresso.lotesFeitos = base.lotes + lotes;
      await registrarProgresso(cliente, cargaId, progresso);
      await conferirCancelamento(cliente, cargaId);
      if (deps.importacao.pausaEntreLotesMs > 0) await pausa(deps.importacao.pausaEntreLotesMs);
    },
  );
  conferirComManifesto(execucao.manifesto, arquivo.nome, resumo);
  await registrarArquivoLido(cliente, cargaId, arquivo.nome, resumo);
}

async function dataCorteDaCarga(cliente: ClienteSql, cargaId: string): Promise<string> {
  const linhas = await consultar<{ data_corte: string }>(
    cliente,
    'SELECT data_corte::text FROM importacao.carga WHERE id = $1',
    [cargaId],
  );
  return linhas[0].data_corte;
}

async function lerPacote(cliente: ClienteSql, deps: DependenciasTarefa, cargaId: string): Promise<void> {
  const fonte = await abrirFonteZip(caminhoPacote(deps.importacao.diretorioPacotes, cargaId));
  try {
    const leitorManifesto = fonte.abrirManifesto();
    const manifesto = leitorManifesto ? await lerManifesto(leitorManifesto, fonte.arquivos) : null;
    const dataCorte = await dataCorteDaCarga(cliente, cargaId);
    await mudarFase(cliente, cargaId, 'lendo');
    for (const planilha of PLANILHAS_BASE)
      await lerPlanilha({ cliente, deps, cargaId, dataCorte, manifesto }, fonte, planilha);
  } finally {
    await fonte.fechar();
  }
}

/** Desfecho de uma conferência que não terminou: o preparo é esvaziado antes de a carga mudar de situação. */
async function encerrarSemConferir(cliente: ClienteSql, cargaId: string, erro: unknown): Promise<DesfechoConferencia> {
  await esvaziarPreparo(cliente);
  if (erro instanceof RecusaPacote) {
    await recusarCarga(cliente, cargaId, motivoRecusa(erro));
    return 'recusada';
  }
  await descartarCarga(cliente, cargaId, erro instanceof CancelamentoPedido ? 'cancelada' : 'parada_do_servico');
  if (erro instanceof CancelamentoPedido) return 'descartada';
  throw erro;
}

/** Roda a conferência da carga `conferindo`; o preparo foi esvaziado pela API ao criar a carga. */
export async function conferirPacote(deps: DependenciasTarefa, cargaId: string): Promise<DesfechoConferencia> {
  const cliente = await deps.pool.connect();
  const pulso = iniciarPulso(deps.pool, cargaId);
  // O pacote sai antes da mudança de situação: quem vê a carga fora de `conferindo` já não o encontra (FR-067).
  const apagar = () => apagarPacote(caminhoPacote(deps.importacao.diretorioPacotes, cargaId));
  try {
    await esvaziarPreparo(cliente);
    await lerPacote(cliente, deps, cargaId);
    await apagar();
    await cruzarPreparo(cliente, cargaId);
    await concluirConferencia(cliente, cargaId);
    return 'conferida';
  } catch (erro) {
    await apagar();
    return await encerrarSemConferir(cliente, cargaId, erro);
  } finally {
    pulso.parar();
    cliente.release();
  }
}
