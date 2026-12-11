import { paginaBuscaServidoresSchema } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { z } from 'zod';
import { carregarConfiguracao } from '../../../../apps/api/dist/configuracao.js';
import { processarCarga as processarCargaNucleo } from '../../../../apps/api/dist/importacao/carga-nucleo.js';
import { ProtetorDados } from '../../../../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../../../../apps/api/dist/seguranca/senhas.js';
import { gerarPacoteSintetico } from '../../modelo-sintetico';
import { limiteTempo } from '../../tempo.js';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { entrarPerfis, requisitarApi } from '../http';

export async function prepararBusca(ambiente: AmbienteFundacao) {
  const { arquivoConfig } = ambiente;

  const config = await carregarConfiguracao(arquivoConfig);
  const protetor = new ProtetorDados(config.chaves);
  // ~35 mil pessoas fictícias; a cada 7, segunda matrícula; a cada 5, matrícula com dois vínculos.
  const volume = gerarPacoteSintetico({ pessoas: 35_000, inicio: 2_000_000, historicosPorVinculo: 0 });
  const alvo = gerarPacoteSintetico({ pessoas: 1, inicio: 35, historicosPorVinculo: 3 });
  alvo.matricula[1] = { ...alvo.matricula[1], matricula_2: 'ALT-35' };
  const cliente = await conectarBanco(ambiente, 'migrador');
  const senhaBusca = 'SenhaBuscaSintetica!12345';
  const hashSenha = await gerarHashSenha(senhaBusca);
  const perfis = ['analista', 'coordenador', 'admin'] as const;
  return { ambiente, alvo, cliente, hashSenha, perfis, protetor, senhaBusca, volume };
}

export async function carregarVolumeDeBusca(contexto: SaidaDe<typeof prepararBusca>) {
  const { alvo, cliente, hashSenha, perfis, protetor, volume } = contexto;

  for (const pacote of [volume, alvo]) {
    await cliente.query('BEGIN');
    const carga = await processarCargaNucleo(
      cliente,
      protetor,
      {
        pessoa: pacote.pessoa.map((dado, i) => ({ posicao: i + 2, dado })),
        matricula: pacote.matricula.map((dado, i) => ({ posicao: i + 2, dado })),
        vinculo: pacote.vinculo.map((dado, i) => ({ posicao: i + 2, dado })),
        dependente: pacote.dependente.map((dado, i) => ({ posicao: i + 2, dado })),
        historico_funcional: pacote.historico_funcional.map((dado, i) => ({ posicao: i + 2, dado })),
        historico_financeiro: pacote.historico_financeiro.map((dado, i) => ({ posicao: i + 2, dado })),
      },
      {
        canal: 'arquivo',
        modo: 'incremental',
        gravar: true,
        hashPacote: 'e'.repeat(64),
        usuarioId: (
          await cliente.query<{ id: string }>(
            "SELECT id::text FROM seguranca.usuario WHERE papel = 'admin' ORDER BY criado_em LIMIT 1",
          )
        ).rows[0].id,
        tabelas: ['pessoa', 'matricula', 'vinculo', 'dependente', 'historico_funcional', 'historico_financeiro'],
        ocorrenciasLeitura: [],
      },
    ).catch(async (erro: unknown) => {
      await cliente.query('ROLLBACK');
      throw erro;
    });
    expect(carga.relatorio.ocorrencias).toEqual([]);
    await cliente.query('COMMIT');
  }
  for (const papel of perfis) {
    await cliente.query(
      `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, 'Operador de busca sintético', $3, $4, false)`,
      [randomUUID(), `BUSCA-${papel.toUpperCase()}-SINTETICA`, hashSenha, papel],
    );
  }
  expect(
    (await cliente.query<{ total: number }>('SELECT count(*)::int AS total FROM nucleo.pessoa')).rows[0].total,
  ).toBeGreaterThanOrEqual(35_001);
  const pessoaAlvo = alvo.pessoa[0];
  const [matriculaA, matriculaB] = alvo.matricula.map((m) => m.matricula);
  const vinculosAlvo = alvo.vinculo.map((v) => `${v.matricula}/${v.numero_vinculo}`);
  expect(alvo.matricula).toHaveLength(2);
  expect(vinculosAlvo).toHaveLength(4);
  return { ...contexto, matriculaA, matriculaB, pessoaAlvo, vinculosAlvo };
}

type Contexto = SaidaDe<typeof carregarVolumeDeBusca>;
type Consultar = ReturnType<typeof criarConsultaCronometrada>['consultar'];

export async function conferirBuscaPorTermos(contexto: SaidaDe<typeof carregarVolumeDeBusca>) {
  const { perfis, senhaBusca } = contexto;
  const { portaHttps } = contexto.ambiente;

  const sessoes = await entrarPerfis(
    portaHttps,
    perfis.map((papel) => ({ chave: papel, matricula: `BUSCA-${papel.toUpperCase()}-SINTETICA` })),
    senhaBusca,
    'Cookie da busca sintética ausente.',
  );
  const analista = sessoes.get('analista');
  if (!analista) throw new Error('Sessão sintética ausente.');
  expect(
    (await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: '/api/v1/servidores?q=pessoa&tipo=nome' })).status,
  ).toBe(401);
  const { consultar, duracoes } = criarConsultaCronometrada(portaHttps, analista);
  await conferirBuscasPorCpfMatriculaENome(contexto, consultar);
  await conferirCpfOcultoEFiltrosInvalidos(contexto, analista, consultar);
  return { ...contexto, analista, consultar, duracoes, sessoes };
}

