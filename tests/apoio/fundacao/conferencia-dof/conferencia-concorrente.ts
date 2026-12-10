import { rascunhoDofSchema, resultadoConferenciaDofSchema } from '@sisdoc/contratos';
import { randomBytes } from 'node:crypto';
import { expect } from 'vitest';
import { conectarBanco } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirBloqueiosDaConferencia } from './preparacao-e-bloqueios';

export async function conferirConferenciaConcorrente(contexto: SaidaDe<typeof conferirBloqueiosDaConferencia>) {
  const {
    abrir,
    ambiente,
    autor,
    cliente,
    comProcesso,
    destinatario,
    destinatarioId,
    pedirConferencia,
    pessoaId,
    rascunho,
    rota,
    sessao,
    verificar,
    vinculoId,
  } = contexto;
  const { portaHttps } = contexto.ambiente;

  const encaminhado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `${rota}/encaminhar`,
    corpo: { revisao: comProcesso.revisao, destinatarioId },
    ...autor,
  });
  expect(encaminhado.status, encaminhado.corpo).toBe(201);
  const revisao = rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao;
  let previa = await abrir(destinatario);
  let relatorio = await verificar(previa.provaFonte, destinatario);
  expect(relatorio.bloqueios).toEqual([]);
  expect(relatorio.avisos.map((item) => item.codigo)).toEqual(
    expect.arrayContaining(['aprovacao_modelo_nao_verificada', 'regra_provisoria']),
  );
  if (!relatorio.provaRelatorio) throw new Error('Prova sintética do relatório ausente.');
  const relatorioAutor = await verificar(previa.provaFonte, autor);
  if (!relatorioAutor.provaRelatorio) throw new Error('Prova sintética do autor ausente.');
  expect(relatorioAutor.provaRelatorio).not.toBe(relatorio.provaRelatorio);
  expect((await pedirConferencia(destinatario, revisao, previa.provaFonte, relatorioAutor.provaRelatorio)).status).toBe(
    409,
  );
  expect((await pedirConferencia(destinatario, revisao - 1, previa.provaFonte, relatorio.provaRelatorio)).status).toBe(
    409,
  );
  expect((await pedirConferencia(destinatario, revisao, previa.provaFonte, 'a'.repeat(64))).status).toBe(409);
  expect((await pedirConferencia(sessao('outro'), revisao, previa.provaFonte, relatorio.provaRelatorio)).status).toBe(
    404,
  );
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: `${rota}/conferir`,
        corpo: {
          revisao,
          provaFonte: previa.provaFonte,
          provaRelatorio: relatorio.provaRelatorio,
          confirmar: true,
        },
        cookie: destinatario.cookie,
      })
    ).status,
  ).toBe(403);

  // Uma carga que esvazia um campo de referência invalida o relatório mostrado; o relatório novo traz o bloqueio
  // e também não permite conferir.
  await cliente.query('UPDATE nucleo.vinculo SET referencia = NULL WHERE id = $1', [vinculoId]);
  expect((await pedirConferencia(destinatario, revisao, previa.provaFonte, relatorio.provaRelatorio)).status).toBe(409);
  const previaIncompleta = await abrir(destinatario);
  const incompleto = await verificar(previaIncompleta.provaFonte, destinatario);
  expect(incompleto.bloqueios.map((item) => item.codigo)).toContain('campos_referencia_ausentes');
  if (!incompleto.provaRelatorio) throw new Error('Prova sintética de relatório incompleto ausente.');
  expect(
    (await pedirConferencia(destinatario, revisao, previaIncompleta.provaFonte, incompleto.provaRelatorio)).status,
  ).toBe(409);
  await cliente.query("UPDATE nucleo.vinculo SET referencia = 'PNS-A' WHERE id = $1", [vinculoId]);
  previa = await abrir(destinatario);
  relatorio = await verificar(previa.provaFonte, destinatario);
  if (!relatorio.provaRelatorio) throw new Error('Prova sintética do relatório restaurado ausente.');

  const bloqueador = await conectarBanco(ambiente, 'migrador');
  let confirmado = false;
  try {
    await bloqueador.query('BEGIN');
    await bloqueador.query('UPDATE nucleo.vinculo SET cargo_descricao = cargo_descricao WHERE id = $1', [vinculoId]);
    const ocupada = await pedirConferencia(destinatario, revisao, previa.provaFonte, relatorio.provaRelatorio);
    expect(ocupada.status, ocupada.corpo).toBe(409);
    expect(ocupada.corpo).toContain('sendo atualizada');
    await bloqueador.query('COMMIT');
    confirmado = true;
  } finally {
    if (!confirmado) await bloqueador.query('ROLLBACK');
    await bloqueador.end();
  }
  expect((await pedirConferencia(destinatario, revisao, previa.provaFonte, relatorio.provaRelatorio)).status).toBe(409);
  previa = await abrir(destinatario);
  relatorio = await verificar(previa.provaFonte, destinatario);
  const relatorioAutorAtual = await verificar(previa.provaFonte, autor);
  if (!relatorio.provaRelatorio || !relatorioAutorAtual.provaRelatorio) throw new Error('Provas sintéticas ausentes.');
  const fonteAoConferir = await cliente.query<{ pessoa: string; vinculo: string }>(
    `
          SELECT p.revisao_fonte::text AS pessoa, v.revisao_fonte::text AS vinculo
          FROM nucleo.pessoa p JOIN nucleo.vinculo v ON v.pessoa_id = p.id WHERE p.id = $1 AND v.id = $2
        `,
    [pessoaId, vinculoId],
  );
  const concorrentes = await Promise.all([
    pedirConferencia(autor, revisao, previa.provaFonte, relatorioAutorAtual.provaRelatorio),
    pedirConferencia(destinatario, revisao, previa.provaFonte, relatorio.provaRelatorio),
  ]);
  expect(concorrentes.map((item) => item.status).sort()).toEqual([201, 404]);
  const sucesso = concorrentes.find((item) => item.status === 201);
  if (!sucesso) throw new Error('Nenhuma conferência sintética foi registrada.');
  const conferido = resultadoConferenciaDofSchema.parse(JSON.parse(sucesso.corpo));
  expect(conferido).toMatchObject({ documentoId: rascunho.id, revisao: revisao + 1, status: 'conferido' });
  const eventos = await cliente.query<{
    id: string;
    avisos: string[];
    revisao_pessoa: string;
    revisao_vinculo: string;
  }>('SELECT id, avisos, revisao_pessoa, revisao_vinculo FROM documentos.conferencia_dof WHERE documento_id = $1', [
    rascunho.id,
  ]);
  expect(eventos.rows).toHaveLength(1);
  expect(eventos.rows[0].avisos).toEqual(
    expect.arrayContaining(['aprovacao_modelo_nao_verificada', 'regra_provisoria']),
  );
  expect(eventos.rows[0].revisao_pessoa).toBe(fonteAoConferir.rows[0].pessoa);
  expect(eventos.rows[0].revisao_vinculo).toBe(fonteAoConferir.rows[0].vinculo);
  expect((await pedirConferencia(destinatario, revisao, previa.provaFonte, relatorio.provaRelatorio)).status).toBe(404);
  await expect(
    cliente.query('UPDATE documentos.conferencia_dof SET avisos = $1 WHERE id = $2', [[], eventos.rows[0].id]),
  ).rejects.toMatchObject({ code: '55000' });
  await expect(
    cliente.query('DELETE FROM documentos.conferencia_dof WHERE id = $1', [eventos.rows[0].id]),
  ).rejects.toMatchObject({ code: '55000' });
  await expect(
    cliente.query('UPDATE documentos.documento SET entrada_cifrada = $2 WHERE id = $1', [rascunho.id, randomBytes(48)]),
  ).rejects.toMatchObject({ code: '55000' });

  return { ...contexto, conferido, previa, relatorio, relatorioAutorAtual, revisao };
}
