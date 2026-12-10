import {
  paginaConferidosDofSchema,
  previaConferidaDofSchema,
  resultadoDevolucaoConferidoDofSchema,
  ultimaDevolucaoDofSchema,
} from '@sisdoc/contratos';
import { randomBytes, randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { caPem } from '../constantes';
import type { SaidaDe } from '../contexto';
import { requisitarApi } from '../http';
import type { conferirConferenciaConcorrente } from './conferencia-concorrente';

export async function conferirPreviaConferidaEDevolucao(contexto: SaidaDe<typeof conferirConferenciaConcorrente>) {
  const {
    autor,
    cliente,
    conferido,
    cpf,
    destinatario,
    pedirConferencia,
    pessoaId,
    previa,
    protetor,
    rascunho,
    relatorio,
    relatorioAutorAtual,
    revisao,
    rota,
    sessao,
  } = contexto;
  const { portaHttps } = contexto.ambiente;
  // A prova do autor foi conferida na fase anterior; aqui ela só volta a ser estreitada para o tipo.
  if (!relatorioAutorAtual.provaRelatorio) throw new Error('Prova sintética do autor ausente.');
  const lista = async (usuario: { cookie: string }) => {
    const resposta = await requisitarApi(portaHttps, caPem, {
      metodo: 'GET',
      rota: '/api/v1/documentos/conferidos',
      cookie: usuario.cookie,
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    return paginaConferidosDofSchema.parse(JSON.parse(resposta.corpo)).itens;
  };
  expect((await lista(autor)).some((item) => item.id === rascunho.id)).toBe(true);
  expect((await lista(destinatario)).some((item) => item.id === rascunho.id)).toBe(true);
  expect((await lista(sessao('outro'))).some((item) => item.id === rascunho.id)).toBe(false);
  const rotaDadosPrevia = `${rota}/dados-previa-conferida`;
  const dadosAntesDaAlteracao = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: rotaDadosPrevia,
    cookie: destinatario.cookie,
  });
  expect(dadosAntesDaAlteracao.status, dadosAntesDaAlteracao.corpo).toBe(200);
  expect(previaConferidaDofSchema.parse(JSON.parse(dadosAntesDaAlteracao.corpo)).fonteSelecionadaAlterada).toBe(false);
  await cliente.query("UPDATE nucleo.pessoa SET nome = 'Pessoa atualizada fictícia' WHERE id = $1", [pessoaId]);
  expect((await lista(destinatario)).find((item) => item.id === rascunho.id)?.fonteSelecionadaAlterada).toBe(true);
  const previaConferida = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `${rota}/previa-conferida`,
    cookie: destinatario.cookie,
  });
  expect(previaConferida.status, previaConferida.corpo).toBe(200);
  expect(previaConferida.headers['content-security-policy']).toContain('sandbox');
  expect(previaConferida.headers['cache-control']).toContain('no-store');
  expect(previaConferida.corpo).not.toContain(previa.provaFonte);
  expect(previaConferida.corpo).toContain('A pessoa ou o vínculo mudou após a conferência.');
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: `${rota}/previa-conferida`,
        cookie: sessao('outro').cookie,
      })
    ).status,
  ).toBe(404);
  expect((await requisitarApi(portaHttps, caPem, { metodo: 'GET', rota: rotaDadosPrevia })).status).toBe(401);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: rotaDadosPrevia,
        cookie: sessao('outro').cookie,
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: rotaDadosPrevia,
        cookie: sessao('administrador').cookie,
      })
    ).status,
  ).toBe(200);
  const dadosPrevia = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: rotaDadosPrevia,
    cookie: destinatario.cookie,
  });
  expect(dadosPrevia.status, dadosPrevia.corpo).toBe(200);
  expect(dadosPrevia.headers['cache-control']).toContain('no-store');
  const dadosAtuais = previaConferidaDofSchema.parse(JSON.parse(dadosPrevia.corpo));
  expect(dadosAtuais).toMatchObject({
    documentoId: rascunho.id,
    revisao: conferido.revisao,
    status: 'conferido',
    nome: 'Pessoa atualizada fictícia',
    fonte: { nome: 'Pessoa atualizada fictícia' },
    fonteSelecionadaAlterada: true,
  });
  expect(dadosAtuais.resultado.periodo.linhas).toHaveLength(45);
  expect(
    previaConferidaDofSchema.safeParse({
      ...dadosAtuais,
      fonte: { ...dadosAtuais.fonte, documentoId: randomUUID() },
    }).success,
  ).toBe(false);
  expect(
    previaConferidaDofSchema.safeParse({
      ...dadosAtuais,
      fonte: { ...dadosAtuais.fonte, revisao: dadosAtuais.revisao + 1 },
    }).success,
  ).toBe(false);

  const motivo = 'Ajustar dado fictício <img src=x>';
  const devolver = (usuario: { cookie: string; csrf: string }, revisaoPedido: number, texto = motivo) =>
    requisitarApi(portaHttps, caPem, {
      metodo: 'POST',
      rota: `${rota}/devolver-conferido`,
      corpo: { revisao: revisaoPedido, motivo: texto },
      ...usuario,
    });
  expect((await devolver(autor, conferido.revisao)).status).toBe(403);
  expect((await devolver(sessao('outro'), conferido.revisao)).status).toBe(404);
  expect((await devolver(destinatario, conferido.revisao, ' ')).status).toBe(400);
  expect((await devolver(destinatario, conferido.revisao - 1)).status).toBe(409);
  const devolvido = await devolver(destinatario, conferido.revisao);
  expect(devolvido.status, devolvido.corpo).toBe(201);
  expect(resultadoDevolucaoConferidoDofSchema.parse(JSON.parse(devolvido.corpo))).toMatchObject({
    documentoId: rascunho.id,
    revisao: conferido.revisao + 1,
    status: 'rascunho',
  });
  expect((await devolver(destinatario, conferido.revisao)).status).toBe(404);
  expect((await pedirConferencia(autor, revisao, previa.provaFonte, relatorioAutorAtual.provaRelatorio)).status).toBe(
    409,
  );
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: rotaDadosPrevia,
        cookie: autor.cookie,
      })
    ).status,
  ).toBe(404);
  const ultima = await requisitarApi(portaHttps, caPem, {
    metodo: 'GET',
    rota: `${rota}/ultima-devolucao`,
    cookie: autor.cookie,
  });
  expect(ultima.status, ultima.corpo).toBe(200);
  expect(ultimaDevolucaoDofSchema.parse(JSON.parse(ultima.corpo)).devolucao?.motivo).toBe(motivo);
  // Rascunho devolvido é consultável por outros perfis (decisão 030), inclusive por quem devolveu.
  expect(
    (
      await requisitarApi(portaHttps, caPem, {
        metodo: 'GET',
        rota: `${rota}/ultima-devolucao`,
        cookie: destinatario.cookie,
      })
    ).status,
  ).toBe(200);
  const retorno = await cliente.query<{ id: string; motivo_cifrado: Buffer }>(
    `
          SELECT id, motivo_cifrado FROM documentos.devolucao_conferido_dof WHERE documento_id = $1
        `,
    [rascunho.id],
  );
  expect(retorno.rows).toHaveLength(1);
  expect(retorno.rows[0].motivo_cifrado.includes(Buffer.from(motivo))).toBe(false);
  expect(
    JSON.parse(
      protetor
        .decifrar(retorno.rows[0].motivo_cifrado, {
          schema: 'documentos',
          tabela: 'devolucao_conferido_dof',
          registroId: retorno.rows[0].id,
          campo: 'motivo_cifrado',
        })
        .toString('utf8'),
    ),
  ).toBe(motivo);
  await expect(
    cliente.query('DELETE FROM documentos.devolucao_conferido_dof WHERE id = $1', [retorno.rows[0].id]),
  ).rejects.toMatchObject({ code: '55000' });
  await expect(
    cliente.query('UPDATE documentos.devolucao_conferido_dof SET motivo_cifrado = $2 WHERE id = $1', [
      retorno.rows[0].id,
      randomBytes(48),
    ]),
  ).rejects.toMatchObject({ code: '55000' });
  await expect(cliente.query('TRUNCATE documentos.devolucao_conferido_dof')).rejects.toMatchObject({
    code: '55000',
  });
  const auditoria = await cliente.query<{ acao: string; detalhes: unknown }>(
    `
          SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1
        `,
    [rascunho.id],
  );
  expect(auditoria.rows.map((evento) => evento.acao)).toEqual(
    expect.arrayContaining([
      'dof_conferida',
      'dof_conferida_devolvida',
      'conferencia_dof_relatorio_alterado',
      'conferencia_dof_fonte_alterada',
      'conferencia_dof_fonte_ocupada',
      'conferencia_dof_com_pendencias',
    ]),
  );
  const detalhes = JSON.stringify(auditoria.rows);
  for (const dado of [cpf, motivo, previa.provaFonte, relatorio.provaRelatorio]) expect(detalhes).not.toContain(dado);
  expect(
    (await cliente.query('SELECT count(*) FROM documentos.emissao WHERE documento_id = $1', [rascunho.id])).rows[0]
      .count,
  ).toBe('0');
}
