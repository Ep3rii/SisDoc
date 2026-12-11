import { preconferenciaDofSchema, rascunhoDofSchema } from '@sisdoc/contratos';
import { expect } from 'vitest';
import { conectarBanco, inserirPessoaEVinculo } from '../banco';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirProvaDaFonte } from './prova-fonte';

type Contexto = SaidaDe<typeof conferirProvaDaFonte>;
type Previa = Awaited<ReturnType<Contexto['abrir']>>;

export async function conferirFonteAlterada(contexto: Contexto) {
  const previaPessoaAtual = await conferirPessoaAlterada(contexto);
  const previaVinculoAtual = await conferirVinculoAlterado(contexto, previaPessoaAtual);
  const { comProcesso, previaAtual } = await salvarProcessoEConferirProva(contexto, previaVinculoAtual);
  const depoisDaEscrita = await conferirProvaComFonteOcupada(contexto, previaAtual);
  await conferirProvaDeOutroDocumento(contexto, depoisDaEscrita);
  await encaminharEConferirProvaDoDestinatario(contexto, comProcesso.revisao, depoisDaEscrita);
  await conferirAuditoriaDaFonteAlterada(contexto);
}

/** Mudar outra fonte não invalida a prova; mudar a pessoa invalida, e a prévia reaberta traz prova nova. */
async function conferirPessoaAlterada(contexto: Contexto): Promise<Previa> {
  const { abrir, cliente, pessoaId, previaInicial, verificar } = contexto;
  const outraFonte = await inserirPessoaEVinculo(cliente);
  await cliente.query('UPDATE nucleo.pessoa SET nome = nome WHERE id = $1', [outraFonte.pessoa]);
  await cliente.query('UPDATE nucleo.vinculo SET cargo_descricao = cargo_descricao WHERE id = $1', [
    outraFonte.vinculo,
  ]);
  expect((await verificar(previaInicial.provaFonte)).status).toBe(200);

  await cliente.query("UPDATE nucleo.pessoa SET nome = 'Nome temporário fictício' WHERE id = $1", [pessoaId]);
  await cliente.query("UPDATE nucleo.pessoa SET nome = 'Pessoa de revisão fictícia', revisao_fonte = 1 WHERE id = $1", [
    pessoaId,
  ]);
  expect(
    (
      await cliente.query<{ revisao: string }>(
        'SELECT revisao_fonte::text AS revisao FROM nucleo.pessoa WHERE id = $1',
        [pessoaId],
      )
    ).rows[0].revisao,
  ).toBe('3');
  const pessoaMudou = await verificar(previaInicial.provaFonte);
  expect(pessoaMudou.status, pessoaMudou.corpo).toBe(409);
  expect(pessoaMudou.corpo).toContain('Feche e reabra a prévia');
  const previaPessoaAtual = await abrir();
  expect(previaPessoaAtual.nome).toBe(previaInicial.nome);
  expect(previaPessoaAtual.provaFonte).not.toBe(previaInicial.provaFonte);
  expect((await verificar(previaPessoaAtual.provaFonte)).status).toBe(200);
  return previaPessoaAtual;
}

/** Mudar o vínculo também invalida a prova e a prévia reaberta traz outra. */
async function conferirVinculoAlterado(contexto: Contexto, previaPessoaAtual: Previa): Promise<Previa> {
  const { abrir, cliente, previaInicial, verificar, vinculoId } = contexto;
  await cliente.query("UPDATE nucleo.vinculo SET referencia = 'PNS-B' WHERE id = $1", [vinculoId]);
  await cliente.query("UPDATE nucleo.vinculo SET referencia = 'PNS-A', revisao_fonte = 1 WHERE id = $1", [vinculoId]);
  expect(
    (
      await cliente.query<{ revisao: string }>(
        'SELECT revisao_fonte::text AS revisao FROM nucleo.vinculo WHERE id = $1',
        [vinculoId],
      )
    ).rows[0].revisao,
  ).toBe('3');
  expect((await verificar(previaPessoaAtual.provaFonte)).status).toBe(409);
  const previaVinculoAtual = await abrir();
  expect(previaVinculoAtual.referencia).toBe(previaInicial.referencia);
  expect(previaVinculoAtual.provaFonte).not.toBe(previaPessoaAtual.provaFonte);
  return previaVinculoAtual;
}

