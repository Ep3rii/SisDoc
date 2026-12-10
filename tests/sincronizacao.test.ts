// Pull da API externa (spec 000-baseline, US6): entra na importação única como carga `canal=api`.
// Banco, serviço e API externa são descartáveis e fictícios (127.0.0.1); nada toca a Produção.
import { documentoDtcSchema, paginaBuscaServidoresSchema } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { CHAVE_BLOQUEIO_IMPORTACAO } from '../apps/api/dist/importacao/estado-importacao.js';
import { pacoteVazio } from '../apps/api/dist/importacao/pacote.js';
import { adicionarItemAoPacote } from '../apps/api/dist/sincronizacao/mapeamento-sincronizacao.js';
import { cpfFicticioSimulado, pessoaFicticia } from './apoio/api-simulada.js';
import { prepararAmbienteSincronizacao } from './apoio/ambiente-sincronizacao';
import { portaLivre } from './apoio/banco-descartavel';
import { anosSemOcorrencias } from './apoio/periodos-sinteticos.js';
import { gravarCargaArquivo, semDadosPessoais, servicoSincronizacao } from './apoio/sincronizacao-simulada';

describe('Pull da API externa (simulada) na importação única', () => {
  const amb = prepararAmbienteSincronizacao();
  const { banco, sessao, requisitar, pedirSincronizacao, subirAplicacao, configuracaoSinc } = amb;
  const { pull, situacao, cargasApi, ocorrencias, cargoDoVinculo, contarNucleo, usuarios, pools } = amb;

  it('primeiro pull vira completo e grava uma carga canal=api; item inválido vira ocorrência sem dado pessoal', async () => {
    expect((await situacao()).avisoAtraso).toBe(true);
    const depois = await pull('incremental');
    expect(depois).toMatchObject({
      configurada: true,
      falhasConsecutivas: 0,
      suspensoAte: null,
      avisoAtraso: false,
      emAndamento: false,
    });
    expect(depois.ultimoResultado).toMatch(/^Pull completa: 6 itens lidos, 25 inclusões, 0 alterações, 1 ocorrências/);
    expect(amb.api.requisicoes.slice(-3).map((pedido) => pedido.alteradoDesde)).toEqual([null, 'c2', 'c4']);
    const cargas = await cargasApi();
    expect(cargas).toHaveLength(1);
    expect(cargas[0]).toMatchObject({
      id: depois.ultimaCargaId,
      canal: 'api',
      modo: 'completa',
      situacao: 'gravada',
      usuario: 'Operador sintético admin',
      podeDesfazer: true,
    });
    expect(cargas[0].contagens.pessoa).toMatchObject({ incluir: 5, rejeitadas: 1 });
    const lista = await ocorrencias(cargas[0].id);
    expect(lista).toEqual([expect.objectContaining({ tabela: 'pessoa', tipo: 'rejeitada', posicao: 6 })]);
    semDadosPessoais(JSON.stringify(lista) + JSON.stringify(depois));
    const estado = await banco().query<{ cursor: string }>('SELECT cursor FROM importacao.pull_estado');
    expect(estado.rows[0].cursor).toBe('s6');
    const busca = await requisitar({
      metodo: 'GET',
      rota: `servidores?q=${encodeURIComponent('A0004')}&tipo=matricula`,
      sessao: sessao('analista'),
    });
    expect(paginaBuscaServidoresSchema.parse(JSON.parse(busca.corpo)).itens).toEqual([
      expect.objectContaining({ matricula: 'A0004', numeroVinculo: 1 }),
    ]);
    // Nenhuma coluna de origem foi criada para rastrear o pull: a carga é o rastro.
    expect(await contarNucleo('vinculo WHERE carga_id = $1', [cargas[0].id])).toBe(5);
  });

  it('pull sem mudanças não grava carga; incremental grava só o que mudou e pode ser desfeito', async () => {
    const semMudanca = await pull('incremental');
    expect(semMudanca.ultimoResultado).toBe('Pull incremental: 0 itens lidos; sem mudanças.');
    expect(await cargasApi()).toHaveLength(1);
    expect(amb.api.requisicoes.at(-1)?.alteradoDesde).toBe('s6');

    amb.api.definir(pessoaFicticia(2, { cargo: 'Cargo alterado ficticio' }));
    const alterado = await pull('incremental');
    expect(alterado.ultimoResultado).toBe(
      'Pull incremental: 1 item lido, 0 inclusões, 1 alterações, 0 ocorrências para conferência.',
    );
    const cargas = await cargasApi();
    expect(cargas).toHaveLength(2);
    expect(await cargoDoVinculo('A0002')).toBe('Cargo alterado ficticio');
    const desfeita = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas/${alterado.ultimaCargaId}/desfazer`,
      sessao: sessao('admin'),
    });
    expect(desfeita.status, desfeita.corpo).toBe(200);
    expect(await cargoDoVinculo('A0002')).toBe('Cargo ficticio');
  });

  it('removido na origem vira ocorrência; completo sob demanda acusa ausentes; nada é apagado', async () => {
    amb.api.remover(cpfFicticioSimulado(700000003));
    const removido = await pull('incremental');
    const lista = await ocorrencias(removido.ultimaCargaId ?? '');
    expect(lista).toEqual([expect.objectContaining({ tabela: 'pessoa', tipo: 'removida' })]);
    expect(await contarNucleo("matricula WHERE matricula = 'A0003'")).toBe(1);

    const completo = await pull('completa');
    expect(
      amb.api.requisicoes.find((pedido, indice) => indice === amb.api.requisicoes.length - 3)?.alteradoDesde,
    ).toBeNull();
    const ausentes = await ocorrencias(completo.ultimaCargaId ?? '');
    expect(
      ausentes
        .filter((o) => o.tipo === 'removida')
        .map((o) => o.tabela)
        .sort(),
    ).toEqual(['historico_financeiro', 'historico_funcional', 'matricula', 'pessoa', 'vinculo']);
    semDadosPessoais(JSON.stringify(ausentes));
    expect(await contarNucleo("vinculo WHERE matricula = 'A0003'")).toBe(1);
  });

  it('registro alterado por carga de arquivo depois do último pull não é sobrescrito e vira divergente', async () => {
    const admin = usuarios.get('admin');
    if (!admin) throw new Error('Administrador sintético ausente.');
    const pacote = pacoteVazio();
    adicionarItemAoPacote(pessoaFicticia(4, { cargo: 'Cargo vindo do arquivo' }), 1, pacote, []);
    expect(await gravarCargaArquivo(pools[0], amb.protetor, pacote, admin.id)).not.toBeNull();
    amb.api.definir(pessoaFicticia(4, { cargo: 'Cargo vindo da API' }));
    const resultado = await pull('incremental');
    expect(await cargoDoVinculo('A0004')).toBe('Cargo vindo do arquivo');
    const lista = await ocorrencias(resultado.ultimaCargaId ?? '');
    expect(lista).toEqual([expect.objectContaining({ tabela: 'vinculo', tipo: 'divergente' })]);
    expect(lista[0].motivo).toContain('carga de arquivo depois do último pull');
  });

  it('pull espera outra carga em andamento e não roda em paralelo consigo mesmo', async () => {
    amb.api.definir(pessoaFicticia(5, { cargo: 'Cargo depois da espera' }));
    const bloqueador = await pools[0].connect();
    try {
      await bloqueador.query('BEGIN');
      await bloqueador.query('SELECT pg_advisory_xact_lock($1, $2)', [...CHAVE_BLOQUEIO_IMPORTACAO]);
      const inicio = await pedirSincronizacao('incremental');
      expect(inicio.status, inicio.corpo).toBe(202);
      const segundo = await pedirSincronizacao('completa');
      expect(segundo.status).toBe(409);
      expect(segundo.corpo).toContain('em andamento');
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect((await situacao()).emAndamento).toBe(true);
      expect(await cargoDoVinculo('A0005')).toBe('Cargo ficticio');
      await bloqueador.query('COMMIT');
    } finally {
      bloqueador.release();
    }
    await amb.servico.aguardarExecucao();
    expect(await cargoDoVinculo('A0005')).toBe('Cargo depois da espera');
  });

  it('5 falhas seguidas suspendem o pull com aviso; atraso após 2× o intervalo; sucesso zera', async () => {
    amb.api.regraFalha = () => ({ tipo: 'status', status: 401 });
    try {
      for (let tentativa = 1; tentativa <= 5; tentativa += 1) {
        const resultado = await pull('incremental');
        expect(resultado.falhasConsecutivas).toBe(tentativa);
        expect(resultado.ultimoResultado).toContain('recusou a credencial');
      }
      const suspenso = await situacao();
      expect(suspenso.suspensoAte).not.toBeNull();
      const recusado = await pedirSincronizacao('incremental');
      expect(recusado.status).toBe(409);
      expect(recusado.corpo).toContain('suspenso após 5 falhas');
      const pedidos = amb.api.requisicoes.length;
      await banco().query("UPDATE importacao.pull_estado SET proximo_previsto_em = now() - interval '1 minute'");
      await amb.servico.verificarAgenda();
      expect(amb.api.requisicoes.length).toBe(pedidos);
    } finally {
      amb.api.regraFalha = null;
    }
    await banco().query(
      "UPDATE importacao.pull_estado SET suspenso_ate = now() - interval '1 minute', ultimo_sucesso_em = now() - interval '1441 minutes'",
    );
    expect(await situacao()).toMatchObject({ suspensoAte: null, avisoAtraso: true });
    await banco().query("UPDATE importacao.pull_estado SET ultimo_sucesso_em = now() - interval '1439 minutes'");
    expect((await situacao()).avisoAtraso).toBe(false);
    const recuperado = await pull('incremental');
    expect(recuperado).toMatchObject({ falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false });
  });

  it('agenda: pull só quando a hora prevista chega; ao subir, um único pull de recuperação', async () => {
    const pedidos = () => amb.api.requisicoes.length;
    await banco().query("UPDATE importacao.pull_estado SET proximo_previsto_em = now() + interval '1 hour'");
    let antes = pedidos();
    await amb.servico.verificarAgenda();
    await amb.servico.recuperarAoSubir();
    expect(pedidos()).toBe(antes);

    await banco().query("UPDATE importacao.pull_estado SET proximo_previsto_em = now() - interval '3 hours'");
    antes = pedidos();
    await amb.servico.recuperarAoSubir();
    expect(pedidos()).toBe(antes + 1);
    const depois = await situacao();
    expect(new Date(depois.proximoPrevistoEm ?? 0).getTime()).toBeGreaterThan(Date.now() + 700 * 60000);
    await amb.servico.recuperarAoSubir();
    expect(pedidos()).toBe(antes + 1);

    await banco().query('UPDATE importacao.pull_estado SET proximo_previsto_em = NULL');
    await amb.servico.recuperarAoSubir();
    expect(pedidos()).toBe(antes + 1);
    expect((await situacao()).proximoPrevistoEm).not.toBeNull();
  });

  it('API fora do ar não impede o trabalho: busca, cálculo e DTC seguem funcionando', async () => {
    const portaApp = await portaLivre();
    const portaFechada = await portaLivre();
    const appBloqueado = await subirAplicacao(portaApp, configuracaoSinc(`http://127.0.0.1:${portaFechada}`));
    const servicoBloqueado = servicoSincronizacao(appBloqueado);
    servicoBloqueado.opcoesCliente = { esperar: async () => undefined };
    await banco().query('UPDATE importacao.pull_estado SET falhas_consecutivas = 0, suspenso_ate = NULL');
    const falhou = await pull('incremental', portaApp, servicoBloqueado);
    expect(falhou.ultimoResultado).toContain('Não foi possível conectar');

    const busca = await requisitar({
      metodo: 'GET',
      rota: 'servidores?q=A0001&tipo=matricula',
      sessao: sessao('analista'),
      porta: portaApp,
    });
    expect(busca.status, busca.corpo).toBe(200);
    const encontrado = paginaBuscaServidoresSchema.parse(JSON.parse(busca.corpo)).itens[0];
    const fonte = { pessoaId: encontrado.pessoaId, vinculoId: encontrado.vinculoId };
    const anos = anosSemOcorrencias(Array.from({ length: 5 }, (_, i) => 1990 + i));
    const calculo = await requisitar({
      metodo: 'POST',
      rota: 'calculos',
      sessao: sessao('admin'),
      porta: portaApp,
      corpo: { ...fonte, inicio: '1990-01-01', fim: '1994-12-31', confirmacaoDados: true, anos },
    });
    expect(calculo.status, calculo.corpo).toBe(200);
    const criado = await requisitar({
      metodo: 'POST',
      rota: 'dtc',
      sessao: sessao('analista'),
      porta: portaApp,
      corpo: {
        tipo: 'DTC_IPAM',
        ...fonte,
        confirmacaoDados: true,
        periodos: [{ inicio: '1990-01-01', fim: '1994-12-31', anos, categoria: null, cargo: null }],
        cargos: [],
        inss: null,
        processo: '1234/5678',
        confirmarInicioAjustado: false,
      },
    });
    expect(criado.status, criado.corpo).toBe(201);
    expect(documentoDtcSchema.parse(JSON.parse(criado.corpo))).toMatchObject({ matricula: 'A0001', numeroVinculo: 1 });
  });

  it('matrícula 2 repetida no pull ou já usada por outra matrícula vira divergência sem perder o pull', async () => {
    await banco().query('UPDATE importacao.pull_estado SET falhas_consecutivas = 0, suspenso_ate = NULL');
    const comMatricula2 = (indice: number, matricula2: string) => {
      const item = pessoaFicticia(indice) as { matriculas: Record<string, unknown>[] };
      item.matriculas[0].matricula_2 = matricula2;
      return item;
    };
    amb.api.definir(comMatricula2(1, 'M2-A0001'));
    expect(await pull('incremental')).toMatchObject({ falhasConsecutivas: 0 });

    amb.api.definir(comMatricula2(21, 'M2-A0001'));
    amb.api.definir(comMatricula2(22, 'M2-REPETIDA'));
    amb.api.definir(comMatricula2(23, 'M2-REPETIDA'));
    amb.api.definir(comMatricula2(24, 'M2-A0024'));
    const depois = await pull('incremental');
    expect(depois).toMatchObject({ falhasConsecutivas: 0, suspensoAte: null });
    expect(depois.ultimoResultado).toMatch(/^Pull incremental: 4 itens lidos, /);
    const lista = await ocorrencias(depois.ultimaCargaId ?? '');
    expect(lista.filter((o) => o.tabela === 'matricula' && o.tipo === 'divergente').map((o) => o.posicao)).toEqual([
      1, 2, 3,
    ]);
    expect(lista.filter((o) => o.tabela === 'vinculo' && o.tipo === 'rejeitada').map((o) => o.posicao)).toEqual([
      1, 2, 3,
    ]);
    expect(lista.filter((o) => o.tabela === 'historico_funcional' && o.tipo === 'rejeitada')).toHaveLength(3);
    const texto = JSON.stringify(lista) + JSON.stringify(depois);
    semDadosPessoais(texto);
    for (const indice of [21, 22, 23, 24]) expect(texto).not.toContain(cpfFicticioSimulado(700000000 + indice));
    const matriculas = (
      await banco().query<{ matricula: string; matricula_2: string | null }>(
        "SELECT matricula, matricula_2 FROM nucleo.matricula WHERE matricula IN ('A0001', 'A0021', 'A0022', 'A0023', 'A0024') ORDER BY matricula",
      )
    ).rows;
    expect(matriculas).toEqual([
      { matricula: 'A0001', matricula_2: 'M2-A0001' },
      { matricula: 'A0024', matricula_2: 'M2-A0024' },
    ]);
  });

  it('pull completo não acusa como ausente o registro que veio no envio em linha recusada', async () => {
    // Pessoa existente com a própria linha inválida (nada do item é lido) e outra com só o vínculo inválido.
    const pessoaInvalida = pessoaFicticia(24) as { pessoa: Record<string, unknown> };
    pessoaInvalida.pessoa.data_nascimento = '1960-02-30';
    amb.api.definir(pessoaInvalida);
    const vinculoInvalido = pessoaFicticia(5) as { matriculas: { vinculos: Record<string, unknown>[] }[] };
    vinculoInvalido.matriculas[0].vinculos[0].data_desligamento = '1900-01-01';
    amb.api.definir(vinculoInvalido);
    const completo = await pull('completa');
    expect(completo).toMatchObject({ falhasConsecutivas: 0 });
    const lista = await ocorrencias(completo.ultimaCargaId ?? '');
    expect(lista.filter((o) => o.tipo === 'rejeitada').map((o) => o.tabela)).toEqual(
      expect.arrayContaining(['pessoa', 'vinculo']),
    );
    const removidas = lista.filter((o) => o.tipo === 'removida');
    // A0003 foi removida na origem e não vem no completo: continua acusada.
    expect(removidas.some((o) => o.tabela === 'matricula' && o.motivo.includes('A0003'))).toBe(true);
    const pessoa24 = (
      await banco().query<{ id: string }>('SELECT id::text FROM nucleo.pessoa WHERE cpf_hash = $1', [
        amb.protetor.hashCpf(cpfFicticioSimulado(700000024)),
      ])
    ).rows[0].id;
    const acusadas = removidas.map((o) => o.motivo);
    expect(acusadas.filter((m) => m.includes(pessoa24))).toEqual([]);
    expect(acusadas.filter((m) => m.includes('A0024') || m.includes('A0005'))).toEqual([]);
    expect(acusadas.filter((m) => /Histórico (800024|900024|800005|900005) /.test(m))).toEqual([]);
  });
});
