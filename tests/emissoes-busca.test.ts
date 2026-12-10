// Fatia 9 (T138; contracts/emitidos-busca.md; research.md R7; US6 cena 1; FR-025; SC-004): busca de emissões no
// servidor, num cluster descartável com mais de 200 emissões exclusivamente fictícias.
import { type ItemEmissao } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { MATRICULA_2, montarCenarioEmissoesBusca, type Emitida } from './apoio/cenario-emissoes-busca';

const SEM_FILTRO = 'Informe um número, um termo ou um período para buscar em todas as emissões.';

describe('busca de documentos emitidos no servidor (fatia 9)', () => {
  const { api, pessoas, emitidas, referencias, duracoes, buscar, pagina, todas, ids } = montarCenarioEmissoesBusca();
  let primeira: Emitida;
  let conferidaPorCoordenador: Emitida;
  let cancelada: Emitida;
  let emExclusao: Emitida;
  let limiteInicio: Emitida;
  let limiteFim: Emitida;
  beforeAll(() => {
    ({ primeira, conferidaPorCoordenador, cancelada, emExclusao, limiteInicio, limiteFim } = referencias);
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