/** Salvar o processo muda a revisão do documento e invalida a prova; sem prova, a fonte não é validada. */
async function salvarProcessoEConferirProva(contexto: Contexto, previaVinculoAtual: Previa) {
  const { abrir, autor, rascunho, rota, verificar } = contexto;
  const { portaHttps } = contexto.ambiente;
  const processo = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: `${rota}/processo`,
    corpo: { revisao: rascunho.revisao, processo: '1122/3344', motivo: 'Processo fictício' },
    ...autor,
  });
  expect(processo.status, processo.corpo).toBe(200);
  const comProcesso = rascunhoDofSchema.parse(JSON.parse(processo.corpo));
  expect((await verificar(previaVinculoAtual.provaFonte)).status).toBe(409);
  expect(preconferenciaDofSchema.parse(JSON.parse((await verificar()).corpo)).fontePreviaValidada).toBe(false);
  const previaAtual = await abrir();
  expect(previaAtual.revisao).toBe(comProcesso.revisao);
  return { comProcesso, previaAtual };
}

/** Com a fonte em atualização, 409; depois da escrita, só a prova reaberta vale. */
async function conferirProvaComFonteOcupada(contexto: Contexto, previaAtual: Previa): Promise<Previa> {
  const { abrir, ambiente, pessoaId, verificar } = contexto;
  const bloqueador = await conectarBanco(ambiente, 'migrador');
  let confirmado = false;
  try {
    await bloqueador.query('BEGIN');
    await bloqueador.query('UPDATE nucleo.pessoa SET nome = nome WHERE id = $1', [pessoaId]);
    const ocupada = await verificar(previaAtual.provaFonte);
    expect(ocupada.status, ocupada.corpo).toBe(409);
    expect(ocupada.corpo).toContain('sendo atualizada');
    await bloqueador.query('COMMIT');
    confirmado = true;
  } finally {
    if (!confirmado) await bloqueador.query('ROLLBACK');
    await bloqueador.end();
  }
  expect((await verificar(previaAtual.provaFonte)).status).toBe(409);
  const depoisDaEscrita = await abrir();
  expect((await verificar(depoisDaEscrita.provaFonte)).status).toBe(200);
  return depoisDaEscrita;
}

/** A prova de um documento não vale para outro da mesma fonte. */
async function conferirProvaDeOutroDocumento(contexto: Contexto, depoisDaEscrita: Previa) {
  const { autor, calculo } = contexto;
  const { portaHttps } = contexto.ambiente;
  const segundoCriado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: '/api/v1/documentos',
    corpo: { calculo, admissaoEsperada: '2020-01-01', motivo: 'Segundo documento fictício' },
    ...autor,
  });
  expect(segundoCriado.status, segundoCriado.corpo).toBe(201);
  const segundoDocumento = rascunhoDofSchema.parse(JSON.parse(segundoCriado.corpo));
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: `/api/v1/documentos/${segundoDocumento.id}/preconferencia`,
        cookie: autor.cookie,
        provaFonte: depoisDaEscrita.provaFonte,
      })
    ).status,
  ).toBe(409);
}

/** Encaminhado, o destinatário precisa da própria prova, que valida a fonte. */
async function encaminharEConferirProvaDoDestinatario(contexto: Contexto, revisao: number, depoisDaEscrita: Previa) {
  const { abrir, autor, destinatario, destinatarioId, rota, verificar } = contexto;
  const { portaHttps } = contexto.ambiente;
  const encaminhado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `${rota}/encaminhar`,
    corpo: { revisao: revisao, destinatarioId },
    ...autor,
  });
  expect(encaminhado.status, encaminhado.corpo).toBe(201);
  expect((await verificar(depoisDaEscrita.provaFonte, destinatario.cookie)).status).toBe(409);
  const previaDestinatario = await abrir(destinatario.cookie);
  const consultaDestinatario = await verificar(previaDestinatario.provaFonte, destinatario.cookie);
  expect(consultaDestinatario.status, consultaDestinatario.corpo).toBe(200);
  expect(preconferenciaDofSchema.parse(JSON.parse(consultaDestinatario.corpo)).fontePreviaValidada).toBe(true);
}

/** A auditoria registra a fonte alterada sem CPF nem prova, e nada foi emitido. */
async function conferirAuditoriaDaFonteAlterada(contexto: Contexto) {
  const { cliente, cpf, previaInicial, rascunho } = contexto;
  const auditoria = await cliente.query<{ acao: string; detalhes: unknown }>(
    `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1
        `,
    [rascunho.id],
  );
  expect(auditoria.rows.map((evento) => evento.acao)).toContain('preconferencia_fonte_alterada');
  expect(JSON.stringify(auditoria.rows)).not.toContain(cpf);
  expect(JSON.stringify(auditoria.rows)).not.toContain(previaInicial.provaFonte);
  expect(
    (await cliente.query('SELECT count(*) FROM documentos.emissao WHERE documento_id = $1', [rascunho.id])).rows[0]
      .count,
  ).toBe('0');
}
