import type { Client } from 'pg';
import { identificadorSql } from '../identificador-sql';
import { ErroRecriacao } from './erro-recriacao';
import type { ExecucaoTroca } from './execucao-troca';

const SITUACOES_ATIVAS = ['conferindo', 'gravando', 'desfazendo'];

async function situacaoDaCargaAtiva(cliente: Client): Promise<string | null> {
  const existe = await cliente.query<{ existe: boolean }>(
    "SELECT to_regclass('importacao.carga') IS NOT NULL AS existe",
  );
  if (!existe.rows[0].existe) return null;
  const ativa = await cliente.query<{ situacao: string }>(
    'SELECT situacao FROM importacao.carga WHERE situacao = ANY($1::text[]) LIMIT 1',
    [SITUACOES_ATIVAS],
  );
  return ativa.rows[0]?.situacao ?? null;
}

async function tabelaDoPreparoComLinhas(cliente: Client): Promise<string | null> {
  const tabelas = await cliente.query<{ tabela: string }>(`
    SELECT c.relname AS tabela FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'preparo' AND c.relkind IN ('r', 'p') ORDER BY 1`);
  for (const { tabela } of tabelas.rows) {
    const linhas = await cliente.query<{ tem: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM preparo.${identificadorSql(tabela)}) AS tem`,
    );
    if (linhas.rows[0].tem) return tabela;
  }
  return null;
}

/**
 * Spec 003 (plan.md, "Riscos"): a troca não começa no meio de uma importação. Uma carga em conferência, gravação
 * ou desfazer, ou linhas no preparo, iriam para o backup e se perderiam no banco novo. Recusa sem mudar nada.
 */
export async function conferirImportacaoParada(execucao: ExecucaoTroca): Promise<void> {
  const cliente = await execucao.conectar();
  try {
    const situacao = await situacaoDaCargaAtiva(cliente);
    if (situacao) {
      throw new ErroRecriacao(
        `Há uma carga da importação em andamento (situação ${situacao}); a troca exige nenhuma carga em conferindo, ` +
          'gravando ou desfazendo. Espere terminar ou cancele a carga e tente de novo. Nada foi alterado.',
      );
    }
    const tabela = await tabelaDoPreparoComLinhas(cliente);
    if (tabela) {
      throw new ErroRecriacao(
        `O preparo da importação tem linhas (preparo.${tabela}); a troca exige o preparo vazio. Descarte a ` +
          'conferência e tente de novo. Nada foi alterado.',
      );
    }
  } finally {
    await cliente.end();
  }
}
