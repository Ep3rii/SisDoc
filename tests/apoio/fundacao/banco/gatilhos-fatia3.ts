import { randomBytes, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { expect } from 'vitest';
import type { AmbienteFundacao } from '../ambiente';
import {
  conectarBanco,
  conferirDtcSintetico,
  conferirSqlSintetico,
  inserirPessoaEVinculo,
  rejeitarSql,
} from '../banco';

type Contexto = {
  cliente: Client;
  pessoa: string;
  vinculo: string;
  regra: string;
  templates: Record<'DOF' | 'DTC_INSS' | 'DTC_COMISSIONADO', string>;
  usuario: (papel: 'analista' | 'coordenador' | 'admin') => Promise<string>;
  documento: (tipo: 'DOF' | 'DTC_INSS' | 'DTC_COMISSIONADO', autor: string) => Promise<string>;
};

/** Abre uma transação (sempre desfeita) com fonte, regra, modelos e fábricas de usuário e documento. */
/** Abre uma transação (sempre desfeita) com fonte, regra, modelos e fábricas de usuário e documento. */
export async function emTransacao(
  ambiente: AmbienteFundacao,
  corpo: (contexto: Contexto) => Promise<void>,
): Promise<void> {
  const cliente = await conectarBanco(ambiente, 'migrador');
  await cliente.query('BEGIN');
  try {
    const { pessoa, vinculo } = await inserirPessoaEVinculo(cliente);
    const regra = randomUUID();
    await cliente.query(
      `
          INSERT INTO documentos.regra_versao (id, codigo, versao, configuracao, evidencia, vigente_de)
          VALUES ($1, $2, '1', '{}', 'inferido', '2024-01-01')
        `,
      [regra, `regra-fatia3-${regra}`],
    );
    const templates = { DOF: randomUUID(), DTC_INSS: randomUUID(), DTC_COMISSIONADO: randomUUID() };
    for (const [tipo, id] of Object.entries(templates)) {
      await cliente.query(
        `
            INSERT INTO documentos.template_versao (id, tipo, versao, html, css, vigente_de)
            VALUES ($1, $2, $3, '<p>Modelo sintético</p>', '', '2024-01-01')
          `,
        [id, tipo, `fatia3-${id}`],
      );
    }
    const usuario = fabricaDeUsuario(cliente);
    const documento = fabricaDeDocumento({ cliente, pessoa, vinculo, regra, templates });
    await corpo({ cliente, pessoa, vinculo, regra, templates, usuario, documento });
  } finally {
    await cliente.query('ROLLBACK');
    await cliente.end();
  }
}

/** Cria usuários sintéticos do papel pedido. */
function fabricaDeUsuario(cliente: Client): Contexto['usuario'] {
  return async (papel) => {
    const id = randomUUID();
    await cliente.query(
      `
            INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
            VALUES ($1, $2, $3, 'hash-sintetico', $4, false)
          `,
      [id, `F3-${id}`, `Usuário sintético ${papel}`, papel],
    );
    return id;
  };
}

/** Cria documentos sintéticos do tipo pedido, com um período, sobre a fonte, a regra e o modelo da transação. */
function fabricaDeDocumento({
  cliente,
  pessoa,
  vinculo,
  regra,
  templates,
}: Omit<Contexto, 'usuario' | 'documento'>): Contexto['documento'] {
  return async (tipo, autor) => {
    const id = randomUUID();
    await cliente.query(
      `
            INSERT INTO documentos.documento (
              id, tipo, pessoa_id, vinculo_id, entrada_cifrada, template_versao_id, regra_versao_id, criado_por, atualizado_por
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
          `,
      [id, tipo, pessoa, vinculo, randomBytes(48), templates[tipo], regra, autor],
    );
    await cliente.query(
      `
            INSERT INTO documentos.documento_periodo (documento_id, ordem, inicio, fim)
            VALUES ($1, 1, '2020-01-01', '2020-12-31')
          `,
      [id],
    );
    return id;
  };
}
export async function conferirGatilhoDeEmissao(ambiente: AmbienteFundacao): Promise<void> {
  await emTransacao(ambiente, async ({ cliente, regra, templates, usuario, documento }) => {
    const analista = await usuario('analista');
    const outroAnalista = await usuario('analista');
    const coordenador = await usuario('coordenador');
    const admin = await usuario('admin');
    const aprovacao = randomUUID();
    await cliente.query(
      `
          INSERT INTO documentos.aprovacao_modelo (id, tipo, regra_versao_id, template_versao_id, aprovado_por, referencia_decisao)
          VALUES ($1, 'DOF', $2, $3, 'Aprovador sintético', 'Decisão sintética')
        `,
      [aprovacao, regra, templates.DOF],
    );
    let numero = 0;
    /** Documento conferido com a emissão gravada pelo emitente informado; devolve o id da emissão. */
    const emitida = async (autor: string, conferente: string, emitente: string) => {
      const id = await documento('DOF', autor);
      await conferirSqlSintetico(cliente, id, conferente);
      const emissao = randomUUID();
      numero += 1;
      await cliente.query(
        `
            INSERT INTO documentos.emissao (
              id, documento_id, tipo, ano, numero, numero_formatado, chave_idempotencia, snapshot_cifrado, emitido_por
            ) VALUES ($1, $2, 'DOF', 2099, $3, $4, $5, $6, $7)
          `,
        [emissao, id, numero, `${numero}/2099`, `fatia3-${emissao}`, randomBytes(48), emitente],
      );
      return emissao;
    };
    const vincular = "INSERT INTO documentos.emissao_aprovacao (emissao_id, aprovacao_id, tipo) VALUES ($1, $2, 'DOF')";
    // Analista autor que conferiu e emite o próprio documento: aceito (B1).
    await cliente.query(vincular, [await emitida(analista, analista, analista), aprovacao]);
    // Analista que não é o autor: recusado, mesmo com o documento conferido por um coordenador.
    await rejeitarSql(cliente, vincular, [await emitida(coordenador, coordenador, outroAnalista), aprovacao], '23514');
    // Admin (D1): recusado.
    await rejeitarSql(cliente, vincular, [await emitida(coordenador, coordenador, admin), aprovacao], '23514');
    // Coordenador continua aceito.
    const doCoordenador = await emitida(analista, analista, coordenador);
    await cliente.query(vincular, [doCoordenador, aprovacao]);
    // Emissões antigas não são revalidadas: a trigger só roda no INSERT.
    const eventos = await cliente.query<{ evento: string }>(`
          SELECT event_manipulation AS evento FROM information_schema.triggers
          WHERE event_object_schema = 'documentos' AND event_object_table = 'emissao_aprovacao'
            AND trigger_name = 'emissao_aprovacao_valida'
        `);
    expect(eventos.rows.map((linha) => linha.evento)).toEqual(['INSERT']);
    await cliente.query('UPDATE seguranca.usuario SET ativo = false WHERE id = $1', [coordenador]);
    expect(
      (await cliente.query('SELECT 1 FROM documentos.emissao_aprovacao WHERE emissao_id = $1', [doCoordenador]))
        .rowCount,
    ).toBe(1);
  });
}

export async function conferirGatilhoDeEncaminhamento(ambiente: AmbienteFundacao): Promise<void> {
  await emTransacao(ambiente, async ({ cliente, usuario, documento }) => {
    const analista = await usuario('analista');
    const coordenador = await usuario('coordenador');
    const admin = await usuario('admin');
    const encaminhar = `
          INSERT INTO documentos.encaminhamento_dof (id, documento_id, encaminhado_por, destinatario_id)
          VALUES ($1, $2, $3, $4)
        `;
    const dtc = await documento('DTC_COMISSIONADO', analista);
    const inserirCargo = `
          INSERT INTO documentos.documento_cargo_comissionado (
            documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio
          ) VALUES ($1, $2, 'Cargo sintético', 'Decreto', 'Publicação', '2020-01-01')
        `;
    await cliente.query(inserirCargo, [dtc, 1]);
    // Documento inexistente (sem tipo): recusado.
    await rejeitarSql(cliente, encaminhar, [randomUUID(), randomUUID(), analista, coordenador], '23514');
    // Admin não encaminha documento de outro autor.
    await rejeitarSql(cliente, encaminhar, [randomUUID(), dtc, admin, coordenador], '23514');
    // DTC em rascunho, pelo autor, a um coordenador ativo: aceita (B2).
    const encaminhamento = randomUUID();
    await cliente.query(encaminhar, [encaminhamento, dtc, analista, coordenador]);
    // Com o encaminhamento aberto, os cargos ficam protegidos (trigger cargo_encaminhado).
    await rejeitarSql(cliente, inserirCargo, [dtc, 2], '55000');
    await rejeitarSql(
      cliente,
      "UPDATE documentos.documento_cargo_comissionado SET cargo = 'Cargo alterado' WHERE documento_id = $1",
      [dtc],
      '55000',
    );
    await rejeitarSql(
      cliente,
      'DELETE FROM documentos.documento_cargo_comissionado WHERE documento_id = $1',
      [dtc],
      '55000',
    );
    // Admin não encerra o encaminhamento.
    const encerrar = `
          UPDATE documentos.encaminhamento_dof SET recolhido_por = $2, recolhido_em = now(), motivo_cifrado = $3 WHERE id = $1
        `;
    await rejeitarSql(cliente, encerrar, [encaminhamento, admin, randomBytes(16)], '55000');
    // O destinatário devolve; depois disso os cargos voltam a ser editáveis.
    await cliente.query(encerrar, [encaminhamento, coordenador, randomBytes(16)]);
    await cliente.query(inserirCargo, [dtc, 2]);
    // A DOF continua aceita.
    const dof = await documento('DOF', analista);
    await cliente.query(encaminhar, [randomUUID(), dof, analista, coordenador]);
  });
}

export async function conferirGatilhoDeConferenciaEDevolucao(ambiente: AmbienteFundacao): Promise<void> {
  await emTransacao(ambiente, async ({ cliente, usuario, documento }) => {
    const analista = await usuario('analista');
    const coordenador = await usuario('coordenador');
    const admin = await usuario('admin');
    // DOF conferida pelo próprio autor analista, sem encaminhamento: qualquer coordenador ativo devolve (R14).
    const dof = await documento('DOF', analista);
    const conferencia = await conferirSqlSintetico(cliente, dof, analista);
    const devolverDof = `
          INSERT INTO documentos.devolucao_conferido_dof (id, documento_id, conferencia_id, devolvido_por, motivo_cifrado)
          VALUES ($1, $2, $3, $4, $5)
        `;
    await rejeitarSql(cliente, devolverDof, [randomUUID(), dof, conferencia, admin, randomBytes(16)], '23514');
    await cliente.query(devolverDof, [randomUUID(), dof, conferencia, coordenador, randomBytes(16)]);
    // Admin não confere DOF nem DTC.
    const outraDof = await documento('DOF', analista);
    await rejeitarSql(
      cliente,
      `
          INSERT INTO documentos.conferencia_dof
            (id, documento_id, revisao_documento, revisao_pessoa, revisao_vinculo, conferido_por, avisos)
          SELECT $1, d.id, d.revisao + 1, p.revisao_fonte, v.revisao_fonte, $3, ARRAY[]::text[]
          FROM documentos.documento d JOIN nucleo.pessoa p ON p.id = d.pessoa_id
          JOIN nucleo.vinculo v ON v.id = d.vinculo_id WHERE d.id = $2
        `,
      [randomUUID(), outraDof, admin],
      '23514',
    );
    const dtc = await documento('DTC_INSS', analista);
    await rejeitarSql(
      cliente,
      `
          INSERT INTO documentos.conferencia_dtc
            (id, documento_id, revisao_documento, revisao_pessoa, revisao_vinculo, conferido_por, avisos)
          SELECT $1, d.id, d.revisao + 1, p.revisao_fonte, v.revisao_fonte, $3, ARRAY[]::text[]
          FROM documentos.documento d JOIN nucleo.pessoa p ON p.id = d.pessoa_id
          JOIN nucleo.vinculo v ON v.id = d.vinculo_id WHERE d.id = $2
        `,
      [randomUUID(), dtc, admin],
      '23514',
    );
    // Admin não devolve DTC conferida; o coordenador devolve.
    const conferenciaDtc = await conferirDtcSintetico(cliente, dtc, coordenador);
    const devolverDtc = `
          INSERT INTO documentos.devolucao_conferido_dtc (id, documento_id, conferencia_id, devolvido_por, motivo_cifrado)
          VALUES ($1, $2, $3, $4, $5)
        `;
    await rejeitarSql(cliente, devolverDtc, [randomUUID(), dtc, conferenciaDtc, admin, randomBytes(16)], '23514');
    await cliente.query(devolverDtc, [randomUUID(), dtc, conferenciaDtc, coordenador, randomBytes(16)]);
  });
}
