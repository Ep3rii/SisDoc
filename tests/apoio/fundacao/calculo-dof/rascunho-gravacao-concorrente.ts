import { rascunhoDofSchema } from '@sisdoc/contratos';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from 'vitest';
import { CHAVE_BLOQUEIO_FONTE_DOF } from '../../../../apps/api/dist/esquema/constantes.js';
import { criarCliente } from '../banco';
import { caPem } from '../constantes';
import { requisitarApi } from '../http';
import type { CenarioCriacao, Contexto } from './rascunho-criacao-e-fonte-ocupada';

/** Criar e editar rascunho seguram a fonte: a escrita no vínculo espera a gravação terminar. */
export async function conferirGravacaoDuranteEscritaNaFonte(
  contexto: Contexto,
  { portaHttps, analista, entrada, motivo, admissaoEsperada }: CenarioCriacao,
  alterada: Contexto['entrada'],
) {
  const { cliente, pessoaId } = contexto;
  const criacaoConcorrente = await verificarEscritaDuranteGravacao(contexto, 'documentos.documento', () =>
    requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: '/api/v1/documentos',
      corpo: { calculo: entrada, motivo, admissaoEsperada },
      ...analista,
    }),
  );
  expect(criacaoConcorrente.status, criacaoConcorrente.corpo).toBe(201);
  const extraConcorrente = rascunhoDofSchema.parse(JSON.parse(criacaoConcorrente.corpo));
  expect(extraConcorrente.resultado.admissaoConsiderada).toBe('1980-01-01');
  const edicaoConcorrente = await verificarEscritaDuranteGravacao(contexto, 'documentos.documento_periodo', () =>
    requisitarApi(portaHttps, caPem, {
      metodo: 'PATCH',
      rota: `/api/v1/documentos/${extraConcorrente.id}`,
      corpo: { calculo: alterada, admissaoEsperada, motivo: 'Correção sintética', revisao: 1 },
      ...analista,
    }),
  );
  expect(edicaoConcorrente.status, edicaoConcorrente.corpo).toBe(200);
  expect(rascunhoDofSchema.parse(JSON.parse(edicaoConcorrente.corpo))).toMatchObject({
    revisao: 2,
    admissao: '1980-01-01',
    resultado: { admissaoConsiderada: '1980-01-01' },
  });
  const auditoriaFonte = await cliente.query<{ entidade: string; pessoa_id: string | null }>(`
          SELECT entidade, pessoa_id FROM seguranca.auditoria WHERE acao = 'rascunho_fonte_ocupada'
        `);
  expect(auditoriaFonte.rows).toEqual(
    expect.arrayContaining([
      { entidade: 'documento', pessoa_id: pessoaId },
      { entidade: 'vinculo', pessoa_id: null },
    ]),
  );
}

/**
 * Trava a tabela, dispara a gravação, espera ela segurar a fonte e confere que a escrita no vínculo fica
 * esperando até a gravação terminar; no fim, devolve a admissão original.
 */
async function verificarEscritaDuranteGravacao(
  { ambiente, cliente, vinculoId }: Contexto,
  tabela: 'documentos.documento' | 'documentos.documento_periodo',
  requisitarGravacao: () => ReturnType<typeof requisitarApi>,
) {
  const bloqueador = criarCliente(ambiente, 'migrador');
  const escritor = criarCliente(ambiente, 'migrador');
  await bloqueador.connect();
  await escritor.connect();
  let transacaoAberta = false;
  let pedido: ReturnType<typeof requisitarApi> | undefined;
  let escrita: Promise<unknown> | undefined;
  try {
    await bloqueador.query('BEGIN');
    transacaoAberta = true;
    await bloqueador.query(`LOCK TABLE ${tabela} IN SHARE MODE`);
    pedido = requisitarGravacao();
    void pedido.catch(() => {});
    await aguardarBloqueioDaFonte(cliente);
    let escritaConcluida = false;
    escrita = escritor.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
    void escrita.then(
      () => {
        escritaConcluida = true;
      },
      () => {
        escritaConcluida = true;
      },
    );
    await delay(200);
    expect(escritaConcluida).toBe(false);
    await bloqueador.query('COMMIT');
    transacaoAberta = false;
    const resposta = await pedido;
    await escrita;
    return resposta;
  } finally {
    if (transacaoAberta) await bloqueador.query('ROLLBACK');
    await Promise.allSettled([...(pedido ? [pedido] : []), ...(escrita ? [escrita] : [])]);
    await escritor.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
    await bloqueador.end();
    await escritor.end();
  }
}

/** Espera a gravação segurar o bloqueio consultivo compartilhado da fonte. */
async function aguardarBloqueioDaFonte(cliente: Contexto['cliente']): Promise<void> {
  await expect
    .poll(
      async () => {
        const locks = await cliente.query<{ quantidade: number }>(
          `
                SELECT count(*)::integer AS quantidade FROM pg_locks
                WHERE locktype = 'advisory' AND classid = $1::oid AND objid = $2::oid
                  AND objsubid = 2 AND mode = 'ShareLock' AND granted
              `,
          [...CHAVE_BLOQUEIO_FONTE_DOF],
        );
        return locks.rows[0].quantidade;
      },
      { timeout: 3000, interval: 25 },
    )
    .toBeGreaterThan(0);
}
