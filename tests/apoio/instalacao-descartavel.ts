// Peças comuns às suítes que instalam o SisDoc do zero numa pasta descartável (serviço descartável, fundação, importação
// e sincronização): a pasta temporária em caminho ASCII, a restauração das variáveis de ambiente e o usuário sintético.
import os from 'node:os';
import path from 'node:path';
import { respostaSessaoSchema } from '@sisdoc/contratos';
import type { Client } from 'pg';
import { expect } from 'vitest';
import { gerarHashSenha } from '../../apps/api/dist/seguranca/senhas.js';

/** Pasta-base dos temporários (SISDOC_TEST_TEMP ou a do sistema), recusada se não for absoluta e ASCII. */
export function diretorioTemporarioAscii(): string {
  const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
  // eslint-disable-next-line no-control-regex -- o PostgreSQL embutido exige caminho ASCII; a faixa \x00-\x7f é intencional
  if (!path.isAbsolute(temporarios) || /[^\x00-\x7f]/.test(temporarios)) {
    throw new Error(
      'Defina SISDOC_TEST_TEMP com um diretório local absoluto ASCII ou com caminho curto 8.3 existente.',
    );
  }
  return temporarios;
}

/** Devolve a variável de ambiente ao valor anterior à suíte, apagando-a se ela não existia. */
export function restaurarVariavel(nome: string, anterior: string | undefined): void {
  if (anterior === undefined) delete process.env[nome];
  else process.env[nome] = anterior;
}

/** Grava o usuário sintético já ativo (sem troca de senha obrigatória) com o hash da senha dos testes. */
export async function gravarUsuarioSintetico(
  banco: Client,
  dados: { id: string; matricula: string; chave: string; papel: string; senha: string },
): Promise<void> {
  await banco.query(
    `
      INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
      VALUES ($1, $2, $3, $4, $5, false)
    `,
    [dados.id, dados.matricula, `Operador sintético ${dados.chave}`, await gerarHashSenha(dados.senha), dados.papel],
  );
}

/** Confere o login do usuário sintético e devolve a sessão (cookie e CSRF) que ele abriu. */
export function sessaoDoLogin(
  status: number | undefined,
  corpo: string,
  cookie: string | undefined,
): { cookie: string; csrf: string } {
  expect(status, corpo).toBe(200);
  if (!cookie) throw new Error('Cookie sintético ausente.');
  return { cookie, csrf: respostaSessaoSchema.parse(JSON.parse(corpo)).csrf };
}
