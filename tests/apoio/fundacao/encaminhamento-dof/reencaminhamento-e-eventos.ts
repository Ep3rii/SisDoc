import { rascunhoDofSchema, ultimaDevolucaoDofSchema } from '@sisdoc/contratos';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from 'vitest';
import { conectarBanco } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { devolverEConferirMotivo } from './devolucao';

export async function conferirReencaminhamentoEEventos(contexto: SaidaDe<typeof devolverEConferirMotivo>) {
  const {
    ambiente,
    autor,
    calculo,
    cliente,
    cpf,
    destinatarioId,
    motivoDevolucao,
    outroCoordenadorId,
    paraCorrida,
    porChave,
    primeiro,
    protetor,
    rascunho,
    rota,
    rotaUltimaDevolucao,
    segundo,
    tentativaSql,
  } = contexto;
  const { portaHttps } = contexto.ambiente;

  const bloqueadorDevolucao = await conectarBanco(ambiente, 'migrador');
  let recolhimentoConfirmado = false;
  try {
    await bloqueadorDevolucao.query('BEGIN');
    await bloqueadorDevolucao.query('SELECT id FROM documentos.documento WHERE id = $1 FOR UPDATE', [rascunho.id]);
    const atual = await bloqueadorDevolucao.query<{ id: string }>(
      `
            SELECT id FROM documentos.encaminhamento_dof WHERE documento_id = $1 AND recolhido_em IS NULL
          `,
      [rascunho.id],
    );
    await bloqueadorDevolucao.query(tentativaSql, [
      porChave('autor').id,
      protetor.cifrar(Buffer.from(JSON.stringify('Recolhimento concorrente')), {
        schema: 'documentos',
        tabela: 'encaminhamento_dof',
        registroId: atual.rows[0].id,
        campo: 'motivo_cifrado',
      }),
      atual.rows[0].id,
    ]);
    await bloqueadorDevolucao.query('UPDATE documentos.documento SET revisao = revisao + 1 WHERE id = $1', [
      rascunho.id,
    ]);
    let finalizada = false;
    const devolucaoConcorrente = requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: `${rota}/devolver`,
      corpo: { revisao: paraCorrida.revisao, motivo: 'Devolução concorrente fictícia' },
      ...primeiro,
    });
    void devolucaoConcorrente.then(
      () => {
        finalizada = true;
      },
      () => {
        finalizada = true;
      },
    );
    await delay(200);
    expect(finalizada).toBe(false);
    await bloqueadorDevolucao.query('COMMIT');
    recolhimentoConfirmado = true;
    expect((await devolucaoConcorrente).status).toBe(404);
  } finally {
    if (!recolhimentoConfirmado) await bloqueadorDevolucao.query('ROLLBACK');
    await bloqueadorDevolucao.end();
  }
  for (const defeito of ['cifra', 'texto'] as const) {
    const antes = await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota, cookie: autor.cookie });
    const atual = rascunhoDofSchema.parse(JSON.parse(antes.corpo));
    const novoEncaminhamento = await requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: `${rota}/encaminhar`,
      corpo: { revisao: atual.revisao, destinatarioId },
      ...autor,
    });
    expect(novoEncaminhamento.status, novoEncaminhamento.corpo).toBe(201);
    await cliente.query('BEGIN');
    try {
      const registro = await cliente.query<{ id: string }>(
        `
              SELECT id FROM documentos.encaminhamento_dof WHERE documento_id = $1 AND recolhido_em IS NULL
            `,
        [rascunho.id],
      );
      const registroId = registro.rows[0].id;
      const conteudo =
        defeito === 'cifra'
          ? Buffer.from('cifra sintética inválida')
          : protetor.cifrar(Buffer.from(JSON.stringify(' ')), {
              schema: 'documentos',
              tabela: 'encaminhamento_dof',
              registroId,
              campo: 'motivo_cifrado',
            });
      await cliente.query(tentativaSql, [destinatarioId, conteudo, registroId]);
      await cliente.query('UPDATE documentos.documento SET revisao = revisao + 1 WHERE id = $1', [rascunho.id]);
      await cliente.query('COMMIT');
    } catch (erro) {
      await cliente.query('ROLLBACK');
      throw erro;
    }
    const invalida = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: rotaUltimaDevolucao,
      cookie: autor.cookie,
    });
    expect(invalida.status, invalida.corpo).toBe(409);
    expect(invalida.corpo).toContain('integridade');
  }
  const eventosDevolucao = await cliente.query<{ acao: string; detalhes: unknown }>(
    `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1
        `,
    [rascunho.id],
  );
  expect(eventosDevolucao.rows.map((evento) => evento.acao)).toEqual(
    expect.arrayContaining(['rascunho_devolvido', 'devolucao_dof_consultada', 'devolucao_motivo_invalido']),
  );
  expect(JSON.stringify(eventosDevolucao.rows)).not.toContain(motivoDevolucao);
  expect(JSON.stringify(eventosDevolucao.rows)).not.toContain(cpf);
  expect(
    (await cliente.query('SELECT count(*) FROM documentos.emissao WHERE documento_id = $1', [rascunho.id])).rows[0]
      .count,
  ).toBe('0');

  const proprioCoordenador = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: { calculo, admissaoEsperada: '1980-01-01', motivo: 'Rascunho fictício do coordenador' },
    ...primeiro,
  });
  expect(proprioCoordenador.status, proprioCoordenador.corpo).toBe(201);
  const outroDocumento = rascunhoDofSchema.parse(JSON.parse(proprioCoordenador.corpo));
  const outraRota = `/api/v1/documentos/${outroDocumento.id}`;
  const enviadoOutro = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `${outraRota}/encaminhar`,
    corpo: { revisao: outroDocumento.revisao, destinatarioId: outroCoordenadorId },
    ...primeiro,
  });
  expect(enviadoOutro.status, enviadoOutro.corpo).toBe(201);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${outraRota}/devolver`,
        corpo: { revisao: outroDocumento.revisao + 1, motivo: 'Não sou o destinatário' },
        ...primeiro,
      })
    ).status,
  ).toBe(404);
  const segundaDevolucao = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `${outraRota}/devolver`,
    corpo: { revisao: outroDocumento.revisao + 1, motivo: 'Ajuste ao autor coordenador' },
    ...segundo,
  });
  expect(segundaDevolucao.status, segundaDevolucao.corpo).toBe(201);
  const motivoAoCoordenador = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `${outraRota}/ultima-devolucao`,
    cookie: primeiro.cookie,
  });
  expect(motivoAoCoordenador.status, motivoAoCoordenador.corpo).toBe(200);
  expect(ultimaDevolucaoDofSchema.parse(JSON.parse(motivoAoCoordenador.corpo)).devolucao?.motivo).toBe(
    'Ajuste ao autor coordenador',
  );
}
