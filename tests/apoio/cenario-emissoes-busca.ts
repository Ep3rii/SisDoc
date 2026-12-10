// Cenário da busca de emissões (fatia 9): serviço descartável com mais de 200 emissões fictícias, uma cancelada,
// uma com exclusão pendente e duas nos limites do período; as buscas registram a duração de cada pedido (SC-004).
import {
  dadosFontePreviaDofSchema,
  documentoDtcSchema,
  paginaEmissoesSchema,
  preconferenciaDofSchema,
  previaDtcSchema,
  rascunhoDofSchema,
  situacaoEmissaoSchema,
  type ItemEmissao,
  type SituacaoEmissao,
} from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect } from 'vitest';
import { registrarAprovacaoModelo } from '../../apps/api/dist/setup/aprovacao-modelo.js';
import { cpfSintetico } from './dados-sinteticos.js';
import { inserirFonteSintetica } from './fonte-sintetica.js';
import { anosSemOcorrencias, criarContextoDescartavel } from './rascunho-dof-descartavel';

export type ChaveBusca = 'analista' | 'analista2' | 'coordenador' | 'admin';
type Chave = ChaveBusca;
export type Emitida = SituacaoEmissao & { pessoa: number };
type PessoaBusca = { pessoaId: string; vinculoId: string; matricula: string; cpf: string; nome: string };
/** Emissões de referência, preenchidas no beforeAll. */
export type ReferenciasBusca = {
  primeira: Emitida;
  conferidaPorCoordenador: Emitida;
  cancelada: Emitida;
  emExclusao: Emitida;
  limiteInicio: Emitida;
  limiteFim: Emitida;
};

export const MATRICULA_2 = '98765432100';

