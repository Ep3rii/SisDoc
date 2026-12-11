import { randomBytes, randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { conferirSqlSintetico, rejeitarSql } from '../banco';
import type { SaidaDe } from '../contexto';
import type { conferirEstadosIniciaisDoDocumento } from './estados-documento';

type ContextoEstados = SaidaDe<typeof conferirEstadosIniciaisDoDocumento>;

export async function conferirRegistrosImutaveis(contexto: ContextoEstados) {
  const { cliente, conteudo, dof, regra, usuario } = contexto;

  await conferirConferenciaEDevolucaoSintetica(contexto);
  await conferirConferidoImutavel(contexto);
  const emissao = await emitirEConferirEmissaoImutavel(contexto);
  await rejeitarSql(cliente, "UPDATE documentos.regra_versao SET versao = '2' WHERE id = $1", [regra], '55000');
  await conferirAuditoriaImutavel(contexto);
  await cliente.query(
    `
        UPDATE documentos.documento SET status = 'cancelado', cancelado_por = $2, cancelado_em = now(),
          motivo_cancelamento_cifrado = $3 WHERE id = $1
      `,
    [dof, usuario, conteudo],
  );
  await rejeitarSql(cliente, "UPDATE documentos.documento SET status = 'rascunho' WHERE id = $1", [dof], '55000');
  expect(
    (await cliente.query('SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1', [emissao])).rows[0]
      .snapshot_cifrado,
  ).toEqual(conteudo);
}

/** Recusa saltos de status, confere uma vez, recusa voltar sem devolução e devolve com o registro próprio. */
async function conferirConferenciaEDevolucaoSintetica({ cliente, conteudo, dof, usuario }: ContextoEstados) {
  await rejeitarSql(cliente, "UPDATE documentos.documento SET status = 'emitido' WHERE id = $1", [dof], '23514');
  await rejeitarSql(
    cliente,
    `
        UPDATE documentos.documento SET status = 'conferido', conferido_por = $2, conferido_em = now(),
          atualizado_por = $2, revisao = revisao + 1 WHERE id = $1
      `,
    [dof, usuario],
    '23514',
  );
  const primeiraConferencia = await conferirSqlSintetico(cliente, dof, usuario);
  await rejeitarSql(
    cliente,
    'UPDATE documentos.documento SET confirmacao_inicio_cifrada = $2 WHERE id = $1',
    [dof, conteudo],
    '55000',
  );
  await rejeitarSql(
    cliente,
    `
        UPDATE documentos.documento SET status = 'rascunho', conferido_por = NULL, conferido_em = NULL,
          atualizado_por = $2, revisao = revisao + 1 WHERE id = $1
      `,
    [dof, usuario],
    '23514',
  );
  await cliente.query(
    `
        INSERT INTO documentos.devolucao_conferido_dof
          (id, documento_id, conferencia_id, devolvido_por, motivo_cifrado)
        VALUES ($1, $2, $3, $4, $5)
      `,
    [randomUUID(), dof, primeiraConferencia, usuario, conteudo],
  );
  await cliente.query(
    `
        UPDATE documentos.documento SET status = 'rascunho', conferido_por = NULL, conferido_em = NULL,
          atualizado_por = $2, revisao = revisao + 1 WHERE id = $1
      `,
    [dof, usuario],
  );
}

/** Altera a entrada no rascunho, confere de novo e recusa mexer na entrada, nos períodos e nos ajustes. */
async function conferirConferidoImutavel({ cliente, conteudo, dof, usuario }: ContextoEstados) {
  await cliente.query('UPDATE documentos.documento SET entrada_cifrada = $2 WHERE id = $1', [dof, conteudo]);
  await conferirSqlSintetico(cliente, dof, usuario);
  await rejeitarSql(
    cliente,
    `
        UPDATE documentos.documento SET entrada_cifrada = $2 WHERE id = $1
      `,
    [dof, randomBytes(48)],
    '55000',
  );
  await rejeitarSql(
    cliente,
    `
        UPDATE documentos.documento_periodo SET fim = '2020-12-30' WHERE documento_id = $1
      `,
    [dof],
    '55000',
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO documentos.ajuste_campo (documento_id, campo, valor_novo_cifrado, motivo_cifrado, usuario_id)
        VALUES ($1, 'cargo', $2, $2, $3)
      `,
    [dof, conteudo, usuario],
    '55000',
  );
}

/** Só emite depois do registro da emissão, que fica imutável e não pode ser apagado; devolve o id dela. */
async function emitirEConferirEmissaoImutavel({ cliente, conteudo, dof, usuario }: ContextoEstados): Promise<string> {
  await rejeitarSql(cliente, "UPDATE documentos.documento SET status = 'emitido' WHERE id = $1", [dof], '23514');
  const emissao = randomUUID();
  await cliente.query(
    `
        INSERT INTO documentos.emissao (
          id, documento_id, tipo, ano, numero, numero_formatado, chave_idempotencia, snapshot_cifrado, emitido_por
        ) VALUES ($1, $2, 'DOF', 2024, 1, '1/2024', 'idempotencia-sintetica', $3, $4)
      `,
    [emissao, dof, conteudo, usuario],
  );
  await cliente.query("UPDATE documentos.documento SET status = 'emitido' WHERE id = $1", [dof]);
  await rejeitarSql(
    cliente,
    'UPDATE documentos.emissao SET snapshot_cifrado = $2 WHERE id = $1',
    [emissao, randomBytes(48)],
    '55000',
  );
  await rejeitarSql(cliente, 'DELETE FROM documentos.emissao WHERE id = $1', [emissao], '55000');
  return emissao;
}

/** A auditoria aceita inserção e recusa alteração, exclusão e truncamento. */
async function conferirAuditoriaImutavel({ cliente }: ContextoEstados) {
  await cliente.query("INSERT INTO seguranca.auditoria (acao, entidade) VALUES ('teste', 'sintetico')");
  await rejeitarSql(cliente, "UPDATE seguranca.auditoria SET acao = 'alterada'", [], '55000');
  await rejeitarSql(cliente, 'DELETE FROM seguranca.auditoria', [], '55000');
  await rejeitarSql(cliente, 'TRUNCATE seguranca.auditoria', [], '55000');
}
