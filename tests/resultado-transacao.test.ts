import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { transacao } from '../apps/api/dist/banco.js';
import { concluir, FalhaComDesfazimento } from '../apps/api/dist/documentos/resultado-transacao.js';

describe('resultado de domínio após a transação', () => {
  it('preserva a referência do valor confirmado', () => {
    const valor = { documentoId: 'sintetico', revisao: 2 };
    expect(concluir({ valor })).toBe(valor);
  });

  it.each([
    ['invalido', 400],
    ['conflito', 409],
    ['nao_encontrado', 404],
  ] as const)('traduz %s sem perder a mensagem de domínio', (tipo, status) => {
    expect(() => concluir({ falha: { tipo, mensagem: 'Falha sintética auditada.' } })).toThrowError(
      expect.objectContaining({ status, message: 'Falha sintética auditada.' }),
    );
  });
});

/** Pool simulado: registra os comandos de transação, sem banco real. */
function poolSimulado() {
  const comandos: string[] = [];
  const cliente = {
    query: async (sql: string) => {
      comandos.push(sql);
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  };
  return { comandos, pool: { connect: async () => cliente } as unknown as Pool };
}

describe('FalhaComDesfazimento (recusa depois da conferência na emissão direta)', () => {
  it('desfaz a transação e chega ao operador como 409 com a mensagem da recusa', async () => {
    const { comandos, pool } = poolSimulado();
    const falha = { tipo: 'conflito' as const, mensagem: 'Há pendências que impedem a emissão.' };
    const erro = await transacao(pool, async (cliente) => {
      await cliente.query('INSERT conferencia');
      throw new FalhaComDesfazimento(falha);
    }).catch((capturado: unknown) => capturado);
    expect(comandos).toEqual(['BEGIN', 'INSERT conferencia', 'ROLLBACK']);
    expect(erro).toBeInstanceOf(FalhaComDesfazimento);
    expect(() => concluir({ falha: (erro as FalhaComDesfazimento).falha })).toThrowError(
      expect.objectContaining({ status: 409, message: falha.mensagem }),
    );
  });
});
