import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { expect } from 'vitest';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco, inserirPessoaEVinculo, rejeitarSql } from '../banco';
import { senhaMigrador } from '../constantes';

/** Privilégios do papel do aplicativo nos schemas privados. */
type PrivilegiosDoAplicativo = {
  alterar_usuario: boolean;
  inserir_pessoa: boolean;
  inserir_emissao: boolean;
  inserir_auditoria: boolean;
  alterar_auditoria: boolean;
  apagar_auditoria: boolean;
  publico_le_usuario: boolean;
  publico_usa_nucleo: boolean;
  alterar_matricula: boolean;
  alterar_rascunho: boolean;
  alterar_status: boolean;
  apagar_ajuste: boolean;
  alterar_bloco: boolean;
  apagar_bloco: boolean;
  alterar_versao_bloco: boolean;
  alterar_processo_cifrado: boolean;
  alterar_processo_texto: boolean;
  alterar_pessoa: boolean;
  alterar_vinculo: boolean;
  inserir_conferencia: boolean;
  alterar_conferencia: boolean;
  apagar_conferencia: boolean;
  truncar_conferencia: boolean;
  alterar_devolucao_conferido: boolean;
  apagar_devolucao_conferido: boolean;
  apagar_pessoa: boolean;
  apagar_vinculo: boolean;
};

const consultaPrivilegios = `
        SELECT has_any_column_privilege(current_user, 'seguranca.usuario', 'UPDATE') AS alterar_usuario,
               has_table_privilege(current_user, 'nucleo.pessoa', 'INSERT') AS inserir_pessoa,
               has_table_privilege(current_user, 'documentos.emissao', 'INSERT') AS inserir_emissao,
               has_table_privilege(current_user, 'seguranca.auditoria', 'INSERT') AS inserir_auditoria,
               has_table_privilege(current_user, 'seguranca.auditoria', 'UPDATE') AS alterar_auditoria,
               has_table_privilege(current_user, 'seguranca.auditoria', 'DELETE') AS apagar_auditoria,
               has_column_privilege(current_user, 'seguranca.usuario', 'matricula', 'UPDATE') AS alterar_matricula,
               has_column_privilege(current_user, 'documentos.documento', 'entrada_cifrada', 'UPDATE') AS alterar_rascunho,
               has_column_privilege(current_user, 'documentos.documento', 'status', 'UPDATE') AS alterar_status,
               has_table_privilege(current_user, 'documentos.ajuste_campo', 'DELETE') AS apagar_ajuste,
               has_column_privilege(current_user, 'documentos.documento_bloco', 'texto_final_cifrado', 'UPDATE') AS alterar_bloco,
               has_table_privilege(current_user, 'documentos.documento_bloco', 'DELETE') AS apagar_bloco,
               has_table_privilege(current_user, 'documentos.bloco_versao', 'UPDATE') AS alterar_versao_bloco,
               has_column_privilege(current_user, 'documentos.documento', 'processo_cifrado', 'UPDATE') AS alterar_processo_cifrado,
               has_column_privilege(current_user, 'documentos.documento', 'processo_numero', 'UPDATE') AS alterar_processo_texto,
               has_any_column_privilege(current_user, 'nucleo.pessoa', 'UPDATE') AS alterar_pessoa,
               has_any_column_privilege(current_user, 'nucleo.vinculo', 'UPDATE') AS alterar_vinculo,
               has_column_privilege(current_user, 'documentos.conferencia_dof', 'revisao_pessoa', 'INSERT') AS inserir_conferencia,
               has_any_column_privilege(current_user, 'documentos.conferencia_dof', 'UPDATE') AS alterar_conferencia,
               has_table_privilege(current_user, 'documentos.conferencia_dof', 'DELETE') AS apagar_conferencia,
               has_table_privilege(current_user, 'documentos.conferencia_dof', 'TRUNCATE') AS truncar_conferencia,
               has_any_column_privilege(current_user, 'documentos.devolucao_conferido_dof', 'UPDATE') AS alterar_devolucao_conferido,
               has_table_privilege(current_user, 'documentos.devolucao_conferido_dof', 'DELETE') AS apagar_devolucao_conferido,
               has_table_privilege(current_user, 'nucleo.pessoa', 'DELETE') AS apagar_pessoa,
               has_table_privilege(current_user, 'nucleo.vinculo', 'DELETE') AS apagar_vinculo,
               EXISTS (
                 SELECT 1 FROM aclexplode((SELECT relacl FROM pg_class WHERE oid = 'seguranca.usuario'::regclass))
                 WHERE grantee = 0 AND privilege_type = 'SELECT'
               ) AS publico_le_usuario,
               EXISTS (
                 SELECT 1 FROM aclexplode((SELECT nspacl FROM pg_namespace WHERE nspname = 'nucleo'))
                 WHERE grantee = 0 AND privilege_type = 'USAGE'
               ) AS publico_usa_nucleo
      `;

