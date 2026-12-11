import { preconferenciaDofSchema, rascunhoDofSchema } from '@sisdoc/contratos';
import { randomBytes, randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirConfirmacaoDeInicio } from './confirmacao-inicio';

type Contexto = SaidaDe<typeof conferirConfirmacaoDeInicio>;

export async function conferirFonteDivergenteEProtegida(contexto: Contexto) {
  await conferirInicioComFonteDivergente(contexto);
  await alterarAjustadoEReconfirmar(contexto);
  await encaminharAjustadoConfirmado(contexto);
  await recolherAjustadoEConferirEventos(contexto);
  await conferirCpfInconsistente(contexto);
  await conferirNomeDaMaeProtegido(contexto);
  await conferirMaeAusenteENascimentoInconsistente(contexto);
  return contexto;
}

/** Confirmado, o início não bloqueia; com a admissão divergente na fonte, a confirmação deixa de valer. */
async function conferirInicioComFonteDivergente(contexto: Contexto) {
  const { autor, cliente, idAjustado, vinculoId } = contexto;
  const { portaHttps } = contexto.ambiente;
  const semBloqueioInicio = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${idAjustado}/preconferencia`,
    cookie: autor.cookie,
  });
  expect(semBloqueioInicio.status, semBloqueioInicio.corpo).toBe(200);
  expect(
    preconferenciaDofSchema.parse(JSON.parse(semBloqueioInicio.corpo)).bloqueios.map((item) => item.codigo),
  ).not.toContain('inicio_ajustado_sem_confirmacao');
  await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1981-01-01' WHERE id = $1", [vinculoId]);
  const fonteDivergente = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${idAjustado}`,
    cookie: autor.cookie,
  });
  expect(rascunhoDofSchema.parse(JSON.parse(fonteDivergente.corpo)).inicioAjustadoConfirmado).toBe(false);
  await cliente.query("UPDATE nucleo.vinculo SET data_admissao = '1980-01-01' WHERE id = $1", [vinculoId]);
  const processoAjustado = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: `/api/v1/documentos/${idAjustado}/processo`,
    corpo: { revisao: 2, processo: '1234/5678', motivo: 'Processo fictício' },
    ...autor,
  });
  expect(processoAjustado.status, processoAjustado.corpo).toBe(200);
  expect(rascunhoDofSchema.parse(JSON.parse(processoAjustado.corpo)).inicioAjustadoConfirmado).toBe(true);
}