/** Registra o beforeAll e o afterAll do cenário; as referências ficam disponíveis depois do beforeAll. */
export function montarCenarioEmissoesBusca() {
  const contexto = criarContextoDescartavel<Chave>();
  const { api, sessao, idUsuario } = contexto;
  const pessoas: PessoaBusca[] = [];
  const emitidas: Emitida[] = [];
  const referencias = {} as ReferenciasBusca;
  const duracoes: Array<{ rota: string; ms: number }> = [];

  async function buscar(quem: Chave, parametros: Record<string, string>) {
    const rota = `emissoes?${new URLSearchParams(parametros).toString()}`;
    const inicio = performance.now();
    const resposta = await api().requisitar({ metodo: 'GET', rota, sessao: sessao(quem) });
    duracoes.push({ rota, ms: performance.now() - inicio });
    return resposta;
  }
  async function pagina(quem: Chave, parametros: Record<string, string>) {
    const resposta = await buscar(quem, parametros);
    expect(resposta.status, resposta.corpo).toBe(200);
    return paginaEmissoesSchema.parse(JSON.parse(resposta.corpo));
  }
  /** Percorre todas as páginas pelo cursor e devolve os itens, na ordem. */
  async function todas(quem: Chave, parametros: Record<string, string>): Promise<ItemEmissao[]> {
    const itens: ItemEmissao[] = [];
    let cursor: string | null = null;
    for (let volta = 0; volta < 50; volta += 1) {
      const atual = await pagina(quem, { ...parametros, limite: '50', ...(cursor ? { cursor } : {}) });
      itens.push(...atual.itens);
      cursor = atual.proximoCursor;
      if (!cursor) return itens;
    }
    throw new Error('Cursor sem fim.');
  }
  const ids = (itens: readonly ItemEmissao[]) => itens.map((item) => item.emissaoId);
  const anos = anosSemOcorrencias;

  async function criarDtc(indicePessoa: number, autor: Chave) {
    const { pessoaId, vinculoId } = pessoas[indicePessoa];
    const resposta = await api().requisitar({
      metodo: 'POST',
      rota: 'dtc',
      sessao: sessao(autor),
      corpo: {
        tipo: 'DTC_IPAM',
        pessoaId,
        vinculoId,
        confirmacaoDados: true,
        periodos: [{ inicio: '1980-01-01', fim: '1984-12-31', categoria: null, cargo: null, anos: anos(1980, 5) }],
        cargos: [],
        processo: '1234/5678',
        confirmarInicioAjustado: false,
        inss: null,
      },
    });
    expect(resposta.status, resposta.corpo).toBe(201);
    return documentoDtcSchema.parse(JSON.parse(resposta.corpo));
  }
  async function previaDtc(id: string, quem: Chave) {
    const resposta = await api().requisitar({ metodo: 'GET', rota: `dtc/${id}/previa`, sessao: sessao(quem) });
    expect(resposta.status, resposta.corpo).toBe(200);
    return previaDtcSchema.parse(JSON.parse(resposta.corpo));
  }
  /** DTC IPAM emitida direto pelo próprio autor ("Emitida sem conferência"). */
  async function dtcEmitida(indicePessoa: number, autor: Chave): Promise<Emitida> {
    const criada = await criarDtc(indicePessoa, autor);
    const dados = await previaDtc(criada.id, autor);
    const resposta = await api().requisitar({
      metodo: 'POST',
      rota: `dtc/${criada.id}/emitir`,
      sessao: sessao(autor),
      chave: randomUUID(),
      corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, revisaoConfirmada: true },
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    return { ...situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo)), pessoa: indicePessoa };
  }

  const exclusaoAnterior = process.env.SISDOC_WORKER_EXCLUSAO;
  beforeAll(async () => {
    // O ciclo de exclusões fica parado: a solicitação continua pendente ("Exclusão em andamento").
    process.env.SISDOC_WORKER_EXCLUSAO = 'desligado';
    const servico = await contexto.iniciar('emissoesbusca', [
      ['analista', 'analista'],
      ['analista2', 'analista'],
      ['coordenador', 'coordenador'],
      ['admin', 'admin'],
    ]);
    for (const tipo of ['DOF', 'DTC_IPAM'] as const) {
      await registrarAprovacaoModelo(servico.banco, {
        tipo,
        aprovadoPor: 'Aprovador fictício da busca',
        referenciaDecisao: 'Decisão sintética da fatia 9',
      });
    }
    for (let indice = 0; indice < 12; indice += 1) {
      const cpf = cpfSintetico(950000000 + indice);
      const nome =
        indice === 0 ? 'Pessoa Primeira Busca Fictícia' : `Pessoa Lote ${String.fromCharCode(65 + indice)} Fictícia`;
      const fonte = await inserirFonteSintetica(servico.banco, servico.protetor, {
        nome,
        cpf,
        matricula: `BUS${indice + 1}`,
      });
      pessoas.push({ ...fonte, cpf, nome });
    }
    await servico.banco.query('UPDATE nucleo.matricula SET matricula_2 = $1 WHERE matricula = $2', [
      MATRICULA_2,
      'BUS1',
    ]);

    // A primeira emissão: DOF da pessoa 0, emitida direto pelo analista (o próprio autor).
    const { pessoaId, vinculoId } = pessoas[0];
    const criada = await servico.requisitar({
      metodo: 'POST',
      rota: 'documentos',
      sessao: sessao('analista'),
      corpo: {
        calculo: {
          pessoaId,
          vinculoId,
          inicio: '1980-01-01',
          fim: '2024-12-31',
          confirmacaoDados: true,
          anos: anos(1980, 45),
        },
        admissaoEsperada: '1980-01-01',
        processo: '1234/5678',
      },
    });
    expect(criada.status, criada.corpo).toBe(201);
    const rascunho = rascunhoDofSchema.parse(JSON.parse(criada.corpo));
    const previa = await servico.requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/dados-previa`,
      sessao: sessao('analista'),
    });
    const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
    const relatorio = await servico.requisitar({
      metodo: 'GET',
      rota: `documentos/${rascunho.id}/preconferencia`,
      sessao: sessao('analista'),
      provaFonte: fonte.provaFonte,
    });
    const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
    const emitida = await servico.requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/emitir`,
      sessao: sessao('analista'),
      chave: randomUUID(),
      corpo: {
        revisao: fonte.revisao,
        provaFonte: fonte.provaFonte,
        provaRelatorio: pre.provaRelatorio,
        revisaoConfirmada: true,
      },
    });
    expect(emitida.status, emitida.corpo).toBe(200);
    referencias.primeira = { ...situacaoEmissaoSchema.parse(JSON.parse(emitida.corpo)), pessoa: 0 };
    emitidas.push(referencias.primeira);

    // DTC do analista conferida pelo coordenador e emitida por ele ("Conferida por").
    const doAnalista = await criarDtc(1, 'analista');
    const paraConferir = await previaDtc(doAnalista.id, 'coordenador');
    const conferida = await servico.requisitar({
      metodo: 'POST',
      rota: `dtc/${doAnalista.id}/conferir`,
      sessao: sessao('coordenador'),
      corpo: { revisao: paraConferir.documento.revisao, provaFonte: paraConferir.fonte.provaFonte, confirmar: true },
    });
    expect(conferida.status, conferida.corpo).toBe(200);
    const aposConferir = await previaDtc(doAnalista.id, 'coordenador');
    const emitidaCoordenador = await servico.requisitar({
      metodo: 'POST',
      rota: `dtc/${doAnalista.id}/emitir`,
      sessao: sessao('coordenador'),
      chave: randomUUID(),
      corpo: { revisao: aposConferir.documento.revisao, provaFonte: aposConferir.fonte.provaFonte },
    });
    expect(emitidaCoordenador.status, emitidaCoordenador.corpo).toBe(200);
    referencias.conferidaPorCoordenador = {
      ...situacaoEmissaoSchema.parse(JSON.parse(emitidaCoordenador.corpo)),
      pessoa: 1,
    };
    emitidas.push(referencias.conferidaPorCoordenador);

    // Mais de 200 emissões: o lote é do coordenador; algumas do analista e do outro analista.
    const pedidos: Array<[number, Chave]> = [];
    for (let indice = 0; indice < 204; indice += 1)
      pedidos.push([
        1 + (indice % 11),
        indice % 34 === 0 ? 'analista2' : indice % 51 === 0 ? 'analista' : 'coordenador',
      ]);
    for (let inicio = 0; inicio < pedidos.length; inicio += 8) {
      emitidas.push(
        ...(await Promise.all(pedidos.slice(inicio, inicio + 8).map(([pessoa, autor]) => dtcEmitida(pessoa, autor)))),
      );
    }

    // Cancelada pelo admin; uma com exclusão pendente (o ciclo de exclusões não roda: a solicitação fica pendente).
    referencias.cancelada = emitidas[10];
    const cancelamento = await servico.requisitar({
      metodo: 'POST',
      rota: `documentos/${referencias.cancelada.documentoId}/cancelar`,
      sessao: sessao('admin'),
      corpo: { motivo: 'Cancelamento sintético da busca', confirmar: true },
    });
    expect(cancelamento.status, cancelamento.corpo).toBe(200);
    referencias.emExclusao = emitidas[11];
    const revisao = (
      await servico.banco.query<{ revisao: number }>('SELECT revisao FROM documentos.documento WHERE id = $1', [
        referencias.emExclusao.documentoId,
      ])
    ).rows[0].revisao;
    await servico.banco.query('SELECT documentos.solicitar_exclusao_documento_admin($1, $2, $3, $4, $5)', [
      referencias.emExclusao.documentoId,
      idUsuario('admin'),
      revisao,
      'Exclusão sintética da busca de emissões',
      `EXCLUIR DOCUMENTO ${referencias.emExclusao.documentoId}`,
    ]);

    // Limites do período no fuso de São Paulo (UTC-3): 10/03/2025 00:00 e 09/03/2025 23:59:59,999.
    referencias.limiteInicio = emitidas[20];
    referencias.limiteFim = emitidas[21];
    await servico.banco.query('ALTER TABLE documentos.emissao DISABLE TRIGGER emissao_imutavel');
    try {
      await servico.banco.query("UPDATE documentos.emissao SET emitido_em = '2025-03-10T03:00:00Z' WHERE id = $1", [
        referencias.limiteInicio.emissaoId,
      ]);
      await servico.banco.query("UPDATE documentos.emissao SET emitido_em = '2025-03-10T02:59:59.999Z' WHERE id = $1", [
        referencias.limiteFim.emissaoId,
      ]);
    } finally {
      await servico.banco.query('ALTER TABLE documentos.emissao ENABLE TRIGGER emissao_imutavel');
    }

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
  return { api, pessoas, emitidas, referencias, duracoes, buscar, pagina, todas, ids };
}
