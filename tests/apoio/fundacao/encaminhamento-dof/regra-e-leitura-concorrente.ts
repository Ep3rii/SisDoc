import { rascunhoDofSchema } from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from 'vitest';
import { CHAVE_BLOQUEIO_FONTE_DOF } from '../../../../apps/api/dist/esquema/constantes.js';
import { conectarBanco, criarCliente } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirFonteDivergenteEProtegida } from './fonte-divergente-e-protegida';

type Contexto = SaidaDe<typeof conferirFonteDivergenteEProtegida>;
type ResultadoDof = ReturnType<typeof rascunhoDofSchema.parse>['resultado'];
/** O conteúdo cifrado gravado antes das adulterações e o resultado salvo com o processo. */
type EstadoSalvo = {
  anterior: { entrada_cifrada: Buffer; resultado_calculo_cifrado: Buffer };
  resultadoSalvo: ResultadoDof;
};

export async function conferirRegraELeituraConcorrente(contexto: Contexto) {
  await conferirAdmissaoEDataDaFonte(contexto);
  const estadoSalvo = await lerEstadoSalvo(contexto);
  await conferirCalculoDivergenteEInvalido(contexto, estadoSalvo);
  await conferirRegraIncompativel(contexto, estadoSalvo);
  await conferirPreconferenciaComFonteOcupada(contexto);
  await conferirLeituraDaFonteSegurandoInsercao(contexto);

  return contexto;
}

/** Admissão alterada bloqueia; a data da carga gera avisos de dados antigos ou futuros; período alterado bloqueia. */
async function conferirAdmissaoEDataDaFonte(contexto: Contexto) {
  const { cliente, pessoaId, rascunho, verificar, vinculoId } = contexto;
  await cliente.query("UPDATE nucleo.pessoa SET data_nascimento = '1958-03-02' WHERE id = $1", [pessoaId]);
  // A matrícula do rascunho vem do próprio vínculo (chave matrícula + número), então não diverge da fonte.
  await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
  expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('admissao_alterada');
  await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
  // A data da fonte é a conclusão da carga que gravou o vínculo (sem campo de origem no vínculo).
  const cargaId = randomUUID();
  await cliente.query(
    `
          INSERT INTO importacao.carga (id, canal, modo, situacao, concluida_em) VALUES ($1, 'api', 'incremental', 'gravada', now())
        `,
    [cargaId],
  );
  await cliente.query('UPDATE nucleo.vinculo SET carga_id = $1 WHERE id = $2', [cargaId, vinculoId]);
  await cliente.query("UPDATE importacao.carga SET concluida_em = now() - interval '25 hours' WHERE id = $1", [
    cargaId,
  ]);
  expect((await verificar()).avisos.map((item) => item.codigo)).toContain('dados_antigos');
  await cliente.query("UPDATE importacao.carga SET concluida_em = now() + interval '1 hour' WHERE id = $1", [cargaId]);
  expect((await verificar()).avisos.map((item) => item.codigo)).toContain('data_fonte_futura');
  await cliente.query('UPDATE importacao.carga SET concluida_em = now() WHERE id = $1', [cargaId]);
  expect((await verificar()).avisos.map((item) => item.codigo)).not.toContain('dados_antigos');
  await cliente.query("UPDATE documentos.documento_periodo SET fim = '2024-12-30' WHERE documento_id = $1", [
    rascunho.id,
  ]);
  expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('periodo_inconsistente');
  await cliente.query("UPDATE documentos.documento_periodo SET fim = '2024-12-31' WHERE documento_id = $1", [
    rascunho.id,
  ]);
}

/** Lê a entrada e o resultado cifrados do rascunho e o resultado salvo com o processo. */
async function lerEstadoSalvo(contexto: Contexto): Promise<EstadoSalvo> {
  const { cliente, processo, rascunho } = contexto;
  const protegido = await cliente.query<{ entrada_cifrada: Buffer; resultado_calculo_cifrado: Buffer }>(
    `
          SELECT entrada_cifrada, resultado_calculo_cifrado FROM documentos.documento WHERE id = $1
        `,
    [rascunho.id],
  );
  const anterior = protegido.rows[0];
  const resultadoSalvo = rascunhoDofSchema.parse(JSON.parse(processo.corpo)).resultado;
  return { anterior, resultadoSalvo };
}

/** Resultado adulterado diverge do cálculo; entrada com faltas impossíveis é inválida; ao fim, tudo é restaurado. */
async function conferirCalculoDivergenteEInvalido(contexto: Contexto, { anterior, resultadoSalvo }: EstadoSalvo) {
  const { anos, calculo, cliente, protetor, rascunho, verificar } = contexto;
  const divergente = {
    ...resultadoSalvo,
    totais: { ...resultadoSalvo.totais, diasBrutos: resultadoSalvo.totais.diasBrutos + 1 },
  };
  try {
    await cliente.query('UPDATE documentos.documento SET resultado_calculo_cifrado = $1 WHERE id = $2', [
      protetor.cifrar(Buffer.from(JSON.stringify(divergente)), {
        schema: 'documentos',
        tabela: 'documento',
        registroId: rascunho.id,
        campo: 'resultado_calculo_cifrado',
      }),
      rascunho.id,
    ]);
    expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('calculo_divergente');
    await cliente.query(
      'UPDATE documentos.documento SET resultado_calculo_cifrado = $1, entrada_cifrada = $2 WHERE id = $3',
      [
        anterior.resultado_calculo_cifrado,
        protetor.cifrar(
          Buffer.from(
            JSON.stringify({
              ...calculo,
              anos: anos.map((item, indice) => (indice === 0 ? { ...item, faltas: 999 } : item)),
            }),
          ),
          {
            schema: 'documentos',
            tabela: 'documento',
            registroId: rascunho.id,
            campo: 'entrada_cifrada',
          },
        ),
        rascunho.id,
      ],
    );
    expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('calculo_invalido');
  } finally {
    await cliente.query(
      'UPDATE documentos.documento SET resultado_calculo_cifrado = $1, entrada_cifrada = $2 WHERE id = $3',
      [anterior.resultado_calculo_cifrado, anterior.entrada_cifrada, rascunho.id],
    );
  }
}

