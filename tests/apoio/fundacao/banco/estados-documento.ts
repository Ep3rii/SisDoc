import { randomBytes, randomUUID } from 'node:crypto';
import type { AmbienteFundacao } from '../ambiente';
import { conectarBanco, inserirPessoaEVinculo, rejeitarSql } from '../banco';
import type { SaidaDe } from '../contexto';

export async function abrirTransacaoDosEstados(ambiente: AmbienteFundacao) {
  const cliente = await conectarBanco(ambiente, 'migrador');
  await cliente.query('BEGIN');
  return { ambiente, cliente };
}

export async function conferirEstadosIniciaisDoDocumento(contexto: SaidaDe<typeof abrirTransacaoDosEstados>) {
  const { cliente } = contexto;

  const { pessoa, vinculo } = await inserirPessoaEVinculo(cliente);
  const outra = await inserirPessoaEVinculo(cliente);
  const usuario = randomUUID();
  await cliente.query(
    `
        INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
        VALUES ($1, $2, 'Coordenador sintético', 'hash-sintetico', 'coordenador', false)
      `,
    [usuario, `COORD-TESTE-${usuario}`],
  );
  const regra = randomUUID();
  const templateDof = randomUUID();
  const templateDtc = randomUUID();
  const templateComissionado = randomUUID();
  const dof = randomUUID();
  const dtc = randomUUID();
  const comissionado = randomUUID();
  const conteudo = randomBytes(48);
  await cliente.query(
    `
        INSERT INTO documentos.regra_versao (id, codigo, versao, configuracao, evidencia, vigente_de)
        VALUES ($1, 'regra-sintetica', '1', '{}', 'inferido', '2024-01-01');
      `,
    [regra],
  );
  await cliente.query(
    `
        INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de)
        VALUES ($1, 'DOF', '1', '<p>Modelo sintético</p>', '', '2024-01-01'),
               ($2, 'DTC_INSS', '1', '<p>Modelo sintético</p>', '', '2024-01-01'),
               ($3, 'DTC_COMISSIONADO', '1', '<p>Modelo sintético</p>', '', '2024-01-01')
      `,
    [templateDof, templateDtc, templateComissionado],
  );
  const inserirDocumento = `
        INSERT INTO documentos.documento (
          id, tipo, pessoa_id, vinculo_id, entrada_cifrada, template_versao_id,
          regra_versao_id, criado_por, atualizado_por
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
      `;
  await rejeitarSql(
    cliente,
    inserirDocumento,
    [randomUUID(), 'DOF', pessoa, outra.vinculo, conteudo, templateDof, regra, usuario],
    '23503',
  );
  await rejeitarSql(
    cliente,
    inserirDocumento,
    [randomUUID(), 'DOF', pessoa, vinculo, conteudo, templateDtc, regra, usuario],
    '23503',
  );
  await cliente.query(inserirDocumento, [dof, 'DOF', pessoa, vinculo, conteudo, templateDof, regra, usuario]);
  await cliente.query(inserirDocumento, [dtc, 'DTC_INSS', pessoa, vinculo, conteudo, templateDtc, regra, usuario]);
  await cliente.query(inserirDocumento, [
    comissionado,
    'DTC_COMISSIONADO',
    pessoa,
    vinculo,
    conteudo,
    templateComissionado,
    regra,
    usuario,
  ]);
  await rejeitarSql(
    cliente,
    `
        UPDATE documentos.documento SET status = 'conferido', conferido_por = $2, conferido_em = now() WHERE id = $1
      `,
    [dof, usuario],
    '23514',
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 2, '2020-01-01', '2020-12-31')
      `,
    [dof],
    '23514',
  );
  await cliente.query(
    `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 1, '2020-01-01', '2020-12-31')
      `,
    [dof],
  );
  await cliente.query(
    `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 1, '2000-01-01', '2000-12-31')
      `,
    [dtc],
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 2, '2000-12-31', '2001-12-31')
      `,
    [dtc],
    '23514',
  );
  await cliente.query(
    `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 2, '2001-01-01', '2001-12-31'),
               ($1, 3, '2002-01-01', '2002-12-31'),
               ($1, 4, '2003-01-01', '2003-12-31')
      `,
    [dtc],
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
        VALUES ($1, 5, '2004-01-01', '2004-12-31')
      `,
    [dtc],
    '23514',
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO documentos.documento_cargo_comissionado (
          documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio
        ) VALUES ($1, 1, 'Cargo sintético', 'Decreto', 'Publicação', '2020-01-01')
      `,
    [dtc],
    '23514',
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO documentos.documento_cargo_comissionado (
          documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio, decreto_exoneracao
        ) VALUES ($1, 1, 'Cargo sintético', 'Decreto', 'Publicação', '2020-01-01', 'Exoneração')
      `,
    [comissionado],
    '23514',
  );
  await cliente.query(
    `
        INSERT INTO documentos.documento_cargo_comissionado (
          documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio
        ) VALUES ($1, 1, 'Cargo 1', 'Decreto', 'Publicação', '2020-01-01'),
                 ($1, 2, 'Cargo 2', 'Decreto', 'Publicação', '2021-01-01'),
                 ($1, 3, 'Cargo 3', 'Decreto', 'Publicação', '2022-01-01')
      `,
    [comissionado],
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO documentos.documento_cargo_comissionado (
          documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio
        ) VALUES ($1, 4, 'Cargo 4', 'Decreto', 'Publicação', '2023-01-01')
      `,
    [comissionado],
    '23514',
  );
  await rejeitarSql(
    cliente,
    `
        INSERT INTO documentos.ajuste_campo (documento_id, campo, valor_novo_cifrado, motivo_cifrado, usuario_id)
        VALUES ($1, 'cargo', $2, $3, $4)
      `,
    [dof, conteudo, Buffer.alloc(0), usuario],
    '23514',
  );
  await cliente.query(
    `
        INSERT INTO documentos.ajuste_campo (documento_id, campo, valor_novo_cifrado, motivo_cifrado, usuario_id)
        VALUES ($1, 'cargo', $2, $2, $3)
      `,
    [dof, conteudo, usuario],
  );
  return { ...contexto, conteudo, dof, regra, usuario };
}
