import { randomBytes, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { expect } from 'vitest';
import type { AmbienteFundacao } from './ambiente';
import { senhaAplicativo, senhaMigrador } from './constantes';

/** Cliente do banco descartável, ainda sem conexão, como o migrador (dono do esquema) ou o papel do aplicativo. */
export function criarCliente(
  ambiente: AmbienteFundacao,
  papel: 'migrador' | 'aplicativo',
  nomeBanco = ambiente.opcoes.banco.nome,
): Client {
  return new Client({
    host: '127.0.0.1',
    port: ambiente.portaBanco,
    database: nomeBanco,
    user: papel === 'migrador' ? 'sisdoc_migrador' : 'sisdoc_aplicativo',
    password: papel === 'migrador' ? senhaMigrador : senhaAplicativo,
  });
}

/** Mesmo cliente de criarCliente, já conectado. */
export async function conectarBanco(
  ambiente: AmbienteFundacao,
  papel: 'migrador' | 'aplicativo',
  nomeBanco = ambiente.opcoes.banco.nome,
): Promise<Client> {
  const cliente = criarCliente(ambiente, papel, nomeBanco);
  await cliente.connect();
  return cliente;
}

export async function rejeitarSql(cliente: Client, sql: string, valores: unknown[], codigo: string): Promise<void> {
  await cliente.query('SAVEPOINT teste_rejeicao');
  try {
    await expect(cliente.query(sql, valores)).rejects.toMatchObject({ code: codigo });
  } finally {
    await cliente.query('ROLLBACK TO SAVEPOINT teste_rejeicao');
    await cliente.query('RELEASE SAVEPOINT teste_rejeicao');
  }
}

/** Pessoa, matrícula e vínculo nº 1 sintéticos no modelo novo (spec 000-baseline). */
export async function inserirPessoaEVinculo(
  cliente: Client,
): Promise<{ pessoa: string; vinculo: string; matricula: string }> {
  const pessoa = randomUUID();
  const vinculo = randomUUID();
  const matricula = `M${randomBytes(4).toString('hex')}`;
  await cliente.query(
    `INSERT INTO nucleo.pessoa (id, cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
     VALUES ($1, $2, $3, 'Pessoa sintética', 'pessoa sintetica', '1980-01-01')`,
    [pessoa, randomBytes(48), randomBytes(32)],
  );
  await cliente.query('INSERT INTO nucleo.matricula (matricula, pessoa_id) VALUES ($1, $2)', [matricula, pessoa]);
  await cliente.query(
    `INSERT INTO nucleo.vinculo (matricula, numero_vinculo, id, pessoa_id, situacao, regime_juridico, data_admissao,
       cargo_codigo, cargo_descricao)
     VALUES ($1, 1, $2, $3, 'ATIVO', 'ESTATUTARIO', '2000-01-01', 'C1', 'CARGO SINTETICO')`,
    [matricula, vinculo, pessoa],
  );
  return { pessoa, vinculo, matricula };
}

export async function conferirSqlSintetico(cliente: Client, documentoId: string, usuarioId: string): Promise<string> {
  const conferenciaId = randomUUID();
  await cliente.query(
    `
    INSERT INTO documentos.conferencia_dof
      (id, documento_id, revisao_documento, revisao_pessoa, revisao_vinculo, conferido_por, avisos)
    SELECT $1, d.id, d.revisao + 1, p.revisao_fonte, v.revisao_fonte, $3, ARRAY['regra_provisoria']::text[]
    FROM documentos.documento d JOIN nucleo.pessoa p ON p.id = d.pessoa_id
    JOIN nucleo.vinculo v ON v.id = d.vinculo_id WHERE d.id = $2
  `,
    [conferenciaId, documentoId, usuarioId],
  );
  await cliente.query(
    `
    UPDATE documentos.documento SET status = 'conferido', conferido_por = $2,
      conferido_em = (SELECT conferido_em FROM documentos.conferencia_dof WHERE id = $3),
      atualizado_por = $2, revisao = revisao + 1 WHERE id = $1
  `,
    [documentoId, usuarioId, conferenciaId],
  );
  return conferenciaId;
}

/** Conferência sintética da DTC (evento + transição), como a API grava. */
export async function conferirDtcSintetico(cliente: Client, documentoId: string, usuarioId: string): Promise<string> {
  const conferenciaId = randomUUID();
  await cliente.query(
    `
    INSERT INTO documentos.conferencia_dtc
      (id, documento_id, revisao_documento, revisao_pessoa, revisao_vinculo, conferido_por, avisos)
    SELECT $1, d.id, d.revisao + 1, p.revisao_fonte, v.revisao_fonte, $3, ARRAY[]::text[]
    FROM documentos.documento d JOIN nucleo.pessoa p ON p.id = d.pessoa_id
    JOIN nucleo.vinculo v ON v.id = d.vinculo_id WHERE d.id = $2
  `,
    [conferenciaId, documentoId, usuarioId],
  );
  await cliente.query(
    `
    UPDATE documentos.documento SET status = 'conferido', conferido_por = $2,
      conferido_em = (SELECT conferido_em FROM documentos.conferencia_dtc WHERE id = $3),
      atualizado_por = $2, revisao = revisao + 1 WHERE id = $1
  `,
    [documentoId, usuarioId, conferenciaId],
  );
  return conferenciaId;
}
