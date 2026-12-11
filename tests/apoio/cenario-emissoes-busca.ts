// Cenário da busca de emissões (fatia 9): serviço descartável com mais de 200 emissões fictícias, uma cancelada,
// uma com exclusão pendente e duas nos limites do período; as buscas registram a duração de cada pedido (SC-004).
import { paginaEmissoesSchema, type ItemEmissao } from '@sisdoc/contratos';
import { afterAll, beforeAll, expect } from 'vitest';
import { criarContextoDescartavel, type ContextoDescartavel } from './rascunho-dof-descartavel';
import {
  ajustarLimitesDoPeriodo,
  cancelarESolicitarExclusao,
  emitirConferidaPeloCoordenador,
  emitirLote,
  emitirPrimeiraDof,
  prepararServicoEPessoas,
  type ChaveBusca,
  type Emitida,
  type PessoaBusca,
  type ReferenciasBusca,
} from './semeadura-emissoes-busca';

export { MATRICULA_2 } from './semeadura-emissoes-busca';
export type { ChaveBusca, Emitida, ReferenciasBusca } from './semeadura-emissoes-busca';

type Chave = ChaveBusca;
type Contexto = ContextoDescartavel<Chave>;
type Duracao = { rota: string; ms: number };

async function buscar(contexto: Contexto, duracoes: Duracao[], quem: Chave, parametros: Record<string, string>) {
  const rota = `emissoes?${new URLSearchParams(parametros).toString()}`;
  const inicio = performance.now();
  const resposta = await contexto.api().requisitar({ metodo: 'GET', rota, sessao: contexto.sessao(quem) });
  duracoes.push({ rota, ms: performance.now() - inicio });
  return resposta;
}

async function pagina(contexto: Contexto, duracoes: Duracao[], quem: Chave, parametros: Record<string, string>) {
  const resposta = await buscar(contexto, duracoes, quem, parametros);
  expect(resposta.status, resposta.corpo).toBe(200);
  return paginaEmissoesSchema.parse(JSON.parse(resposta.corpo));
}

/** Percorre todas as páginas pelo cursor e devolve os itens, na ordem. */
async function todas(
  contexto: Contexto,
  duracoes: Duracao[],
  quem: Chave,
  parametros: Record<string, string>,
): Promise<ItemEmissao[]> {
  const itens: ItemEmissao[] = [];
  let cursor: string | null = null;
  for (let volta = 0; volta < 50; volta += 1) {
    const atual = await pagina(contexto, duracoes, quem, {
      ...parametros,
      limite: '50',
      ...(cursor ? { cursor } : {}),
    });
    itens.push(...atual.itens);
    cursor = atual.proximoCursor;
    if (!cursor) return itens;
  }
  throw new Error('Cursor sem fim.');
}

/** Registra o beforeAll que semeia o cenário e o afterAll que encerra o serviço e restaura o ambiente. */
function registrarCicloDaBusca(
  contexto: Contexto,
  pessoas: PessoaBusca[],
  emitidas: Emitida[],
  referencias: ReferenciasBusca,
): void {
  const exclusaoAnterior = process.env.SISDOC_WORKER_EXCLUSAO;
  beforeAll(async () => {
    // O ciclo de exclusões fica parado: a solicitação continua pendente ("Exclusão em andamento").
    process.env.SISDOC_WORKER_EXCLUSAO = 'desligado';
    const servico = await prepararServicoEPessoas(contexto, pessoas);
    referencias.primeira = await emitirPrimeiraDof(contexto, pessoas[0]);
    emitidas.push(referencias.primeira);
    referencias.conferidaPorCoordenador = await emitirConferidaPeloCoordenador(contexto, pessoas);
    emitidas.push(referencias.conferidaPorCoordenador);
    await emitirLote(contexto, pessoas, emitidas);
    await cancelarESolicitarExclusao(contexto, emitidas, referencias);
    await ajustarLimitesDoPeriodo(servico, emitidas, referencias);
    // O nome atual do cadastro mudou depois da emissão: a busca usa o atual, não o do snapshot.
    await servico.banco.query(
      "UPDATE nucleo.pessoa SET nome = 'Pessoa Renomeada Fictícia', nome_busca = 'pessoa renomeada ficticia' WHERE id = $1",
      [pessoas[0].pessoaId],
    );
  }, 900000);

  afterAll(async () => {
    await contexto.encerrar();
    if (exclusaoAnterior === undefined) delete process.env.SISDOC_WORKER_EXCLUSAO;
    else process.env.SISDOC_WORKER_EXCLUSAO = exclusaoAnterior;
  });
}

/** Registra o beforeAll e o afterAll do cenário; as referências ficam disponíveis depois do beforeAll. */
export function montarCenarioEmissoesBusca() {
  const contexto = criarContextoDescartavel<Chave>();
  const { api } = contexto;
  const pessoas: PessoaBusca[] = [];
  const emitidas: Emitida[] = [];
  const referencias = {} as ReferenciasBusca;
  const duracoes: Duracao[] = [];
  const ids = (itens: readonly ItemEmissao[]) => itens.map((item) => item.emissaoId);
  registrarCicloDaBusca(contexto, pessoas, emitidas, referencias);
  return {
    api,
    pessoas,
    emitidas,
    referencias,
    duracoes,
    buscar: (quem: Chave, parametros: Record<string, string>) => buscar(contexto, duracoes, quem, parametros),
    pagina: (quem: Chave, parametros: Record<string, string>) => pagina(contexto, duracoes, quem, parametros),
    todas: (quem: Chave, parametros: Record<string, string>) => todas(contexto, duracoes, quem, parametros),
    ids,
  };
}
