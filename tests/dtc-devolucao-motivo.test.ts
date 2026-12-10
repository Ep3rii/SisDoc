// DTCs (fatia 5; contracts/dtc-encaminhamento-e-devolucao.md §1): o motivo da última devolução só aos participantes,
// com auditoria de cada leitura. A suíte começa com as aprovações da DOF e das três DTCs.
import { randomUUID } from 'node:crypto';
import { documentoDtcSchema, listaDocumentosSchema, resultadoTransicaoDtcSchema } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { usarSuiteDtc } from './apoio/suite-dtc';

describe('DTC IPAM, Comissionado e INSS de ponta a ponta', () => {
  const { banco, requisitar, sessao, idUsuario, criarDtc, previa, conferir, auditorias } = usarSuiteDtc({
    aprovacoes: true,
  });

  // Fatia 5 (T092; contracts/dtc-encaminhamento-e-devolucao.md §1; FR-021; US4 cena 4).
  it('mostra o motivo da última devolução da DTC só aos participantes, com auditoria de cada leitura', async () => {
    const criado = await criarDtc('DTC_IPAM', 'Pessoa DTC Motivo Devolução Fictícia', 1, 'analista');
    const rota = `dtc/${criado.id}/ultima-devolucao`;
    const ler = (quem: string, destino = rota) => requisitar({ metodo: 'GET', rota: destino, sessao: sessao(quem) });
    const leituras = () => auditorias('devolucao_dtc_consultada', criado.id);

    const semDevolucao = await ler('analista');
    expect(semDevolucao.status, semDevolucao.corpo).toBe(200);
    expect(JSON.parse(semDevolucao.corpo)).toEqual({
      documentoId: criado.id,
      revisao: criado.revisao,
      devolucao: null,
    });
    expect(semDevolucao.headers['cache-control']).toContain('no-store');
    expect(await leituras()).toBe(1);

    // Devolução da DTC conferida pelo coordenador (origem "conferida").
    const motivoConferida = 'Ajuste fictício: rever o período de 1981.';
    const conferida = await conferir(criado.id, 'coordenador');
    const devolvida = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/devolver`,
      sessao: sessao('coordenador'),
      corpo: { revisao: conferida.revisao, motivo: motivoConferida },
    });
    expect(devolvida.status, devolvida.corpo).toBe(200);
    const revisaoDevolvida = resultadoTransicaoDtcSchema.parse(JSON.parse(devolvida.corpo)).revisao;
    for (const quem of ['analista', 'coordenador']) {
      const resposta = await ler(quem);
      expect(resposta.status, `${quem}: ${resposta.corpo}`).toBe(200);
      const corpo = JSON.parse(resposta.corpo) as {
        documentoId: string;
        revisao: number;
        devolucao: Record<string, unknown> | null;
      };
      expect(corpo).toMatchObject({ documentoId: criado.id, revisao: revisaoDevolvida });
      expect(corpo.devolucao).toEqual({
        devolvidoPorNome: 'Operador sintético coordenador',
        devolvidoEm: expect.any(String),
        origem: 'conferida',
        motivo: motivoConferida,
      });
      expect(new Date(String(corpo.devolucao?.devolvidoEm)).toISOString()).toBe(corpo.devolucao?.devolvidoEm);
    }
    expect(await leituras()).toBe(3);

    // Quem vê o documento mas não participa: 403 com a frase do contrato; o admin não é participante (P4).
    for (const quem of ['analista2', 'coordenador2', 'admin']) {
      expect((await requisitar({ metodo: 'GET', rota: `dtc/${criado.id}`, sessao: sessao(quem) })).status, quem).toBe(
        200,
      );
      const recusada = await ler(quem);
      expect(recusada.status, `${quem}: ${recusada.corpo}`).toBe(403);
      expect(JSON.parse(recusada.corpo).detail).toBe('Só quem participa do documento vê o motivo da devolução.');
      expect(recusada.corpo).not.toContain(motivoConferida);
    }
    expect(await leituras()).toBe(3);

    // Fora do escopo: inexistente e DTC conferida de outro autor, que o outro analista não vê (404).
    const inexistente = await ler('analista', `dtc/${randomUUID()}/ultima-devolucao`);
    expect(inexistente.status, inexistente.corpo).toBe(404);
    expect((await ler('analista', 'dtc/invalido/ultima-devolucao')).status).toBe(400);
    expect((await requisitar({ metodo: 'GET', rota })).status).toBe(401);
    const alheia = await criarDtc('DTC_IPAM', 'Pessoa DTC Conferida Alheia Fictícia', 1, 'analista');
    await conferir(alheia.id, 'coordenador');
    expect((await ler('analista2', `dtc/${alheia.id}/ultima-devolucao`)).status).toBe(404);

    // Devolução do encaminhamento pelo destinatário (origem "encaminhada"): passa a ser a última.
    const motivoEncaminhada = 'Ajuste fictício do encaminhamento: anexar a certidão.';
    const encaminhada = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: revisaoDevolvida, destinatarioId: idUsuario('coordenador2') },
    });
    expect(encaminhada.status, encaminhada.corpo).toBe(200);
    const revisaoEncaminhada = documentoDtcSchema.parse(JSON.parse(encaminhada.corpo)).revisao;
    const devolvidaEncaminhamento = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/devolver-encaminhamento`,
      sessao: sessao('coordenador2'),
      corpo: { revisao: revisaoEncaminhada, motivo: motivoEncaminhada },
    });
    expect(devolvidaEncaminhamento.status, devolvidaEncaminhamento.corpo).toBe(200);
    // O destinatário que devolveu passa a participar; o coordenador da primeira devolução continua participante.
    for (const quem of ['analista', 'coordenador2', 'coordenador']) {
      const resposta = await ler(quem);
      expect(resposta.status, `${quem}: ${resposta.corpo}`).toBe(200);
      expect(JSON.parse(resposta.corpo).devolucao).toMatchObject({
        devolvidoPorNome: 'Operador sintético coordenador2',
        origem: 'encaminhada',
        motivo: motivoEncaminhada,
      });
    }
    expect((await ler('analista2')).status).toBe(403);

    // A lista não decifra o motivo: a aba Devolvidas traz só quem e quando.
    const lista = await requisitar({
      metodo: 'GET',
      rota: 'documentos/lista?grupo=DTC&aba=devolvidas',
      sessao: sessao('analista'),
    });
    expect(lista.status, lista.corpo).toBe(200);
    const itemLista = listaDocumentosSchema.parse(JSON.parse(lista.corpo)).itens.find((item) => item.id === criado.id);
    expect(itemLista?.devolucao).toEqual({
      devolvidoPorNome: 'Operador sintético coordenador2',
      devolvidoEm: expect.any(String),
    });
    expect(lista.corpo).not.toContain(motivoEncaminhada);
    expect(lista.corpo).not.toContain(motivoConferida);
    // GET /dtc traz os mesmos campos por item (contracts/listas-documentos.md §2), sem o motivo.
    const paginaDtc = await requisitar({ metodo: 'GET', rota: 'dtc?estado=rascunho', sessao: sessao('analista') });
    expect(paginaDtc.status, paginaDtc.corpo).toBe(200);
    const itemDtc = (JSON.parse(paginaDtc.corpo) as { itens: Array<Record<string, unknown>> }).itens.find(
      (item) => item.id === criado.id,
    );
    expect(itemDtc).toMatchObject({
      devolucao: { devolvidoPorNome: 'Operador sintético coordenador2' },
      encaminhamento: null,
      conferencia: null,
    });
    expect(itemDtc && 'emissao' in itemDtc).toBe(true);
    expect(paginaDtc.corpo).not.toContain(motivoEncaminhada);

    // Motivo corrompido: 409 com conflito auditado, sem expor o texto.
    const reencaminhada = await requisitar({
      metodo: 'POST',
      rota: `dtc/${criado.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: {
        revisao: (await previa(criado.id, 'analista')).documento.revisao,
        destinatarioId: idUsuario('coordenador'),
      },
    });
    expect(reencaminhada.status, reencaminhada.corpo).toBe(200);
    await banco().query('BEGIN');
    try {
      await banco().query(
        `
        UPDATE documentos.encaminhamento_dof SET recolhido_por = $1, recolhido_em = now(), motivo_cifrado = $2
        WHERE documento_id = $3 AND recolhido_em IS NULL
      `,
        [idUsuario('coordenador'), Buffer.from('cifra sintética inválida'), criado.id],
      );
      await banco().query('UPDATE documentos.documento SET revisao = revisao + 1 WHERE id = $1', [criado.id]);
      await banco().query('COMMIT');
    } catch (erro) {
      await banco().query('ROLLBACK');
      throw erro;
    }
    const corrompida = await ler('analista');
    expect(corrompida.status, corrompida.corpo).toBe(409);
    expect(JSON.parse(corrompida.corpo).detail).toBe('Não foi possível ler o motivo registrado.');
    expect(await auditorias('devolucao_motivo_invalido', criado.id)).toBe(1);

    // Cada leitura gravou uma linha com a pessoa do documento e o documento como entidade, sem o motivo.
    const linhas = await banco().query<{ pessoa_id: string; entidade: string }>(
      `
      SELECT pessoa_id, entidade FROM seguranca.auditoria WHERE acao = 'devolucao_dtc_consultada' AND entidade_id = $1
    `,
      [criado.id],
    );
    expect(linhas.rows).toHaveLength(6);
    expect(linhas.rows.every((linha) => linha.pessoa_id === criado.pessoaId && linha.entidade === 'documento')).toBe(
      true,
    );
    const todas = await banco().query('SELECT acao, detalhes FROM seguranca.auditoria WHERE entidade_id = $1', [
      criado.id,
    ]);
    expect(JSON.stringify(todas.rows)).not.toContain(motivoConferida);
    expect(JSON.stringify(todas.rows)).not.toContain(motivoEncaminhada);
  });
});
