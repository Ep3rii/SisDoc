// Importação única pelo canal arquivo (spec 000-baseline, US4): matrícula 2, modo completa e motor de carga.
import { describe, expect, it } from 'vitest';
import { gerarPacoteSintetico, type PacoteSintetico } from './apoio/modelo-sintetico';
import { zipDoPacote } from './apoio/pacote-arquivos';
import { lerPacote, prepararAmbienteImportacao, processarCarga } from './apoio/ambiente-importacao';

describe('Importação única pelo canal arquivo', () => {
  const amb = prepararAmbienteImportacao();
  const { banco, enviar, gravar, contar, processarSemGravar, usuarios } = amb;

  it('matrícula 2 repetida no envio ou já usada por outra matrícula vira divergência e não derruba a carga', async () => {
    const opcoesGerador = { segundaMatriculaACada: 0, segundoVinculoACada: 0, historicosPorVinculo: 1 };
    const base = gerarPacoteSintetico({ pessoas: 1, inicio: 830, ...opcoesGerador });
    base.matricula[0] = { ...base.matricula[0], matricula_2: 'M2-830' };
    await gravar(zipDoPacote(base));

    const novo = gerarPacoteSintetico({ pessoas: 4, inicio: 831, ...opcoesGerador });
    novo.matricula[0] = { ...novo.matricula[0], matricula_2: 'M2-830' };
    novo.matricula[1] = { ...novo.matricula[1], matricula_2: 'M2-REPETIDA' };
    novo.matricula[2] = { ...novo.matricula[2], matricula_2: 'M2-REPETIDA' };
    novo.matricula[3] = { ...novo.matricula[3], matricula_2: 'M2-834' };
    // A matrícula que já tem a matrícula 2 no cadastro vem de novo, igual: não é divergência (quem diverge
    // é a outra matrícula que reivindica a mesma matrícula 2).
    for (const tabela of ['pessoa', 'matricula', 'vinculo', 'historico_funcional', 'historico_financeiro'] as const) {
      (novo[tabela] as unknown[]).push(...base[tabela]);
    }
    const relatorio = await gravar(zipDoPacote(novo));
    expect(relatorio.cargaId).not.toBeNull();
    expect(relatorio.contagens.matricula).toMatchObject({ linhas: 5, incluir: 1, inalteradas: 1, divergentes: 3 });
    const divergentes = relatorio.ocorrencias.filter((o) => o.tabela === 'matricula' && o.tipo === 'divergente');
    expect(divergentes.map((o) => o.posicao)).toEqual([2, 3, 4]);
    expect(divergentes[0].motivo).toContain('outra matrícula');
    expect(divergentes[1].motivo).toContain('mais de uma matrícula');
    expect(JSON.stringify(relatorio)).not.toContain('M2-');
    // Vínculos e históricos da matrícula divergente não são gravados; o restante da carga segue.
    expect(relatorio.contagens.vinculo).toMatchObject({ incluir: 1, inalteradas: 1, rejeitadas: 3 });
    expect(relatorio.contagens.historico_funcional).toMatchObject({ incluir: 1, inalteradas: 1, rejeitadas: 3 });
    expect(relatorio.contagens.historico_financeiro).toMatchObject({ incluir: 1, inalteradas: 1, rejeitadas: 3 });
    expect(relatorio.contagens.pessoa).toMatchObject({ incluir: 4, inalteradas: 1 });
    const gravadas = (
      await banco().query<{ matricula: string; matricula_2: string | null }>(
        'SELECT matricula, matricula_2 FROM nucleo.matricula WHERE matricula = ANY($1::text[]) ORDER BY matricula',
        [novo.matricula.map((m) => m.matricula)],
      )
    ).rows;
    expect(gravadas).toEqual([
      { matricula: '100830', matricula_2: 'M2-830' },
      { matricula: '100834', matricula_2: 'M2-834' },
    ]);
    expect(
      (
        await banco().query('SELECT count(*)::int AS total FROM nucleo.vinculo WHERE matricula = ANY($1::text[])', [
          ['100831', '100832', '100833'],
        ])
      ).rows[0].total,
    ).toBe(0);
  });

  it('modo completa não acusa como ausente o registro que veio no envio em linha recusada', async () => {
    const base = gerarPacoteSintetico({
      pessoas: 2,
      inicio: 840,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 1,
    });
    expect(base.dependente).toHaveLength(1);
    await gravar(zipDoPacote(base));
    const pessoaId = (
      await banco().query<{ id: string }>('SELECT id::text FROM nucleo.pessoa WHERE cpf_hash = $1', [
        amb.protetor.hashCpf(base.pessoa[0].cpf),
      ])
    ).rows[0].id;
    const titularDependente = (
      await banco().query<{ id: string }>('SELECT id::text FROM nucleo.pessoa WHERE cpf_hash = $1', [
        amb.protetor.hashCpf(base.dependente[0].cpf_titular),
      ])
    ).rows[0].id;

    const envio: PacoteSintetico = structuredClone(base);
    // Uma linha recusada na leitura por tabela, com a chave do registro existente intacta.
    envio.pessoa[0] = { ...envio.pessoa[0], data_nascimento: '2020-13-45' };
    envio.matricula[0] = { ...envio.matricula[0], matricula_2: 'M'.repeat(16) };
    envio.vinculo[0] = { ...envio.vinculo[0], data_desligamento: '1900-01-01' };
    envio.historico_funcional[0] = { ...envio.historico_funcional[0], tipo: 'FALTA', situacao: 'GOZADAS' };
    envio.historico_financeiro[0] = { ...envio.historico_financeiro[0], valor: 'abc' };
    envio.dependente[0] = { ...envio.dependente[0], cpf_dependente: envio.dependente[0].cpf_titular };
    const relatorio = await processarSemGravar(lerPacote(zipDoPacote(envio)), { completa: true });
    const recusadas = relatorio.ocorrencias
      .filter((o) => o.tipo === 'rejeitada')
      .map((o) => o.tabela)
      .sort();
    expect(recusadas).toEqual([
      'dependente',
      'historico_financeiro',
      'historico_funcional',
      'matricula',
      'pessoa',
      'vinculo',
    ]);
    const removidas = relatorio.ocorrencias.filter((o) => o.tipo === 'removida');
    expect(removidas.length).toBeGreaterThan(0);
    const acusadas = removidas.map((o) => `${o.tabela}: ${o.motivo}`);
    expect(acusadas.filter((m) => m.includes(pessoaId))).toEqual([]);
    expect(acusadas.filter((m) => m.includes(`Matrícula ${base.matricula[0].matricula} `))).toEqual([]);
    expect(
      acusadas.filter((m) => m.includes(`Vínculo ${base.vinculo[0].matricula}/${base.vinculo[0].numero_vinculo} `)),
    ).toEqual([]);
    expect(
      acusadas.filter(
        (m) => m.includes(`Histórico ${base.historico_funcional[0].id} `) && m.startsWith('historico_funcional'),
      ),
    ).toEqual([]);
    expect(
      acusadas.filter(
        (m) => m.includes(`Histórico ${base.historico_financeiro[0].id} `) && m.startsWith('historico_financeiro'),
      ),
    ).toEqual([]);
    expect(acusadas.filter((m) => m.includes(`da pessoa ${titularDependente} `))).toEqual([]);
  });

  it('modo completa não acusa como ausente o registro que veio no envio e ficou divergente ou recusado pelo motor', async () => {
    const base = gerarPacoteSintetico({
      pessoas: 1,
      inicio: 850,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 0,
    });
    await gravar(zipDoPacote(base));
    const outra = gerarPacoteSintetico({
      pessoas: 1,
      inicio: 851,
      segundaMatriculaACada: 0,
      segundoVinculoACada: 0,
      historicosPorVinculo: 0,
    });
    await gravar(zipDoPacote(outra));
    // A matrícula de base vem atribuída a outra pessoa (divergente); o vínculo dela vem repetido (o segundo é recusado).
    const envio: PacoteSintetico = structuredClone(base);
    envio.matricula[0] = { ...envio.matricula[0], cpf: outra.pessoa[0].cpf };
    envio.vinculo.push({ ...envio.vinculo[0] });
    const relatorio = await processarSemGravar(lerPacote(zipDoPacote(envio, ['pessoa', 'matricula', 'vinculo'])), {
      completa: true,
    });
    expect(relatorio.ocorrencias.some((o) => o.tabela === 'matricula' && o.tipo === 'divergente')).toBe(true);
    expect(relatorio.ocorrencias.some((o) => o.tabela === 'vinculo' && o.tipo === 'rejeitada')).toBe(true);
    const acusadas = relatorio.ocorrencias.filter((o) => o.tipo === 'removida').map((o) => o.motivo);
    expect(acusadas.filter((m) => m.includes(`Matrícula ${base.matricula[0].matricula} `))).toEqual([]);
    expect(acusadas.filter((m) => m.includes(`Vínculo ${base.vinculo[0].matricula}/1 `))).toEqual([]);
  });

  it('contagens do relatório incluem as rejeitadas e as divergentes vindas da leitura', async () => {
    const lido = lerPacote(
      zipDoPacote(gerarPacoteSintetico({ pessoas: 1, inicio: 860, segundaMatriculaACada: 0, segundoVinculoACada: 0 }), [
        'vinculo',
      ]),
    );
    const relatorio = await processarSemGravar(lido, {
      ocorrenciasLeitura: [
        { tabela: 'vinculo', posicao: 3, tipo: 'rejeitada', motivo: 'Linha recusada na leitura (teste).' },
        { tabela: 'vinculo', posicao: 4, tipo: 'divergente', motivo: 'Linha divergente na leitura (teste).' },
        { tabela: 'vinculo', posicao: 5, tipo: 'divergente', motivo: 'Linha divergente na leitura (teste).' },
      ],
    });
    // 1 linha no pacote (recusada pelo motor: a matrícula não existe) + 1 recusada e 2 divergentes na leitura.
    expect(relatorio.contagens.vinculo).toMatchObject({ linhas: 4, rejeitadas: 2, divergentes: 2 });
  });

  it('não grava nada quando a gravação falha no meio e serializa cargas simultâneas', async () => {
    const poolAplicativo = amb.poolAplicativo;
    if (!poolAplicativo) throw new Error('Pool indisponível.');
    const antes = {
      pessoa: await contar('pessoa'),
      vinculo: await contar('vinculo'),
      cargas: (await banco().query('SELECT count(*)::int AS total FROM importacao.carga')).rows[0].total,
    };
    const pacote = gerarPacoteSintetico({ pessoas: 5, inicio: 900 });
    const lido = lerPacote(zipDoPacote(pacote));
    const cliente = await poolAplicativo.connect();
    try {
      await cliente.query('BEGIN');
      // Falha sintética na gravação dos vínculos, depois de pessoas e matrículas já inseridas na transação.
      const consultaOriginal = cliente.query.bind(cliente);
      const comFalha = new Proxy(cliente, {
        get(alvo, propriedade) {
          if (propriedade !== 'query') return Reflect.get(alvo, propriedade);
          return (texto: unknown, ...resto: unknown[]) => {
            if (typeof texto === 'string' && texto.includes('INSERT INTO nucleo.vinculo'))
              return Promise.reject(new Error('Falha sintética de disco.'));
            return (consultaOriginal as (...a: unknown[]) => unknown)(texto, ...resto);
          };
        },
      });
      await expect(
        processarCarga(comFalha, amb.protetor, lido.pacote, {
          canal: 'arquivo',
          modo: 'incremental',
          usuarioId: usuarios.get('admin')?.id ?? null,
          gravar: true,
          hashPacote: 'f'.repeat(64),
          tabelas: lido.tabelas,
          ocorrenciasLeitura: lido.ocorrencias,
        }),
      ).rejects.toThrow('Falha sintética de disco.');
      await cliente.query('ROLLBACK');
    } finally {
      cliente.release();
    }
    expect(await contar('pessoa')).toBe(antes.pessoa);
    expect((await banco().query('SELECT count(*)::int AS total FROM importacao.carga')).rows[0].total).toBe(
      antes.cargas,
    );

    const [a, b] = await Promise.all([
      enviar(zipDoPacote(gerarPacoteSintetico({ pessoas: 10, inicio: 950 })), { gravar: true }),
      enviar(zipDoPacote(gerarPacoteSintetico({ pessoas: 10, inicio: 970 })), { gravar: true }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await contar('pessoa')).toBe(antes.pessoa + 20);
    expect(await contar('vinculo')).toBeGreaterThan(antes.vinculo);
  });
});
