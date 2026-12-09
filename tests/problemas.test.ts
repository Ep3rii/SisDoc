import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vitest';
import { diagnosticoErro } from '../apps/api/dist/problemas.js';

describe('diagnóstico de falhas internas sem dado pessoal', () => {
  it('registra classe e SQLSTATE da cadeia, nunca a mensagem ou o detalhe', () => {
    const banco = new DatabaseError('valor duplicado: Pessoa Ficticia 12345678909', 120, 'error');
    banco.code = '23505';
    banco.detail = 'Key (cpf)=(12345678909) already exists.';
    const erro = new Error('Não foi possível confirmar a transação.', {
      cause: new AggregateError([banco], 'Pessoa Ficticia'),
    });
    const linhas = diagnosticoErro(erro);
    expect(linhas).toEqual(['Error', 'AggregateError', 'DatabaseError 23505']);
    expect(linhas.join(' ')).not.toMatch(/Ficticia|12345678909/);
  });

  it('identifica o esgotamento da espera por conexão do pool e o errno do sistema', () => {
    const rede = Object.assign(new Error('read ECONNRESET 10.0.0.1'), { code: 'ECONNRESET' });
    expect(diagnosticoErro(new Error('timeout exceeded when trying to connect'))).toEqual([
      'Error (espera por conexão do pool)',
    ]);
    expect(diagnosticoErro(rede)).toEqual(['Error ECONNRESET']);
    expect(diagnosticoErro(Object.assign(new Error('x'), { code: 'cpf 123' }))).toEqual(['Error']);
    expect(diagnosticoErro('texto')).toEqual([]);
  });
});
