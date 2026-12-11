import { randomUUID } from 'node:crypto';
import type { ProtetorDados } from '../../apps/api/dist/seguranca/protecao-dados.js';

type Executor = { query: (sql: string, valores?: unknown[]) => Promise<unknown> };

export type OpcoesFonteSintetica = {
  nome: string;
  cpf: string;
  /** Até 10 caracteres (limite do modelo novo). */
  matricula: string;
  numeroVinculo?: number;
  /** Reaproveita uma pessoa já criada (segunda matrícula ou segundo vínculo). */
  pessoaId?: string;
  nascimento?: string;
  admissao?: string;
  cargo?: string;
  referencia?: string | null;
  regimeJuridico?: string;
  orgao?: string | null;
  situacao?: string;
  nomeMae?: string | null;
  nomePai?: string | null;
};

export type FonteSintetica = { pessoaId: string; vinculoId: string; matricula: string; numeroVinculo: number };

/** Pessoa sintética com CPF e filiação cifrados como a carga grava; devolve o id criado. */
async function inserirPessoaSintetica(
  executor: Executor,
  protetor: ProtetorDados,
  opcoes: OpcoesFonteSintetica,
): Promise<string> {
  const pessoaId = randomUUID();
  const cifrar = (texto: string | null | undefined, campo: string) =>
    texto == null
      ? null
      : protetor.cifrar(Buffer.from(texto, 'utf8'), {
          schema: 'nucleo',
          tabela: 'pessoa',
          registroId: pessoaId,
          campo,
        });
  await executor.query(
    `
      INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento, nome_mae_cifrado, nome_pai_cifrado)
      VALUES ($1, $2, $3, $4, lower($4), $5, $6, $7)
    `,
    [
      pessoaId,
      cifrar(opcoes.cpf, 'cpf_cifrado'),
      protetor.hashCpf(opcoes.cpf),
      opcoes.nome,
      opcoes.nascimento ?? '1958-03-02',
      cifrar(opcoes.nomeMae === undefined ? 'Filiação materna fictícia' : opcoes.nomeMae, 'nome_mae_cifrado'),
      cifrar(opcoes.nomePai === undefined ? 'Filiação paterna fictícia' : opcoes.nomePai, 'nome_pai_cifrado'),
    ],
  );
  return pessoaId;
}

/** Matrícula (sem repetir a existente) e vínculo sintéticos da pessoa. */
async function inserirMatriculaEVinculo(
  executor: Executor,
  opcoes: OpcoesFonteSintetica,
  pessoaId: string,
  vinculoId: string,
  numeroVinculo: number,
): Promise<void> {
  await executor.query(
    `
    INSERT INTO nucleo.matricula (matricula, pessoa_id) VALUES ($1, $2) ON CONFLICT (matricula) DO NOTHING
  `,
    [opcoes.matricula, pessoaId],
  );
  await executor.query(
    `
    INSERT INTO nucleo.vinculo (matricula, numero_vinculo, id, pessoa_id, situacao, regime_juridico, data_admissao,
      cargo_codigo, cargo_descricao, referencia, orgao)
    VALUES ($1, $2, $3, $4, $5, $6, $7, 'C1', $8, $9, $10)
  `,
    [
      opcoes.matricula,
      numeroVinculo,
      vinculoId,
      pessoaId,
      opcoes.situacao ?? 'ATIVO',
      opcoes.regimeJuridico ?? 'Regime fictício',
      opcoes.admissao ?? '1980-01-01',
      opcoes.cargo ?? 'Cargo fictício',
      opcoes.referencia === undefined ? 'PNS-A' : opcoes.referencia,
      opcoes.orgao === undefined ? 'Órgão fictício' : opcoes.orgao,
    ],
  );
}

/**
 * Pessoa → matrícula → vínculo sintéticos no modelo novo (spec 000-baseline), com os campos
 * pessoais cifrados como a carga grava. Só para testes: nenhum dado real.
 */
export async function inserirFonteSintetica(
  executor: Executor,
  protetor: ProtetorDados,
  opcoes: OpcoesFonteSintetica,
): Promise<FonteSintetica> {
  const vinculoId = randomUUID();
  const numeroVinculo = opcoes.numeroVinculo ?? 1;
  const pessoaId = opcoes.pessoaId || (await inserirPessoaSintetica(executor, protetor, opcoes));
  await inserirMatriculaEVinculo(executor, opcoes, pessoaId, vinculoId, numeroVinculo);
  return { pessoaId, vinculoId, matricula: opcoes.matricula, numeroVinculo };
}