/** Um rascunho preso a uma versão de regra anterior é bloqueado por regra incompatível. */
async function conferirRegraIncompativel(contexto: Contexto, { anterior, resultadoSalvo }: EstadoSalvo) {
  const { cliente, protetor, rascunho, verificar } = contexto;
  const regraAnterior = await cliente.query<{ id: string }>(
    `
          INSERT INTO documentos.regra_versao (codigo, versao, configuracao, evidencia, vigente_de)
          VALUES ($1, 'versao-sintetica-antiga', '{}'::jsonb, 'formula', CURRENT_DATE) RETURNING id
        `,
    [resultadoSalvo.regra.codigo],
  );
  const regraOriginal = await cliente.query<{ regra_versao_id: string }>(
    'SELECT regra_versao_id FROM documentos.documento WHERE id = $1',
    [rascunho.id],
  );
  try {
    const resultadoAntigo = {
      ...resultadoSalvo,
      regra: { ...resultadoSalvo.regra, versao: 'versao-sintetica-antiga' },
    };
    await cliente.query(
      'UPDATE documentos.documento SET regra_versao_id = $1, resultado_calculo_cifrado = $2 WHERE id = $3',
      [
        regraAnterior.rows[0].id,
        protetor.cifrar(Buffer.from(JSON.stringify(resultadoAntigo)), {
          schema: 'documentos',
          tabela: 'documento',
          registroId: rascunho.id,
          campo: 'resultado_calculo_cifrado',
        }),
        rascunho.id,
      ],
    );
    expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('regra_incompativel');
  } finally {
    await cliente.query(
      'UPDATE documentos.documento SET regra_versao_id = $1, resultado_calculo_cifrado = $2 WHERE id = $3',
      [regraOriginal.rows[0].regra_versao_id, anterior.resultado_calculo_cifrado, rascunho.id],
    );
  }
}

/** Com a fonte em atualização, a pré-conferência dá 409. */
async function conferirPreconferenciaComFonteOcupada(contexto: Contexto) {
  const { ambiente, autor, rotaPreconferencia, vinculoId } = contexto;
  const { portaHttps } = contexto.ambiente;
  const escritorFonte = await conectarBanco(ambiente, 'migrador');
  try {
    await escritorFonte.query('BEGIN');
    await escritorFonte.query('UPDATE nucleo.vinculo SET cargo_descricao = cargo_descricao WHERE id = $1', [vinculoId]);
    const ocupada = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: rotaPreconferencia,
      cookie: autor.cookie,
    });
    expect(ocupada.status, ocupada.corpo).toBe(409);
    expect(ocupada.corpo).toContain('fonte está sendo atualizada');
  } finally {
    await escritorFonte.query('ROLLBACK');
    await escritorFonte.end();
  }
}

/** A leitura da fonte segura a inclusão de outro vínculo da matrícula, que não afeta o rascunho. */
async function conferirLeituraDaFonteSegurandoInsercao(contexto: Contexto) {
  const { ambiente, pessoaId, verificar } = contexto;
  const leitorFonte = criarCliente(ambiente, 'aplicativo');
  const inseridor = criarCliente(ambiente, 'migrador');
  await leitorFonte.connect();
  await inseridor.connect();
  let leitorConfirmado = false;
  try {
    await leitorFonte.query('BEGIN');
    const bloqueio = await leitorFonte.query<{ obtido: boolean }>(
      'SELECT pg_try_advisory_xact_lock_shared($1, $2) AS obtido',
      [...CHAVE_BLOQUEIO_FONTE_DOF],
    );
    expect(bloqueio.rows[0].obtido).toBe(true);
    let insercaoFinalizada = false;
    // Um segundo vínculo da mesma matrícula espera a leitura da fonte terminar.
    const insercao = inseridor.query(
      `
            INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao,
              cargo_codigo, cargo_descricao)
            VALUES ('ENC-1', 2, $1, 'ATIVO', 'Regime fictício', '2001-01-01', 'C1', 'Cargo fictício')
          `,
      [pessoaId],
    );
    void insercao.then(
      () => {
        insercaoFinalizada = true;
      },
      () => {
        insercaoFinalizada = true;
      },
    );
    await delay(200);
    expect(insercaoFinalizada).toBe(false);
    await leitorFonte.query('COMMIT');
    leitorConfirmado = true;
    await insercao;
    // O rascunho continua preso ao seu vínculo (matrícula + número); o novo vínculo não o afeta.
    expect((await verificar()).bloqueios.map((item) => item.codigo)).not.toContain('matricula_inconsistente');
  } finally {
    if (!leitorConfirmado) await leitorFonte.query('ROLLBACK');
    await leitorFonte.end();
    await inseridor.end();
  }
}