/** Consulta a busca como o analista e guarda a maior duração por tipo, que precisa ficar abaixo de 1 s. */
function criarConsultaCronometrada(portaHttps: number, analista: { cookie: string }) {
  const duracoes = { nome: 0, cpf: 0, matricula: 0 };
  const consultar = async (q: string, tipo: 'nome' | 'cpf' | 'matricula') => {
    const inicio = performance.now();
    const resposta = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: `/api/v1/servidores?tipo=${tipo}&q=${encodeURIComponent(q)}`,
      cookie: analista.cookie,
    });
    const duracao = performance.now() - inicio;
    duracoes[tipo] = Math.max(duracoes[tipo], duracao);
    expect(resposta.status, resposta.corpo).toBe(200);
    expect(duracao, `${tipo}: ${duracao.toFixed(1)} ms`).toBeLessThan(limiteTempo(1000));
    return paginaBuscaServidoresSchema.parse(JSON.parse(resposta.corpo));
  };
  return { consultar, duracoes };
}

/** Três rodadas de busca por CPF, matrícula e nome, sempre com o CPF mascarado. */
async function conferirBuscasPorCpfMatriculaENome(
  { matriculaA, matriculaB, pessoaAlvo, vinculosAlvo }: Contexto,
  consultar: Consultar,
) {
  for (let repeticao = 0; repeticao < 3; repeticao += 1) {
    // Pelo CPF: todas as matrículas da pessoa, uma linha por vínculo, em ordem de matrícula e número.
    const porCpf = await consultar(pessoaAlvo.cpf, 'cpf');
    expect(porCpf.itens.map((item) => `${item.matricula}/${item.numeroVinculo}`)).toEqual([...vinculosAlvo].sort());
    expect(new Set(porCpf.itens.map((item) => item.matricula))).toEqual(new Set([matriculaA, matriculaB]));
    // Pela matrícula: só os vínculos daquela matrícula; matrícula 2 também encontra.
    const porMatricula = await consultar(matriculaA, 'matricula');
    expect(
      porMatricula.itens.every((item) => item.matricula === matriculaA && item.pessoaId === porCpf.itens[0].pessoaId),
    ).toBe(true);
    expect((await consultar('ALT-35', 'matricula')).itens.every((item) => item.matricula === matriculaB)).toBe(true);
    expect(
      (await consultar(pessoaAlvo.nome, 'nome')).itens.some((item) => item.pessoaId === porCpf.itens[0].pessoaId),
    ).toBe(true);
    // A busca nunca devolve o CPF completo: só a máscara ***.ddd.ddd-** (D8; o CPF completo fica na ficha).
    const mascaraAlvo = `***.${pessoaAlvo.cpf.slice(3, 6)}.${pessoaAlvo.cpf.slice(6, 9)}-**`;
    conferirMascara([porCpf, porMatricula], mascaraAlvo);
  }
}

/** A resposta nunca traz o CPF; CPF com pontuação também acha; termos e filtros inválidos são recusados. */
async function conferirCpfOcultoEFiltrosInvalidos(
  { pessoaAlvo, ambiente }: Contexto,
  analista: { cookie: string },
  consultar: Consultar,
) {
  const { portaHttps } = ambiente;
  const brutoComTermo = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/servidores?tipo=cpf&q=${pessoaAlvo.cpf}`,
    cookie: analista.cookie,
  });
  expect(brutoComTermo.status).toBe(200);
  expect(brutoComTermo.corpo).not.toContain(pessoaAlvo.cpf);
  expect(brutoComTermo.corpo).not.toContain('"cpf"');
  const cpfMascarado = `${pessoaAlvo.cpf.slice(0, 3)}.${pessoaAlvo.cpf.slice(3, 6)}.${pessoaAlvo.cpf.slice(6, 9)}-${pessoaAlvo.cpf.slice(9)}`;
  expect((await consultar(cpfMascarado, 'cpf')).itens).toHaveLength(4);
  for (const rota of [
    '/api/v1/servidores?q=ab&tipo=nome',
    '/api/v1/servidores?q=%00abc&tipo=nome',
    '/api/v1/servidores?q=00000000000&tipo=cpf',
    '/api/v1/servidores?q=nome&tipo=nome&limite=51',
    '/api/v1/servidores?q=nome&tipo=nome&cursor=invalido',
    '/api/v1/servidores?q=nome&tipo=nome&outro=1',
    '/api/v1/servidores/invalido',
  ]) {
    expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: analista.cookie })).status).toBe(400);
  }
  expect((await consultar('%__', 'nome')).itens).toHaveLength(0);
}

/** Cada item das respostas traz só a máscara do CPF, nunca o CPF completo. */
function conferirMascara(respostas: z.infer<typeof paginaBuscaServidoresSchema>[], mascaraAlvo: string): void {
  for (const resposta of respostas) {
    for (const item of resposta.itens) {
      expect(item.cpfMascarado).toBe(mascaraAlvo);
      expect(item).not.toHaveProperty('cpf');
    }
  }
}
