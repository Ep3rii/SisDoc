import {
  detalheServidorSchema,
  fichaServidorSchema,
  paginaBuscaServidoresSchema,
  referenciaServidorSchema,
} from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirBuscaPorTermos } from './busca-preparacao';

type Contexto = SaidaDe<typeof conferirBuscaPorTermos>;

export async function conferirFichaEReferencias(contexto: Contexto) {
  const { consultar, pessoaAlvo } = contexto;
  await conferirBuscaSemTermo(contexto);
  await conferirPaginacaoPorNome(contexto);
  const pessoaId = (await consultar(pessoaAlvo.cpf, 'cpf')).itens[0].pessoaId;
  await conferirDetalheEFichaPorPerfil(contexto, pessoaId);
  const vinculoId = await lerPrimeiroVinculo(contexto, pessoaId);
  await conferirReferenciasDoVinculo(contexto, pessoaId, vinculoId);
  await conferirSemEdicaoEAuditoria(contexto, pessoaId, vinculoId);
}

/**
 * Sem termo não há lista de pessoas (FR-005, SC-005): 400 com a mensagem própria e sem `itens`,
 * inclusive com paginação; sem sessão, 401 antes da validação.
 */
async function conferirBuscaSemTermo(contexto: Contexto) {
  const { analista } = contexto;
  const { portaHttps } = contexto.ambiente;
  const vinculoAleatorio = randomUUID();
  for (const query of ['', '?limite=50', `?cursor=${vinculoAleatorio}`, `?limite=50&cursor=${vinculoAleatorio}`]) {
    const semTermo = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: `/api/v1/servidores${query}`,
      cookie: analista.cookie,
    });
    expect(semTermo.status, `${query}: ${semTermo.corpo}`).toBe(400);
    const corpo = JSON.parse(semTermo.corpo) as Record<string, unknown>;
    expect(corpo).not.toHaveProperty('itens');
    expect(JSON.stringify(corpo)).toContain('Informe o termo de busca.');
    expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: `/api/v1/servidores${query}` })).status).toBe(
      401,
    );
  }
}

/** Paginação com termo: ordem estável por matrícula e número, sem repetição entre páginas. */
async function conferirPaginacaoPorNome(contexto: Contexto) {
  const { analista } = contexto;
  const { portaHttps } = contexto.ambiente;
  const listar = async (query: string) =>
    paginaBuscaServidoresSchema.parse(
      JSON.parse(
        (
          await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `/api/v1/servidores?tipo=nome&q=${encodeURIComponent('PESSOA FICTICIA')}${query}`,
            cookie: analista.cookie,
          })
        ).corpo,
      ),
    );
  const primeira = await listar('&limite=50');
  expect(primeira.itens).toHaveLength(50);
  const segunda = await listar(`&limite=50&cursor=${primeira.proximoCursor}`);
  const chaves = [...primeira.itens, ...segunda.itens].map((item) => [item.matricula, item.numeroVinculo] as const);
  expect(new Set(chaves.map(([m, n]) => `${m}/${n}`)).size).toBe(100);
  const ordenadas = [...chaves].sort(([ma, na], [mb, nb]) => (ma < mb ? -1 : ma > mb ? 1 : na - nb));
  expect(chaves).toEqual(ordenadas);
}

/** Cada perfil vê o detalhe com o CPF e as matrículas, e a ficha com vínculos, histórico e dependentes. */
async function conferirDetalheEFichaPorPerfil(contexto: Contexto, pessoaId: string) {
  const { alvo, matriculaA, matriculaB, perfis, pessoaAlvo, sessoes } = contexto;
  const { portaHttps } = contexto.ambiente;
  for (const papel of perfis) {
    const sessao = sessoes.get(papel);
    if (!sessao) throw new Error('Sessão funcional sintética ausente.');
    const detalhe = detalheServidorSchema.parse(
      JSON.parse(
        (
          await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `/api/v1/servidores/${pessoaId}`,
            cookie: sessao.cookie,
          })
        ).corpo,
      ),
    );
    expect(detalhe.pessoa.cpf).toBe(pessoaAlvo.cpf);
    expect(detalhe.matriculas.map((m) => [m.matricula, m.matricula2, m.vinculos.map((v) => v.numeroVinculo)])).toEqual(
      [
        [matriculaA, null, [1, 2]],
        [matriculaB, 'ALT-35', [1, 2]],
      ].sort(),
    );
    const ficha = fichaServidorSchema.parse(
      JSON.parse(
        (
          await requisitarApi(portaHttps, caPem, {
            metodo: 'GET',
            rota: `/api/v1/servidores/${pessoaId}/ficha`,
            cookie: sessao.cookie,
          })
        ).corpo,
      ),
    );
    expect(ficha.totalVinculos).toBe(4);
    expect(ficha.totalHistoricoFuncional).toBe(alvo.historico_funcional.length);
    expect(ficha.dependentes.map((d) => [d.nome, d.cpf, d.parentesco])).toEqual(
      alvo.dependente.map((d) => [d.nome, d.cpf_dependente, d.parentesco]),
    );
  }
}