/** Alterar o cálculo apaga a confirmação e a pré-conferência volta a bloquear até o autor reconfirmar. */
async function alterarAjustadoEReconfirmar(contexto: Contexto) {
  const { anos, autor, calculo, cliente, idAjustado, rotaConfirmarInicio } = contexto;
  const { portaHttps } = contexto.ambiente;
  const alterarAjustado = await requisitarApi(portaHttps, caPem, {
    metodo: 'PATCH',
    rota: `/api/v1/documentos/${idAjustado}`,
    corpo: {
      revisao: 3,
      calculo: {
        ...calculo,
        inicio: '1979-01-01',
        anos: anos.map((item, indice) => (indice === 0 ? { ...item, faltas: 1 } : item)),
      },
      admissaoEsperada: '1980-01-01',
      motivo: 'Correção sintética',
    },
    ...autor,
  });
  expect(alterarAjustado.status, alterarAjustado.corpo).toBe(200);
  expect(rascunhoDofSchema.parse(JSON.parse(alterarAjustado.corpo))).toMatchObject({
    revisao: 4,
    inicioAjustadoConfirmado: false,
  });
  expect(
    (await cliente.query('SELECT confirmacao_inicio_cifrada FROM documentos.documento WHERE id = $1', [idAjustado]))
      .rows[0].confirmacao_inicio_cifrada,
  ).toBeNull();
  const aposEdicao = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${idAjustado}/preconferencia`,
    cookie: autor.cookie,
  });
  expect(preconferenciaDofSchema.parse(JSON.parse(aposEdicao.corpo)).bloqueios.map((item) => item.codigo)).toContain(
    'inicio_ajustado_sem_confirmacao',
  );
  const reconfirmacao = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: rotaConfirmarInicio,
    corpo: { revisao: 4, confirmar: true },
    ...autor,
  });
  expect(reconfirmacao.status, reconfirmacao.corpo).toBe(201);
}

/** O ajustado chega confirmado ao destinatário; ninguém reconfirma enquanto está encaminhado. */
async function encaminharAjustadoConfirmado(contexto: Contexto) {
  const { autor, destinatarioId, idAjustado, primeiro, rotaConfirmarInicio } = contexto;
  const { portaHttps } = contexto.ambiente;
  const ajustadoEncaminhado = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `/api/v1/documentos/${idAjustado}/encaminhar`,
    corpo: { revisao: 5, destinatarioId },
    ...autor,
  });
  expect(ajustadoEncaminhado.status, ajustadoEncaminhado.corpo).toBe(201);
  expect(rascunhoDofSchema.parse(JSON.parse(ajustadoEncaminhado.corpo))).toMatchObject({
    revisao: 6,
    inicioAjustadoConfirmado: true,
  });
  const recebidoAjustado = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `/api/v1/documentos/${idAjustado}`,
    cookie: primeiro.cookie,
  });
  expect(rascunhoDofSchema.parse(JSON.parse(recebidoAjustado.corpo)).inicioAjustadoConfirmado).toBe(true);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: rotaConfirmarInicio,
        corpo: { revisao: 6, confirmar: true },
        ...autor,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'POST',
        rota: rotaConfirmarInicio,
        corpo: { revisao: 6, confirmar: true },
        ...primeiro,
      })
    ).status,
  ).toBe(403);
}

/** Recolhido, o ajustado mantém a confirmação; a auditoria registra a confirmação e a fonte ocupada. */
async function recolherAjustadoEConferirEventos(contexto: Contexto) {
  const { autor, cliente, idAjustado } = contexto;
  const { portaHttps } = contexto.ambiente;
  const ajustadoRecolhido = await requisitarApi(portaHttps, caPem, {
    metodo: 'POST',
    rota: `/api/v1/documentos/${idAjustado}/recolher`,
    corpo: { revisao: 6, motivo: 'Recolhimento fictício' },
    ...autor,
  });
  expect(ajustadoRecolhido.status, ajustadoRecolhido.corpo).toBe(201);
  expect(rascunhoDofSchema.parse(JSON.parse(ajustadoRecolhido.corpo))).toMatchObject({
    revisao: 7,
    inicioAjustadoConfirmado: true,
    encaminhamento: null,
  });
  const eventosInicio = await cliente.query<{ acao: string }>(
    'SELECT acao FROM seguranca.auditoria WHERE entidade_id = $1',
    [idAjustado],
  );
  expect(eventosInicio.rows.map((item) => item.acao)).toEqual(
    expect.arrayContaining(['inicio_ajustado_confirmado', 'confirmacao_inicio_fonte_ocupada']),
  );
}

/** CPF com hash divergente, inválido ou indisponível bloqueia a pré-conferência. */
async function conferirCpfInconsistente(contexto: Contexto) {
  const { cliente, cpf, pessoaId, protetor, verificar } = contexto;
  const cifraCpf = protetor.cifrar(Buffer.from(cpf, 'ascii'), {
    schema: 'nucleo',
    tabela: 'pessoa',
    registroId: pessoaId,
    campo: 'cpf_cifrado',
  });
  try {
    await cliente.query('UPDATE nucleo.pessoa SET cpf_hash = $1 WHERE id = $2', [randomBytes(32), pessoaId]);
    expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('cpf_hash_inconsistente');
    await cliente.query('UPDATE nucleo.pessoa SET cpf_hash = $1, cpf_cifrado = $2 WHERE id = $3', [
      protetor.hashCpf(cpf),
      protetor.cifrar(Buffer.from('00000000000', 'ascii'), {
        schema: 'nucleo',
        tabela: 'pessoa',
        registroId: pessoaId,
        campo: 'cpf_cifrado',
      }),
      pessoaId,
    ]);
    expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('cpf_invalido');
    await cliente.query('UPDATE nucleo.pessoa SET cpf_cifrado = $1 WHERE id = $2', [
      Buffer.from('corrompido'),
      pessoaId,
    ]);
    expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('cpf_indisponivel');
  } finally {
    await cliente.query('UPDATE nucleo.pessoa SET cpf_hash = $1, cpf_cifrado = $2 WHERE id = $3', [
      protetor.hashCpf(cpf),
      cifraCpf,
      pessoaId,
    ]);
  }
}

/** A mãe válida não bloqueia nem aparece no relatório; vazia, de outro registro ou malformada, bloqueia. */
async function conferirNomeDaMaeProtegido(contexto: Contexto) {
  const { cliente, pessoaId, protetor, verificar } = contexto;
  const nomeMaeFicticio = 'Filiação sintética protegida';
  const contextoMae = {
    schema: 'nucleo' as const,
    tabela: 'pessoa',
    registroId: pessoaId,
    campo: 'nome_mae_cifrado',
  };
  const cifrarMae = (valor: Buffer) => protetor.cifrar(valor, contextoMae);
  try {
    await cliente.query('UPDATE nucleo.pessoa SET nome_mae_cifrado = $1 WHERE id = $2', [
      cifrarMae(Buffer.from(nomeMaeFicticio, 'utf8')),
      pessoaId,
    ]);
    const maeValida = await verificar();
    expect(maeValida.bloqueios.map((item) => item.codigo)).not.toContain('nome_mae_indisponivel');
    expect(maeValida.bloqueios.map((item) => item.codigo)).not.toContain('nome_mae_invalido');
    expect(JSON.stringify(maeValida)).not.toContain(nomeMaeFicticio);
    expect(maeValida.bloqueios.find((item) => item.codigo === 'campos_referencia_ausentes')?.mensagem).not.toContain(
      'nome da mãe',
    );
    const casosMae = [
      { valor: Buffer.alloc(0), codigo: 'nome_mae_indisponivel' },
      {
        valor: protetor.cifrar(Buffer.from(nomeMaeFicticio), { ...contextoMae, registroId: randomUUID() }),
        codigo: 'nome_mae_indisponivel',
      },
      { valor: cifrarMae(Buffer.from([0xc3, 0x28])), codigo: 'nome_mae_invalido' },
      { valor: cifrarMae(Buffer.from('   ')), codigo: 'nome_mae_invalido' },
      { valor: cifrarMae(Buffer.from('Nome\u0000fictício')), codigo: 'nome_mae_invalido' },
      { valor: cifrarMae(Buffer.from('a'.repeat(2001))), codigo: 'nome_mae_invalido' },
    ];
    for (const caso of casosMae) {
      await cliente.query('UPDATE nucleo.pessoa SET nome_mae_cifrado = $1 WHERE id = $2', [caso.valor, pessoaId]);
      const relatorio = await verificar();
      expect(relatorio.bloqueios.map((item) => item.codigo)).toContain(caso.codigo);
      expect(relatorio.bloqueios.find((item) => item.codigo === 'campos_referencia_ausentes')?.mensagem).not.toContain(
        'nome da mãe',
      );
      expect(JSON.stringify(relatorio)).not.toContain(nomeMaeFicticio);
    }
  } finally {
    await cliente.query('UPDATE nucleo.pessoa SET nome_mae_cifrado = NULL WHERE id = $1', [pessoaId]);
  }
}

/** Sem mãe, o campo de referência ausente é apontado; nascimento posterior à admissão é inconsistente. */
async function conferirMaeAusenteENascimentoInconsistente(contexto: Contexto) {
  const { cliente, pessoaId, verificar } = contexto;
  expect(
    (await verificar()).bloqueios.find((item) => item.codigo === 'campos_referencia_ausentes')?.mensagem,
  ).toContain('nome da mãe');
  await cliente.query("UPDATE nucleo.pessoa SET data_nascimento = '1990-01-01' WHERE id = $1", [pessoaId]);
  expect((await verificar()).bloqueios.map((item) => item.codigo)).toContain('nascimento_inconsistente');
}