export async function conferirSchemasPrivados(ambiente: AmbienteFundacao): Promise<void> {
  const cliente = await conectarBanco(ambiente, 'aplicativo');
  try {
    const schemas = await cliente.query<{ nspname: string }>(
      "SELECT nspname FROM pg_namespace WHERE nspname IN ('legado', 'nucleo', 'documentos', 'seguranca', 'importacao') ORDER BY nspname",
    );
    expect(schemas.rows.map((linha) => linha.nspname)).toEqual(['documentos', 'importacao', 'nucleo', 'seguranca']);
    const privilegios = await cliente.query<PrivilegiosDoAplicativo>(consultaPrivilegios);
    // A importação única grava o núcleo e, ao desfazer uma carga, remove o que ela incluiu (000-baseline, R2).
    expect(privilegios.rows[0]).toEqual({
      alterar_usuario: true,
      inserir_pessoa: true,
      inserir_emissao: false,
      inserir_auditoria: true,
      alterar_auditoria: false,
      apagar_auditoria: false,
      publico_le_usuario: false,
      publico_usa_nucleo: false,
      alterar_matricula: false,
      alterar_rascunho: true,
      alterar_status: true,
      apagar_ajuste: false,
      alterar_bloco: true,
      apagar_bloco: false,
      alterar_versao_bloco: false,
      alterar_processo_cifrado: true,
      alterar_processo_texto: false,
      alterar_pessoa: true,
      alterar_vinculo: true,
      inserir_conferencia: true,
      alterar_conferencia: false,
      apagar_conferencia: false,
      truncar_conferencia: false,
      alterar_devolucao_conferido: false,
      apagar_devolucao_conferido: false,
      apagar_pessoa: true,
      apagar_vinculo: true,
    });
    await conferirEscritasDoAplicativo(cliente);
  } finally {
    await cliente.end();
  }
}

/** O aplicativo audita e altera usuários, mas não troca matrícula nem apaga usuários ou auditoria. */
async function conferirEscritasDoAplicativo(cliente: Client): Promise<void> {
  await cliente.query('BEGIN');
  await cliente.query("INSERT INTO seguranca.auditoria (acao, entidade) VALUES ('teste', 'sintetico')");
  await cliente.query("UPDATE seguranca.usuario SET nome = 'Nome sintético atualizado'");
  await rejeitarSql(cliente, "UPDATE seguranca.usuario SET matricula = 'Alteração indevida'", [], '42501');
  await rejeitarSql(cliente, 'DELETE FROM seguranca.usuario', [], '42501');
  await rejeitarSql(cliente, 'DELETE FROM seguranca.auditoria', [], '42501');
  await rejeitarSql(cliente, 'TRUNCATE seguranca.auditoria', [], '42501');
  await cliente.query('ROLLBACK');
}

export async function impedirPeriodosSobrepostos(ambiente: AmbienteFundacao): Promise<void> {
  const { opcoes, portaBanco } = ambiente;

  const parametros = {
    host: '127.0.0.1',
    port: portaBanco,
    database: opcoes.banco.nome,
    user: 'sisdoc_migrador',
    password: senhaMigrador,
  };
  const preparador = new Client(parametros);
  const primeiro = new Client(parametros);
  const segundo = new Client(parametros);
  await Promise.all([preparador.connect(), primeiro.connect(), segundo.connect()]);
  try {
    const documento = await inserirDtcSemPeriodos(preparador);
    await Promise.all([primeiro.query('BEGIN'), segundo.query('BEGIN')]);
    await conferirPeriodosConcorrentes(primeiro, segundo, documento);
  } finally {
    await Promise.all([primeiro.query('ROLLBACK'), segundo.query('ROLLBACK')]);
    await Promise.all([preparador.end(), primeiro.end(), segundo.end()]);
  }
}

/** Grava (com commit) fonte, regra, modelo e uma DTC ainda sem períodos; devolve o id da DTC. */
async function inserirDtcSemPeriodos(preparador: Client): Promise<string> {
  const { pessoa, vinculo } = await inserirPessoaEVinculo(preparador);
  const usuario = (await preparador.query<{ id: string }>('SELECT id FROM seguranca.usuario LIMIT 1')).rows[0].id;
  const regra = randomUUID();
  const template = randomUUID();
  const documento = randomUUID();
  await preparador.query(
    `
        INSERT INTO documentos.regra_versao (id, codigo, versao, configuracao, evidencia, vigente_de)
        VALUES ($1, $2, '1', '{}', 'inferido', '2024-01-01')
      `,
    [regra, `regra-${regra}`],
  );
  await preparador.query(
    `
        INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de)
        VALUES ($1, 'DTC_INSS', $2, '<p>Modelo sintético</p>', '', '2024-01-01')
      `,
    [template, `versao-${template}`],
  );
  await preparador.query(
    `
        INSERT INTO documentos.documento (
          id, tipo, pessoa_id, vinculo_id, entrada_cifrada, template_versao_id, regra_versao_id, criado_por, atualizado_por
        ) VALUES ($1, 'DTC_INSS', $2, $3, $4, $5, $6, $7, $7)
      `,
    [documento, pessoa, vinculo, randomBytes(48), template, regra, usuario],
  );
  return documento;
}

/** O segundo período sobreposto espera o primeiro e, depois do commit dele, é recusado. */
async function conferirPeriodosConcorrentes(primeiro: Client, segundo: Client, documento: string): Promise<void> {
  await primeiro.query(
    `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 1, '2000-01-01', '2000-12-31')
      `,
    [documento],
  );
  let terminou = false;
  const concorrente = segundo
    .query(
      `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 2, '2000-12-31', '2001-12-31')
      `,
      [documento],
    )
    .then(
      () => {
        terminou = true;
        return undefined;
      },
      (erro: unknown) => {
        terminou = true;
        return erro;
      },
    );
  await delay(200);
  expect(terminou).toBe(false);
  await primeiro.query('COMMIT');
  expect(await concorrente).toMatchObject({ code: '23514' });
}
