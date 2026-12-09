// Fatia 9 (T138; contracts/emitidos-busca.md; research.md R7; US6 cena 1; FR-025; SC-004): busca de emissões no
// servidor, num cluster descartável com mais de 200 emissões exclusivamente fictícias.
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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registrarAprovacaoModelo } from '../apps/api/dist/setup/aprovacao-modelo.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { inserirFonteSintetica } from './apoio/fonte-sintetica.js';
import { iniciarServicoDescartavel, type ServicoDescartavel, type SessaoTeste } from './apoio/servico-descartavel';

type Chave = 'analista' | 'analista2' | 'coordenador' | 'admin';
type Emitida = SituacaoEmissao & { pessoa: number };

const MATRICULA_2 = '98765432100';
const SEM_FILTRO = 'Informe um número, um termo ou um período para buscar em todas as emissões.';

describe('busca de documentos emitidos no servidor (fatia 9)', () => {
  let servico: ServicoDescartavel | undefined;
  const usuarios = new Map<Chave, { id: string; sessao: SessaoTeste }>();
  const pessoas: Array<{ pessoaId: string; vinculoId: string; matricula: string; cpf: string; nome: string }> = [];
  const emitidas: Emitida[] = [];
  let primeira: Emitida;
  let conferidaPorCoordenador: Emitida;
  let cancelada: Emitida;
  let emExclusao: Emitida;
  let limiteInicio: Emitida;
  let limiteFim: Emitida;
  const duracoes: Array<{ rota: string; ms: number }> = [];

  const api = () => {
    if (!servico) throw new Error('Serviço descartável indisponível.');
    return servico;
  };
  const sessao = (chave: Chave) => usuarios.get(chave)!.sessao;
  const idUsuario = (chave: Chave) => usuarios.get(chave)!.id;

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
  const numeros = (itens: readonly ItemEmissao[]) => itens.map((item) => item.numero);
  const ids = (itens: readonly ItemEmissao[]) => itens.map((item) => item.emissaoId);

  const anos = (inicio: number, quantidade: number) =>
    Array.from({ length: quantidade }, (_, indice) => ({
      ano: inicio + indice,
      abrangencia: 'intervalo_declarado',
      faltas: 0,
      ts: 0,
      pf: 0,
      ip: 0,
      outros: 0,
      pb: 0,
      pv: 0,
      licencaPremio: 0,
    }));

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
    servico = await iniciarServicoDescartavel('emissoesbusca');
    for (const [chave, papel] of [
      ['analista', 'analista'],
      ['analista2', 'analista'],
      ['coordenador', 'coordenador'],
      ['admin', 'admin'],
    ] as const) {
      usuarios.set(chave, await servico.criarUsuario(chave, papel));
    }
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
    primeira = { ...situacaoEmissaoSchema.parse(JSON.parse(emitida.corpo)), pessoa: 0 };
    emitidas.push(primeira);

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
    conferidaPorCoordenador = { ...situacaoEmissaoSchema.parse(JSON.parse(emitidaCoordenador.corpo)), pessoa: 1 };
    emitidas.push(conferidaPorCoordenador);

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
    cancelada = emitidas[10];
    const cancelamento = await servico.requisitar({
      metodo: 'POST',
      rota: `documentos/${cancelada.documentoId}/cancelar`,
      sessao: sessao('admin'),
      corpo: { motivo: 'Cancelamento sintético da busca', confirmar: true },
    });
    expect(cancelamento.status, cancelamento.corpo).toBe(200);
    emExclusao = emitidas[11];
    const revisao = (
      await servico.banco.query<{ revisao: number }>('SELECT revisao FROM documentos.documento WHERE id = $1', [
        emExclusao.documentoId,
      ])
    ).rows[0].revisao;
    await servico.banco.query('SELECT documentos.solicitar_exclusao_documento_admin($1, $2, $3, $4, $5)', [
      emExclusao.documentoId,
      idUsuario('admin'),
      revisao,
      'Exclusão sintética da busca de emissões',
      `EXCLUIR DOCUMENTO ${emExclusao.documentoId}`,
    ]);

    // Limites do período no fuso de São Paulo (UTC-3): 10/03/2025 00:00 e 09/03/2025 23:59:59,999.
    limiteInicio = emitidas[20];
    limiteFim = emitidas[21];
    await servico.banco.query('ALTER TABLE documentos.emissao DISABLE TRIGGER emissao_imutavel');
    try {
      await servico.banco.query("UPDATE documentos.emissao SET emitido_em = '2025-03-10T03:00:00Z' WHERE id = $1", [
        limiteInicio.emissaoId,
      ]);
      await servico.banco.query("UPDATE documentos.emissao SET emitido_em = '2025-03-10T02:59:59.999Z' WHERE id = $1", [
        limiteFim.emissaoId,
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
    if (servico) await servico.encerrar();
    if (exclusaoAnterior === undefined) delete process.env.SISDOC_WORKER_EXCLUSAO;
    else process.env.SISDOC_WORKER_EXCLUSAO = exclusaoAnterior;
  });

  it('acha a primeira emissão por número (N° nP/aaaa, nP/aaaa e n) entre mais de 200 (US6 cena 1)', async () => {
    expect(emitidas.length).toBeGreaterThan(200);
    const [, numero, ano] = /^N° (\d+)P\/(\d{4})$/.exec(primeira.numero) ?? [];
    expect(numero, primeira.numero).toBe('1');
    for (const forma of [primeira.numero, `${numero}P/${ano}`, `${numero}P`]) {
      const resultado = await pagina('coordenador', { escopo: 'todos', numero: forma });
      expect(ids(resultado.itens), forma).toEqual([primeira.emissaoId]);
    }
    // Sem "P" nem ano: todos os tipos e anos; a DOF e a DTC IPAM de número 1.
    const semSufixo = await pagina('coordenador', { escopo: 'todos', numero });
    expect(new Set(semSufixo.itens.map((item) => item.tipo))).toEqual(new Set(['DOF', 'DTC_IPAM']));
    expect(semSufixo.itens.map((item) => item.numero).sort()).toEqual([primeira.numero, `N° 1/${ano}`].sort());
    expect(ids((await pagina('coordenador', { escopo: 'todos', numero, grupo: 'DOF' })).itens)).toEqual([
      primeira.emissaoId,
    ]);
    expect((await pagina('coordenador', { escopo: 'todos', numero: `${numero}P/${Number(ano) - 1}` })).itens).toEqual(
      [],
    );
    // O analista acha a própria emissão no escopo próprio.
    expect(ids((await pagina('analista', { numero: primeira.numero })).itens)).toEqual([primeira.emissaoId]);
  });

  it('acha por matrícula, matrícula 2, CPF pontuado e nome atual do cadastro', async () => {
    const pessoa = pessoas[0];
    const daPessoa = [primeira.emissaoId];
    expect(
      ids((await pagina('coordenador', { escopo: 'todos', q: pessoa.matricula, tipoBusca: 'matricula' })).itens),
    ).toEqual(daPessoa);
    expect(ids((await pagina('coordenador', { escopo: 'todos', q: pessoa.matricula })).itens)).toEqual(daPessoa);
    expect(
      ids((await pagina('coordenador', { escopo: 'todos', q: MATRICULA_2, tipoBusca: 'matricula' })).itens),
    ).toEqual(daPessoa);
    // 11 dígitos sem tipo: CPF e matrícula 2, como em /servidores.
    expect(ids((await pagina('coordenador', { escopo: 'todos', q: MATRICULA_2 })).itens)).toEqual(daPessoa);
    const pontuado = `${pessoa.cpf.slice(0, 3)}.${pessoa.cpf.slice(3, 6)}.${pessoa.cpf.slice(6, 9)}-${pessoa.cpf.slice(9)}`;
    expect(ids((await pagina('coordenador', { escopo: 'todos', q: pontuado, tipoBusca: 'cpf' })).itens)).toEqual(
      daPessoa,
    );
    expect(ids((await pagina('coordenador', { escopo: 'todos', q: pessoa.cpf })).itens)).toEqual(daPessoa);
    expect(ids((await pagina('coordenador', { escopo: 'todos', q: 'renomeada', tipoBusca: 'nome' })).itens)).toEqual(
      daPessoa,
    );
    expect(ids((await pagina('coordenador', { escopo: 'todos', q: 'Pessoa Renomeada' })).itens)).toEqual(daPessoa);
    // O nome do snapshot (antigo) não é usado.
    expect((await pagina('coordenador', { escopo: 'todos', q: 'Primeira Busca', tipoBusca: 'nome' })).itens).toEqual(
      [],
    );
    // O nome exibido é o atual do cadastro, com a matrícula do vínculo.
    const item = (await pagina('coordenador', { escopo: 'todos', q: pessoa.matricula })).itens[0];
    expect(item).toMatchObject({ nome: 'Pessoa Renomeada Fictícia', matricula: pessoa.matricula });
    // Muitas emissões de uma pessoa: todas aparecem pela matrícula, paginadas.
    const lote = pessoas[2];
    const esperadas = emitidas
      .filter((emissao) => emissao.pessoa === 2 && emissao.emissaoId !== emExclusao.emissaoId)
      .map((emissao) => emissao.emissaoId);
    expect(new Set(ids(await todas('coordenador', { escopo: 'todos', q: lote.matricula })))).toEqual(
      new Set(esperadas),
    );
  });

  it('filtra o período em dias inteiros no fuso America/Sao_Paulo', async () => {
    expect(ids((await pagina('coordenador', { escopo: 'todos', de: '2025-03-10', ate: '2025-03-10' })).itens)).toEqual([
      limiteInicio.emissaoId,
    ]);
    expect(ids((await pagina('coordenador', { escopo: 'todos', de: '2025-03-09', ate: '2025-03-09' })).itens)).toEqual([
      limiteFim.emissaoId,
    ]);
    expect(ids((await pagina('coordenador', { escopo: 'todos', ate: '2025-03-10' })).itens)).toEqual([
      limiteInicio.emissaoId,
      limiteFim.emissaoId,
    ]);
    expect(ids((await pagina('coordenador', { escopo: 'todos', de: '2025-03-11', ate: '2025-12-31' })).itens)).toEqual(
      [],
    );
    const desdeOntem = await todas('coordenador', { escopo: 'todos', de: '2025-03-10' });
    expect(ids(desdeOntem)).toContain(limiteInicio.emissaoId);
    expect(ids(desdeOntem)).not.toContain(limiteFim.emissaoId);
  });

  it('filtra por tipo, grupo e situação (cancelada)', async () => {
    const canceladas = await pagina('coordenador', { escopo: 'todos', de: '2000-01-01', situacao: 'cancelado' });
    expect(ids(canceladas.itens)).toEqual([cancelada.emissaoId]);
    expect(canceladas.itens[0]).toMatchObject({ status: 'cancelado', podeCancelar: false });
    const dofs = await todas('coordenador', { escopo: 'todos', de: '2000-01-01', grupo: 'DOF' });
    expect(ids(dofs)).toEqual([primeira.emissaoId]);
    expect(ids(await todas('coordenador', { escopo: 'todos', de: '2000-01-01', tipo: 'DOF' }))).toEqual([
      primeira.emissaoId,
    ]);
    const dtcs = await todas('coordenador', { escopo: 'todos', de: '2000-01-01', grupo: 'DTC', tipo: 'DTC_IPAM' });
    expect(dtcs.length).toBe(emitidas.length - 2);
    expect((await pagina('coordenador', { escopo: 'todos', de: '2000-01-01', tipo: 'DTC_INSS' })).itens).toEqual([]);
    const invalido = await buscar('coordenador', { escopo: 'todos', grupo: 'DOF', tipo: 'DTC_IPAM', numero: '1' });
    expect(invalido.status).toBe(400);
  });

  it('o analista só vê as próprias emissões; o escopo todos exige filtro e permissão', async () => {
    const proprias = emitidas
      .filter(
        (emissao) =>
          emissao.autorNome === 'Operador sintético analista' ||
          emissao.emitidoPorNome === 'Operador sintético analista',
      )
      .filter((emissao) => emissao.emissaoId !== emExclusao.emissaoId)
      .map((emissao) => emissao.emissaoId);
    expect(proprias.length).toBeGreaterThan(2);
    const doAnalista = await todas('analista', {});
    expect(new Set(ids(doAnalista))).toEqual(new Set(proprias));
    expect(doAnalista.every((item) => item.podeCancelar === false && item.podeExcluir === false)).toBe(true);
    // A busca por número de outra pessoa não acha nada no escopo do analista.
    const alheia = emitidas.find(
      (emissao) =>
        emissao.emitidoPorNome === 'Operador sintético coordenador' &&
        emissao.autorNome === 'Operador sintético coordenador',
    )!;
    expect((await pagina('analista', { numero: alheia.numero })).itens).toEqual([]);
    const todasAnalista = await buscar('analista', { escopo: 'todos', numero: '1' });
    expect(todasAnalista.status, todasAnalista.corpo).toBe(403);
    for (const quem of ['coordenador', 'admin', 'analista'] as const) {
      const semFiltro = await buscar(quem, { escopo: 'todos' });
      expect(semFiltro.status, quem).toBe(400);
      expect(JSON.parse(semFiltro.corpo).detail, quem).toBe(SEM_FILTRO);
    }
    const semFiltroComSituacao = await buscar('coordenador', { escopo: 'todos', situacao: 'cancelado', grupo: 'DTC' });
    expect(JSON.parse(semFiltroComSituacao.corpo).detail).toBe(SEM_FILTRO);
    // O coordenador, no escopo próprio, vê as que emitiu; o admin não emite, então não tem próprias.
    expect((await pagina('admin', {})).itens).toEqual([]);
    expect((await buscar('coordenador', { cpf: pessoas[0].cpf })).status).toBe(400);
  });

  it('o cursor percorre tudo sem repetir nem pular; cursor inexistente → 409', async () => {
    const visiveis = await api().banco.query<{ id: string }>(`
      SELECT e.id FROM documentos.emissao e JOIN documentos.emissao_aprovacao a ON a.emissao_id = e.id
      WHERE NOT EXISTS (SELECT 1 FROM documentos.exclusao_documento x WHERE x.documento_id = e.documento_id AND x.status = 'pendente')
      ORDER BY e.emitido_em DESC, e.id DESC`);
    const percorridas = await todas('coordenador', { escopo: 'todos', de: '2000-01-01' });
    expect(ids(percorridas)).toEqual(visiveis.rows.map((linha) => linha.id));
    expect(new Set(ids(percorridas)).size).toBe(percorridas.length);
    // Páginas menores também cobrem o todo, sem repetição.
    const pequenas: ItemEmissao[] = [];
    let cursor: string | null = null;
    do {
      const atual = await pagina('coordenador', {
        escopo: 'todos',
        de: '2000-01-01',
        limite: '7',
        ...(cursor ? { cursor } : {}),
      });
      expect(atual.itens.length).toBeLessThanOrEqual(7);
      pequenas.push(...atual.itens);
      cursor = atual.proximoCursor;
    } while (cursor);
    expect(ids(pequenas)).toEqual(ids(percorridas));
    const inexistente = await buscar('coordenador', { escopo: 'todos', de: '2000-01-01', cursor: randomUUID() });
    expect(inexistente.status).toBe(409);
    expect(JSON.parse(inexistente.corpo).detail).toBe('A lista mudou; recomece a busca.');
  });

  it('a exclusão pendente oculta a linha; para o admin, a linha aparece como "Exclusão em andamento"', async () => {
    expect(ids((await pagina('coordenador', { escopo: 'todos', numero: emExclusao.numero })).itens)).toEqual([]);
    const doAdmin = await pagina('admin', { escopo: 'todos', numero: emExclusao.numero });
    expect(ids(doAdmin.itens)).toEqual([emExclusao.emissaoId]);
    expect(doAdmin.itens[0]).toMatchObject({
      exclusaoEmAndamento: true,
      podeCancelar: false,
      podeExcluir: false,
      podeCopiar: false,
    });
    const outra = await pagina('admin', { escopo: 'todos', numero: primeira.numero });
    expect(outra.itens[0]).toMatchObject({
      exclusaoEmAndamento: false,
      podeCancelar: true,
      podeExcluir: true,
      podeCopiar: false,
    });
  });

  it('cada item traz autor, conferência literal e quem conferiu (permissoes-e-emissao §6), com as flags da regra atual', async () => {
    const [semConferencia] = (await pagina('coordenador', { escopo: 'todos', numero: primeira.numero })).itens;
    expect(semConferencia).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético analista',
      conferencia: 'sem_conferencia',
      conferidoPorNome: null,
      conferidoEm: null,
      podeCancelar: false,
      podeExcluir: false,
    });
    // Coordenador: copia (histórico de terceiros) e baixa só com PDF disponível (o worker de PDF está desligado).
    expect(semConferencia.podeCopiar).toBe(true);
    expect(semConferencia.podeBaixar).toBe(false);
    const [peloCoordenador] = (
      await pagina('coordenador', { escopo: 'todos', numero: conferidaPorCoordenador.numero, grupo: 'DTC' })
    ).itens;
    expect(peloCoordenador).toMatchObject({
      autorNome: 'Operador sintético analista',
      conferencia: 'coordenador',
      conferidoPorNome: 'Operador sintético coordenador',
      emitidoPorNome: 'Operador sintético coordenador',
    });
    expect(peloCoordenador.conferidoEm).not.toBeNull();
    const [doAnalista2] = (await pagina('analista2', {})).itens;
    expect(doAnalista2).toMatchObject({ podeCopiar: true, podeCancelar: false, podeExcluir: false });
  });

  it('audita só os nomes dos filtros, nunca os valores (historico_consultado e historico_geral_consultado)', async () => {
    const ultima = async () =>
      (
        await api().banco.query<{ acao: string; detalhes: Record<string, unknown>; pessoa_id: string | null }>(
          'SELECT acao, detalhes, pessoa_id FROM seguranca.auditoria ORDER BY id DESC LIMIT 1',
        )
      ).rows[0];
    await pagina('coordenador', { escopo: 'todos', numero: primeira.numero, de: '2000-01-01', ate: '2100-01-01' });
    expect(await ultima()).toMatchObject({
      acao: 'historico_geral_consultado',
      detalhes: { filtros: ['numero', 'periodo'] },
    });
    const pessoa = pessoas[0];
    await pagina('coordenador', { escopo: 'todos', q: pessoa.cpf, tipoBusca: 'cpf', situacao: 'emitido' });
    const comCpf = await ultima();
    expect(comCpf).toMatchObject({ acao: 'historico_geral_consultado', detalhes: { filtros: ['situacao', 'termo'] } });
    const texto = JSON.stringify(comCpf);
    for (const proibido of [pessoa.cpf, pessoa.nome, 'Renomeada', pessoa.matricula, 'cpf'])
      expect(texto).not.toContain(proibido);
    await pagina('analista', { grupo: 'DOF' });
    expect(await ultima()).toMatchObject({ acao: 'historico_consultado', detalhes: { filtros: ['grupo'] } });
    await pagina('analista', {});
    expect(await ultima()).toMatchObject({ acao: 'historico_consultado', detalhes: { filtros: [] } });
  });

  it('responde cada busca em menos de 1 s com mais de 200 emissões (SC-004)', () => {
    expect(duracoes.length).toBeGreaterThan(30);
    const lentas = duracoes.filter((duracao) => duracao.ms >= 1000);
    expect(lentas, JSON.stringify(lentas)).toEqual([]);
  });
});