/** O id do primeiro vínculo da primeira matrícula da pessoa. */
async function lerPrimeiroVinculo(contexto: Contexto, pessoaId: string): Promise<string> {
  const { analista } = contexto;
  const { portaHttps } = contexto.ambiente;
  return detalheServidorSchema.parse(
    JSON.parse(
      (
        await requisitarApi(portaHttps, caPem, {
          metodo: 'GET',
          rota: `/api/v1/servidores/${pessoaId}`,
          cookie: analista.cookie,
        })
      ).corpo,
    ),
  ).matriculas[0].vinculos[0].id;
}

/** As referências do vínculo trazem o cadastro e paginam o histórico funcional, o financeiro e os dependentes. */
async function conferirReferenciasDoVinculo(contexto: Contexto, pessoaId: string, vinculoId: string) {
  const { alvo, analista, matriculaA, pessoaAlvo } = contexto;
  const { portaHttps } = contexto.ambiente;
  const referencia = async (query: string) => {
    const resposta = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: `/api/v1/servidores/${pessoaId}/referencias?vinculoId=${vinculoId}&${query}`,
      cookie: analista.cookie,
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    return referenciaServidorSchema.parse(JSON.parse(resposta.corpo));
  };
  const funcional = await referencia('tipo=historico_funcional&limite=2');
  expect(funcional.cadastro).toMatchObject({
    cpf: pessoaAlvo.cpf,
    matricula: matriculaA,
    numeroVinculo: 1,
    nomeMae: pessoaAlvo.nome_mae,
  });
  const doVinculo = alvo.historico_funcional.filter((h) => h.matricula === matriculaA && h.numero_vinculo === 1);
  expect(funcional.registros.map((r) => r.id)).toEqual(doVinculo.slice(0, 2).map((h) => String(h.id)));
  const resto = await referencia(`tipo=historico_funcional&limite=2&cursor=${funcional.proximoCursor}`);
  expect([...funcional.registros, ...resto.registros].map((r) => r.campos.data_inicio)).toEqual(
    doVinculo.map((h) => h.data_inicio),
  );
  expect(
    (await referencia('tipo=historico_funcional&tipoRegistro=FERIAS&limite=50')).registros.every(
      (r) => r.campos.tipo === 'FERIAS',
    ),
  ).toBe(true);
  const financeiro = await referencia('tipo=historico_financeiro&limite=50');
  expect(financeiro.registros.map((r) => r.campos.valor)).toEqual(
    alvo.historico_financeiro.filter((h) => h.matricula === matriculaA && h.numero_vinculo === 1).map((h) => h.valor),
  );
  const dependentes = await referencia('tipo=dependentes&limite=50');
  expect(dependentes.registros.map((r) => r.campos.nome)).toEqual(alvo.dependente.map((d) => d.nome));
}

/** Pessoa inexistente dá 404; não há edição local; a auditoria registra as consultas sem o CPF. */
async function conferirSemEdicaoEAuditoria(contexto: Contexto, pessoaId: string, vinculoId: string) {
  const { analista, cliente, duracoes, pessoaAlvo, sessoes } = contexto;
  const { portaHttps } = contexto.ambiente;
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: `/api/v1/servidores/${randomUUID()}/referencias?vinculoId=${vinculoId}`,
        cookie: analista.cookie,
      })
    ).status,
  ).toBe(404);
  // Não há mais edição local do cadastro (R7).
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'PATCH',
        rota: `/api/v1/servidores/${pessoaId}`,
        corpo: {},
        cookie: sessoes.get('admin')?.cookie,
        csrf: sessoes.get('admin')?.csrf,
      })
    ).status,
  ).toBe(404);
  const auditoria = await cliente.query<{ acao: string; pessoa_id: string | null; detalhes: unknown }>(`
          SELECT acao, pessoa_id, detalhes FROM seguranca.auditoria
          WHERE acao IN ('servidores_pesquisados', 'servidor_consultado', 'ficha_servidor_consultada', 'referencias_consultadas')`);
  expect(auditoria.rows.some((evento) => evento.acao === 'servidores_pesquisados')).toBe(true);
  expect(auditoria.rows.some((evento) => evento.acao === 'servidor_consultado' && evento.pessoa_id === pessoaId)).toBe(
    true,
  );
  expect(
    auditoria.rows.some((evento) => evento.acao === 'referencias_consultadas' && evento.pessoa_id === pessoaId),
  ).toBe(true);
  expect(JSON.stringify(auditoria.rows)).not.toContain(pessoaAlvo.cpf);
  process.stdout.write(
    `Busca sintética HTTPS, máximos em ms: nome=${duracoes.nome.toFixed(1)}, CPF=${duracoes.cpf.toFixed(1)}, ` +
      `matrícula=${duracoes.matricula.toFixed(1)}.\n`,
  );
}
