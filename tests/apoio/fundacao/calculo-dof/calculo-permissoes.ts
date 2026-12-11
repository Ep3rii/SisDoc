import { resultadoCalculoDofSchema } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { carregarConfiguracao } from '../../../../apps/api/dist/configuracao.js';
import { ProtetorDados } from '../../../../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../../../../apps/api/dist/seguranca/senhas.js';
import { cpfSintetico } from '../../dados-sinteticos.js';
import { inserirFonteSintetica } from '../../fonte-sintetica.js';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { entrarPerfis, requisitarApi } from '../http';

export async function prepararCalculoDof(ambiente: AmbienteFundacao) {
  const { arquivoConfig } = ambiente;

  const config = await carregarConfiguracao(arquivoConfig);
  const protetor = new ProtetorDados(config.chaves);
  const cliente = await conectarBanco(ambiente, 'migrador');
  const cpf = cpfSintetico(900000001);
  const senha = 'CalculoFicticio!12345';
  const hashSenha = await gerarHashSenha(senha);
  const perfis = ['analista', 'coordenador', 'admin'] as const;
  return { ambiente, cliente, config, cpf, hashSenha, perfis, protetor, senha };
}

export async function inserirFonteDoCalculo(contexto: SaidaDe<typeof prepararCalculoDof>) {
  const { cliente, cpf, hashSenha, perfis, protetor } = contexto;

  const { pessoaId, vinculoId } = await inserirFonteSintetica(cliente, protetor, {
    nome: 'Pessoa DOF fictícia',
    cpf,
    matricula: 'DOF-1',
    nomeMae: null,
    nomePai: null,
    referencia: null,
    orgao: null,
  });
  for (const papel of perfis) {
    await cliente.query(
      `
          INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, 'Operador DOF fictício', $3, $4, false)
        `,
      [randomUUID(), `CALCULO-${papel.toUpperCase()}-FICTICIO`, hashSenha, papel],
    );
  }
  const estadoAntes = await cliente.query(
    `
        SELECT (SELECT count(*) FROM documentos.documento) AS documentos,
               (SELECT count(*) FROM documentos.emissao) AS emissoes,
               (SELECT count(*) FROM nucleo.historico_funcional h JOIN nucleo.vinculo v USING (matricula, numero_vinculo)
                 WHERE v.id = $1) AS historicos,
               (SELECT to_char(data_admissao, 'YYYY-MM-DD') FROM nucleo.vinculo WHERE id = $1) AS admissao
      `,
    [vinculoId],
  );
  return { ...contexto, estadoAntes, pessoaId, vinculoId };
}

export async function conferirPermissoesDoCalculo(contexto: SaidaDe<typeof inserirFonteDoCalculo>) {
  const { cpf, perfis, pessoaId, senha, vinculoId } = contexto;
  const { portaHttps } = contexto.ambiente;

  const sessoes = await entrarPerfis(
    portaHttps,
    perfis.map((papel) => ({ chave: papel, matricula: `CALCULO-${papel.toUpperCase()}-FICTICIO` })),
    senha,
    'Cookie de cálculo sintético ausente.',
  );
  const anos = montarAnosDeclarados();
  const entrada = { pessoaId, vinculoId, inicio: '1980-01-01', fim: '2024-12-31', anos, confirmacaoDados: true };
  const analista = sessoes.get('analista');
  const admin = sessoes.get('admin');
  if (!analista || !admin) throw new Error('Sessões de cálculo sintético ausentes.');
  await conferirAcessoAoCalculo(portaHttps, entrada, analista, admin);
  await conferirCalculoDosPerfis(portaHttps, sessoes, entrada, cpf);
  await conferirEntradasInvalidas(portaHttps, entrada, anos, analista);
  await conferirAvisosDoCalculo(portaHttps, entrada, anos, analista);
  await conferirAuditoriaSemEfeitoColateral(contexto);

  return { ...contexto, admin, analista, anos, entrada, sessoes };
}

type Sessao = { cookie: string; csrf: string };
type EntradaCalculo = {
  pessoaId: string;
  vinculoId: string;
  inicio: string;
  fim: string;
  anos: AnoDeclarado[];
  confirmacaoDados: boolean;
};
type AnoDeclarado = ReturnType<typeof montarAnosDeclarados>[number];

/** Os 45 anos declarados de 1980 a 2024, com uma falta em 1981. */
function montarAnosDeclarados() {
  return Array.from({ length: 45 }, (_, indice) => ({
    ano: 1980 + indice,
    abrangencia: 'intervalo_declarado',
    faltas: indice === 1 ? 1 : 0,
    ts: 0,
    pf: 0,
    ip: 0,
    outros: 0,
    pb: 0,
    pv: 0,
    licencaPremio: 0,
  }));
}

/** Sem sessão o cálculo é recusado; o analista sem CSRF é barrado; o admin calcula. */
async function conferirAcessoAoCalculo(portaHttps: number, entrada: EntradaCalculo, analista: Sessao, admin: Sessao) {
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/calculos',
        corpo: entrada,
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/calculos',
        corpo: entrada,
        cookie: analista.cookie,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: '/api/v1/calculos',
        corpo: entrada,
        ...admin,
      })
    ).status,
  ).toBe(200);
}

