// DTCs: encaminhamento a um coordenador, retirada, devolução do encaminhamento e emissão pelo destinatário ou pelo
// autor. A suíte começa com as aprovações da DOF e das três DTCs.
import { randomUUID } from 'node:crypto';
import {
  documentoDtcSchema,
  listaDocumentosSchema,
  notificacoesDeclaracoesSchema,
  situacaoEmissaoSchema,
} from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { conteudoEditavelDtc } from './apoio/corpo-dtc';
import { usarSuiteDtc } from './apoio/suite-dtc';

describe('DTC IPAM, Comissionado e INSS de ponta a ponta', () => {
  const { banco, requisitar, sessao, idUsuario, criarDtc, previa, conferir, emitirDtc, auditorias } = usarSuiteDtc({
    aprovacoes: true,
  });

  it('encaminha a DTC a um coordenador, que confere, devolve ou emite; o autor retira; o admin é recusado', async () => {
    const criado = await criarDtc('DTC_COMISSIONADO', 'Pessoa DTC Encaminhada Fictícia', 1, 'analista');
    const rota = (acao: string) => `dtc/${criado.id}/${acao}`;
    const atual = async (quem = 'analista') => {
      const resposta = await requisitar({ metodo: 'GET', rota: `dtc/${criado.id}`, sessao: sessao(quem) });
      expect(resposta.status, resposta.corpo).toBe(200);
      return documentoDtcSchema.parse(JSON.parse(resposta.corpo));
    };
    const encaminharPara = (quem: string, destinatario: string, revisao: number) =>
      requisitar({
        metodo: 'POST',
        rota: rota('encaminhar'),
        sessao: sessao(quem),
        corpo: { revisao, destinatarioId: idUsuario(destinatario) },
      });
    const encaminhados = async (quem: string) => {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: 'documentos/encaminhados?limite=50',
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      return (JSON.parse(resposta.corpo) as { itens: Array<{ id: string; tipo: string }> }).itens;
    };
    const filas = async (quem: string) =>
      notificacoesDeclaracoesSchema.parse(
        JSON.parse(
          (
            await requisitar({
              metodo: 'GET',
              rota: 'notificacoes/declaracoes',
              sessao: sessao(quem),
            })
          ).corpo,
        ),
      );
    const listaDtc = async (quem: string, aba: string) => {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: `documentos/lista?grupo=DTC&aba=${aba}`,
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      return listaDocumentosSchema.parse(JSON.parse(resposta.corpo));
    };
    expect(criado.encaminhamento).toBeNull();
    const antes = (await filas('coordenador')).encaminhados;

    // Só o autor encaminha; o destinatário é um coordenador ativo diferente do autor; o admin é recusado pela matriz.
    expect((await encaminharPara('admin', 'coordenador', criado.revisao)).status).toBe(403);
    expect((await encaminharPara('analista2', 'coordenador', criado.revisao)).status).toBe(404);
    expect((await encaminharPara('coordenador2', 'coordenador', criado.revisao)).status).toBe(404);
    for (const destinatario of ['analista2', 'admin']) {
      const invalido = await encaminharPara('analista', destinatario, criado.revisao);
      expect(invalido.status, invalido.corpo).toBe(400);
    }
    expect((await encaminharPara('analista', 'coordenador', criado.revisao + 5)).status).toBe(409);
    const enviado = await encaminharPara('analista', 'coordenador', criado.revisao);
    expect(enviado.status, enviado.corpo).toBe(200);
    const encaminhado = documentoDtcSchema.parse(JSON.parse(enviado.corpo));
    expect(encaminhado.revisao).toBe(criado.revisao + 1);
    expect(encaminhado.encaminhamento).toMatchObject({
      destinatarioId: idUsuario('coordenador'),
      destinatarioNome: 'Operador sintético coordenador',
      destinatarioDisponivel: true,
    });
    const auditoria = await banco().query<{ detalhes: { destinatarioId?: string } }>(
      "SELECT detalhes FROM seguranca.auditoria WHERE acao = 'dtc_encaminhada' AND entidade_id = $1",
      [criado.id],
    );
    expect(auditoria.rows.map((linha) => linha.detalhes.destinatarioId)).toEqual([idUsuario('coordenador')]);
    // Um encaminhamento ativo por documento.
    const repetido = await encaminharPara('analista', 'coordenador2', encaminhado.revisao);
    expect(repetido.status, repetido.corpo).toBe(409);

    // Listas e contadores incluem a DTC encaminhada (contracts/dtc-encaminhamento-e-devolucao.md §4).
    expect((await encaminhados('coordenador')).find((item) => item.id === criado.id)).toMatchObject({
      tipo: 'DTC_COMISSIONADO',
    });
    expect((await encaminhados('coordenador2')).map((item) => item.id)).not.toContain(criado.id);
    expect((await filas('coordenador')).encaminhados).toBe(antes + 1);
    const doDestinatario = (await listaDtc('coordenador', 'encaminhadas')).itens.find((item) => item.id === criado.id);
    expect(doDestinatario?.acoes).toEqual({
      editar: false,
      conferir: true,
      devolver: true,
      emitir: true,
      retirarEncaminhamento: false,
    });
    expect(doDestinatario?.somenteLeitura).toBe(true);
    const doAutor = await listaDtc('analista', 'encaminhadas');
    expect(doAutor.contagens.encaminhadas).toBeGreaterThan(0);
    expect(doAutor.itens.find((item) => item.id === criado.id)?.acoes).toEqual({
      editar: false,
      conferir: false,
      devolver: false,
      emitir: false,
      retirarEncaminhamento: true,
    });
    expect((await listaDtc('coordenador2', 'encaminhadas')).itens.map((item) => item.id)).not.toContain(criado.id);

    // Edição e emissão pelo autor ficam bloqueadas até a retirada.
    const conteudo = conteudoEditavelDtc(
      'DTC_COMISSIONADO',
      {
        pessoaId: criado.pessoaId,
        vinculoId: criado.vinculoId,
      },
      1,
    );
    const editado = await requisitar({
      metodo: 'PATCH',
      rota: `dtc/${criado.id}`,
      sessao: sessao('analista'),
      corpo: { ...conteudo, processo: '4321/8765', revisao: encaminhado.revisao, motivo: 'Alteração sintética' },
    });
    expect(editado.status, editado.corpo).toBe(409);
    expect(JSON.parse(editado.corpo).detail).toBe('Documento encaminhado: retire o encaminhamento para alterar.');
    const dados = await previa(criado.id, 'analista');
    const emitirDireto = (quem: string) =>
      requisitar({
        metodo: 'POST',
        rota: rota('emitir'),
        sessao: sessao(quem),
        chave: randomUUID(),
        corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, revisaoConfirmada: true },
      });
    const doProprio = await emitirDireto('analista');
    expect(doProprio.status, doProprio.corpo).toBe(409);
    expect(JSON.parse(doProprio.corpo).detail).toBe('Retire o encaminhamento antes de emitir.');
    // Outro coordenador não confere nem emite a DTC encaminhada a um colega.
    expect((await emitirDireto('coordenador2')).status).toBe(404);
    const conferirOutro = await requisitar({
      metodo: 'POST',
      rota: rota('conferir'),
      sessao: sessao('coordenador2'),
      corpo: { revisao: dados.documento.revisao, provaFonte: dados.fonte.provaFonte, confirmar: true },
    });
    expect(conferirOutro.status, conferirOutro.corpo).toBe(404);

    // Retirada: só o autor ou quem encaminhou, com motivo; o destinatário usa a devolução.
    const recolher = (quem: string, revisao: number) =>
      requisitar({
        metodo: 'POST',
        rota: rota('recolher'),
        sessao: sessao(quem),
        corpo: { revisao, motivo: 'Retirada sintética' },
      });
    expect((await recolher('admin', encaminhado.revisao)).status).toBe(403);
    expect((await recolher('coordenador', encaminhado.revisao)).status).toBe(404);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: rota('recolher'),
          sessao: sessao('analista'),
          corpo: { revisao: encaminhado.revisao },
        })
      ).status,
    ).toBe(400);
    const retirado = await recolher('analista', encaminhado.revisao);
    expect(retirado.status, retirado.corpo).toBe(200);
    const semEncaminhamento = documentoDtcSchema.parse(JSON.parse(retirado.corpo));
    expect(semEncaminhamento.encaminhamento).toBeNull();
    expect(await auditorias('dtc_encaminhamento_recolhido', criado.id)).toBe(1);
    expect((await encaminhados('coordenador')).map((item) => item.id)).not.toContain(criado.id);

    // Devolução do encaminhamento: só o destinatário (receber_encaminhamento), com motivo.
    const reenviado = documentoDtcSchema.parse(
      JSON.parse((await encaminharPara('analista', 'coordenador', semEncaminhamento.revisao)).corpo),
    );
    const devolver = (quem: string) =>
      requisitar({
        metodo: 'POST',
        rota: rota('devolver-encaminhamento'),
        sessao: sessao(quem),
        corpo: { revisao: reenviado.revisao, motivo: 'Devolução sintética do encaminhamento' },
      });
    expect((await devolver('admin')).status).toBe(403);
    expect((await devolver('analista')).status).toBe(403);
    expect((await devolver('coordenador2')).status).toBe(404);
    const devolvido = await devolver('coordenador');
    expect(devolvido.status, devolvido.corpo).toBe(200);
    expect(documentoDtcSchema.parse(JSON.parse(devolvido.corpo)).encaminhamento).toBeNull();
    expect(await auditorias('dtc_encaminhamento_devolvido', criado.id)).toBe(1);
    expect((await listaDtc('analista', 'devolvidas')).itens.map((item) => item.id)).toContain(criado.id);

    // O destinatário confere e emite: a emissão mostra "Conferida por" o coordenador.
    const terceira = documentoDtcSchema.parse(
      JSON.parse((await encaminharPara('analista', 'coordenador', (await atual()).revisao)).corpo),
    );
    expect(terceira.encaminhamento?.destinatarioId).toBe(idUsuario('coordenador'));
    await conferir(criado.id, 'coordenador');
    const emitida = await emitirDtc(criado.id, 'coordenador');
    expect(emitida.status, emitida.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(emitida.corpo))).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético coordenador',
      conferencia: 'coordenador',
      conferidoPorNome: 'Operador sintético coordenador',
    });

    // O destinatário também emite direto a DTC encaminhada a ele (P5).
    const outra = await criarDtc('DTC_IPAM', 'Pessoa DTC Encaminhada Direta Fictícia', 1, 'analista');
    const paraEmitir = documentoDtcSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'POST',
            rota: `dtc/${outra.id}/encaminhar`,
            sessao: sessao('analista'),
            corpo: { revisao: outra.revisao, destinatarioId: idUsuario('coordenador') },
          })
        ).corpo,
      ),
    );
    const dadosOutra = await previa(outra.id, 'coordenador');
    expect(dadosOutra.documento.revisao).toBe(paraEmitir.revisao);
    const direta = await requisitar({
      metodo: 'POST',
      rota: `dtc/${outra.id}/emitir`,
      sessao: sessao('coordenador'),
      chave: randomUUID(),
      corpo: {
        revisao: dadosOutra.documento.revisao,
        provaFonte: dadosOutra.fonte.provaFonte,
        revisaoConfirmada: true,
      },
    });
    expect(direta.status, direta.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(direta.corpo))).toMatchObject({
      conferencia: 'coordenador',
      conferidoPorNome: 'Operador sintético coordenador',
    });
  });

  it('o autor também emite a DTC encaminhada depois da conferência do destinatário, como na DOF (decisão de 29/11)', async () => {
    const criado = await criarDtc('DTC_INSS', 'Pessoa DTC Autor Emite Fictícia', 1, 'analista');
    const enviado = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: criado.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(enviado.status, enviado.corpo).toBe(200);
    await conferir(criado.id, 'coordenador');
    // Conferida com o encaminhamento aberto: autor e destinatário emitem; outro coordenador não encontra.
    const conferidas = await requisitar({
      metodo: 'GET',
      rota: 'documentos/lista?grupo=DTC&aba=conferidas',
      sessao: sessao('analista'),
    });
    expect(conferidas.status, conferidas.corpo).toBe(200);
    expect(
      listaDocumentosSchema.parse(JSON.parse(conferidas.corpo)).itens.find((item) => item.id === criado.id)?.acoes,
    ).toMatchObject({ emitir: true, devolver: false });
    expect((await emitirDtc(criado.id, 'coordenador2')).status).toBe(404);
    const emitida = await emitirDtc(criado.id, 'analista');
    expect(emitida.status, emitida.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(emitida.corpo))).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético analista',
      conferencia: 'coordenador',
      conferidoPorNome: 'Operador sintético coordenador',
    });
  });
});