/** Analista e coordenador calculam os 45 anos sem expor o CPF e com a regra provisória. */
async function conferirCalculoDosPerfis(
  portaHttps: number,
  sessoes: Map<string, Sessao>,
  entrada: EntradaCalculo,
  cpf: string,
) {
  for (const papel of ['analista', 'coordenador']) {
    const sessao = sessoes.get(papel);
    if (!sessao) throw new Error('Sessão funcional sintética ausente.');
    const resposta = await requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: '/api/v1/calculos',
      corpo: entrada,
      ...sessao,
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    expect(resposta.corpo).not.toContain(cpf);
    const resultado = resultadoCalculoDofSchema.parse(JSON.parse(resposta.corpo));
    expect(resultado.periodo.linhas).toHaveLength(45);
    expect(resultado.periodo.linhas.at(-1)?.ano).toBe(2024);
    expect(resultado.admissaoConsiderada).toBe('1980-01-01');
    expect(resultado.totais).toMatchObject({
      diasBrutos: 16437,
      contribuicaoMunicipio: 16436,
      efetivoExercicio: 16436,
    });
    expect(resultado.regra.classificacao).toBe('provisoria');
    expect(resultado.avisos.map((aviso) => aviso.codigo)).toContain('regra_provisoria');
  }
}

/** Entradas sem confirmação, com posse, regra, anos ou faltas inválidos são recusadas. */
async function conferirEntradasInvalidas(
  portaHttps: number,
  entrada: EntradaCalculo,
  anos: AnoDeclarado[],
  analista: Sessao,
) {
  for (const invalida of [
    { ...entrada, confirmacaoDados: false },
    { ...entrada, posse: '1900-01-01' },
    { ...entrada, regras: { classificacao: 'oficial' } },
    { ...entrada, anos: anos.slice(1) },
    { ...entrada, anos: [{ ...anos[0], faltas: 999 }, ...anos.slice(1)] },
    { ...entrada, inicio: '2000-01-01', fim: '2000-12-31', anos: [anos[20]] },
  ]) {
    const resposta = await requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: '/api/v1/calculos',
      corpo: invalida,
      ...analista,
    });
    expect(resposta.status, resposta.corpo).toBe(400);
  }
}

/** Pessoa não relacionada dá 404; início antes da posse é ajustado com aviso; o acumulado anterior é aceito. */
async function conferirAvisosDoCalculo(
  portaHttps: number,
  entrada: EntradaCalculo,
  anos: AnoDeclarado[],
  analista: Sessao,
) {
  const naoRelacionado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/calculos',
    corpo: { ...entrada, pessoaId: randomUUID() },
    ...analista,
  });
  expect(naoRelacionado.status).toBe(404);
  const inicioAnterior = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/calculos',
    corpo: { ...entrada, inicio: '1979-01-01' },
    ...analista,
  });
  expect(inicioAnterior.status, inicioAnterior.corpo).toBe(200);
  expect(
    resultadoCalculoDofSchema.parse(JSON.parse(inicioAnterior.corpo)).avisos.map((aviso) => aviso.codigo),
  ).toContain('inicio_ajustado_posse');
  const comAcumulado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/calculos',
    corpo: {
      ...entrada,
      inicio: '2000-01-01',
      fim: '2000-12-31',
      anos: [anos[20]],
      acumuladoAnterior: { ts: 0, pf: 0, origem: 'Conferência sintética' },
    },
    ...analista,
  });
  expect(comAcumulado.status, comAcumulado.corpo).toBe(200);
}

/** Cada cálculo fica auditado sem o CPF e nada é gravado em documentos, emissões ou na fonte. */
async function conferirAuditoriaSemEfeitoColateral(contexto: SaidaDe<typeof inserirFonteDoCalculo>) {
  const { cliente, cpf, estadoAntes, pessoaId, vinculoId } = contexto;
  const auditoria = await cliente.query<{ detalhes: unknown }>(
    `
          SELECT detalhes FROM seguranca.auditoria WHERE acao = 'calculo_solicitado' AND pessoa_id = $1
        `,
    [pessoaId],
  );
  expect(auditoria.rowCount).toBeGreaterThanOrEqual(7);
  expect(JSON.stringify(auditoria.rows)).not.toContain(cpf);
  const estadoDepois = await cliente.query(
    `
          SELECT (SELECT count(*) FROM documentos.documento) AS documentos,
                 (SELECT count(*) FROM documentos.emissao) AS emissoes,
                 (SELECT count(*) FROM nucleo.historico_funcional h JOIN nucleo.vinculo v USING (matricula, numero_vinculo)
                   WHERE v.id = $1) AS historicos,
                 (SELECT to_char(data_admissao, 'YYYY-MM-DD') FROM nucleo.vinculo WHERE id = $1) AS admissao
        `,
    [vinculoId],
  );
  expect(estadoDepois.rows).toEqual(estadoAntes.rows);
}
