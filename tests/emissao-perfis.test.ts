// Emissão da DOF, perfis: o admin só consulta e cancela, e nunca é destinatário de encaminhamento. A suíte já
// começa com a aprovação da DOF, como na cadeia de numeração (tests/emissao-numeracao.test.ts).
import { randomUUID } from 'node:crypto';
import {
  listaDocumentosSchema,
  previaConferidaDofSchema,
  rascunhoDofSchema,
  situacaoEmissaoSchema,
} from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { usarSuiteEmissao } from './apoio/suite-emissao';

describe('emissão da DOF em recursos descartáveis', () => {
  const suite = usarSuiteEmissao({ aprovacaoDof: true });
  const { banco, requisitar, sessao, idUsuario, prepararRascunho, encaminhar, prepararConferida, emitir, auditorias } =
    suite;

  it('admin não edita, não confere nem emite DOF de outro autor (403), mas consulta e cancela', async () => {
    // Fatia 2 (D1, FR-015a): o admin só consulta documentos; toda escrita de documento recebe 403 pela matriz.
    const rascunho = await prepararRascunho('Pessoa Acesso Admin Fictícia', 'analista2');
    const rota = `documentos/${rascunho.documentoId}`;
    const recusas: Array<{ metodo: 'POST' | 'PATCH' | 'GET'; rota: string; corpo?: unknown; chave?: string }> = [
      { metodo: 'PATCH', rota, corpo: { revisao: rascunho.revisao, motivo: 'Edição administrativa fictícia' } },
      {
        metodo: 'PATCH',
        rota: `${rota}/blocos`,
        corpo: { revisao: rascunho.revisao, blocos: [], motivo: 'Blocos administrativos fictícios' },
      },
      {
        metodo: 'PATCH',
        rota: `${rota}/processo`,
        corpo: { revisao: rascunho.revisao, processo: '9999/9999', motivo: 'Processo administrativo' },
      },
      { metodo: 'POST', rota: `${rota}/confirmar-inicio`, corpo: { revisao: rascunho.revisao, confirmar: true } },
      {
        metodo: 'POST',
        rota: `${rota}/encaminhar`,
        corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador') },
      },
      {
        metodo: 'POST',
        rota: `${rota}/conferir`,
        corpo: {
          revisao: rascunho.revisao,
          provaFonte: 'a'.repeat(64),
          provaRelatorio: 'b'.repeat(64),
          confirmar: true,
        },
      },
      { metodo: 'GET', rota: `${rota}/preconferencia` },
      {
        metodo: 'POST',
        rota: `${rota}/emitir`,
        chave: randomUUID(),
        corpo: {
          revisao: rascunho.revisao,
          provaFonte: 'a'.repeat(64),
          provaRelatorio: 'b'.repeat(64),
          revisaoConfirmada: true,
        },
      },
    ];
    for (const recusa of recusas) {
      const resposta = await requisitar({ ...recusa, sessao: sessao('admin') });
      expect(resposta.status, `${recusa.metodo} ${recusa.rota}: ${resposta.corpo}`).toBe(403);
    }
    // Ao lado de cada recusa, a consulta do admin continua (plan.md "Riscos").
    const leitura = await requisitar({ metodo: 'GET', rota, sessao: sessao('admin') });
    expect(leitura.status, leitura.corpo).toBe(200);
    expect(rascunhoDofSchema.parse(JSON.parse(leitura.corpo)).revisao).toBe(rascunho.revisao);
    expect((await requisitar({ metodo: 'GET', rota: `${rota}/dados-previa`, sessao: sessao('admin') })).status).toBe(
      200,
    );
    const intacto = await banco().query<{ revisao: number; status: string; conferido_por: string | null }>(
      'SELECT revisao, status, conferido_por FROM documentos.documento WHERE id = $1',
      [rascunho.documentoId],
    );
    expect(intacto.rows[0]).toEqual({ revisao: rascunho.revisao, status: 'rascunho', conferido_por: null });

    const encaminhada = await prepararConferida('Pessoa Devolução Admin Fictícia', 'analista2');
    for (const recusa of [
      {
        rota: `documentos/${encaminhada.documentoId}/devolver-conferido`,
        corpo: { revisao: encaminhada.revisao, motivo: 'Devolução administrativa fictícia' },
      },
      {
        rota: `documentos/${encaminhada.documentoId}/emitir`,
        corpo: { revisao: encaminhada.revisao, provaFonte: encaminhada.provaFonte },
        chave: randomUUID(),
      },
    ]) {
      const resposta = await requisitar({ metodo: 'POST', ...recusa, sessao: sessao('admin') });
      expect(resposta.status, `${recusa.rota}: ${resposta.corpo}`).toBe(403);
    }
    const semCsrf = await requisitar({
      metodo: 'POST',
      rota: `documentos/${encaminhada.documentoId}/emitir`,
      cookie: sessao('admin').cookie,
      chave: randomUUID(),
      corpo: { revisao: encaminhada.revisao, provaFonte: encaminhada.provaFonte },
    });
    expect(semCsrf.status).toBe(403);
    // A DOF conferida continua legível ao admin (consulta), sem que ele possa emiti-la ou devolvê-la.
    const conferidaLida = await requisitar({
      metodo: 'GET',
      rota: `documentos/${encaminhada.documentoId}/dados-previa-conferida`,
      sessao: sessao('admin'),
    });
    expect(conferidaLida.status, conferidaLida.corpo).toBe(200);
    expect(previaConferidaDofSchema.parse(JSON.parse(conferidaLida.corpo)).revisao).toBe(encaminhada.revisao);
    expect(await auditorias('dof_emitida', encaminhada.documentoId)).toBe(0);

    // O coordenador destinatário emite; o admin cancela a emissão (sem mudança) e o snapshot fica preservado.
    const resposta = await emitir(encaminhada, randomUUID(), 'coordenador');
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    const snapshot = await banco().query<{ snapshot_cifrado: Buffer; emitido_por: string }>(
      'SELECT snapshot_cifrado, emitido_por FROM documentos.emissao WHERE id = $1',
      [emitida.emissaoId],
    );
    expect(snapshot.rows[0].emitido_por).toBe(idUsuario('coordenador'));
    const situacaoAdmin = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emitida.emissaoId}`,
      sessao: sessao('admin'),
    });
    expect(situacaoAdmin.status, situacaoAdmin.corpo).toBe(200);
    const copiarComoAdmin = await requisitar({
      metodo: 'POST',
      rota: `documentos/${encaminhada.documentoId}/copia`,
      sessao: sessao('admin'),
      corpo: { confirmar: true },
    });
    expect(copiarComoAdmin.status, copiarComoAdmin.corpo).toBe(403);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: 'documentos',
          sessao: sessao('admin'),
          corpo: {},
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: 'dtc',
          sessao: sessao('admin'),
          corpo: {},
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await requisitar({
          metodo: 'POST',
          rota: `dtc/${encaminhada.documentoId}/copia`,
          sessao: sessao('admin'),
          corpo: { confirmar: true },
        })
      ).status,
    ).toBe(403);
    const cancelada = await requisitar({
      metodo: 'POST',
      rota: `documentos/${encaminhada.documentoId}/cancelar`,
      sessao: sessao('admin'),
      corpo: { motivo: 'Cancelamento administrativo fictício', confirmar: true },
    });
    expect(cancelada.status, cancelada.corpo).toBe(200);
    const preservado = await banco().query<{ snapshot_cifrado: Buffer }>(
      'SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1',
      [emitida.emissaoId],
    );
    expect(preservado.rows[0].snapshot_cifrado).toEqual(snapshot.rows[0].snapshot_cifrado);
    expect(await auditorias('dof_emitida', encaminhada.documentoId)).toBe(1);

    // Encaminhada aberta: o admin não devolve nem recolhe, e não lista a fila de encaminhados (403).
    const aberta = await prepararRascunho('Pessoa Encaminhada Admin Fictícia', 'analista2');
    const revisaoAberta = await encaminhar(aberta.documentoId, aberta.revisao, 'analista2', 'coordenador2');
    for (const destino of ['devolver', 'recolher']) {
      const recusa = await requisitar({
        metodo: 'POST',
        rota: `documentos/${aberta.documentoId}/${destino}`,
        sessao: sessao('admin'),
        corpo: { revisao: revisaoAberta, motivo: 'Tentativa administrativa fictícia' },
      });
      expect(recusa.status, `${destino}: ${recusa.corpo}`).toBe(403);
    }
    const lidaAberta = await requisitar({
      metodo: 'GET',
      rota: `documentos/${aberta.documentoId}`,
      sessao: sessao('admin'),
    });
    expect(lidaAberta.status, lidaAberta.corpo).toBe(200);
    expect(rascunhoDofSchema.parse(JSON.parse(lidaAberta.corpo)).encaminhamento?.destinatarioId).toBe(
      idUsuario('coordenador2'),
    );
  });

  it('não oferece admin como destinatário nem aceita envio direto, mas mantém sua consulta global', async () => {
    const alvo = await prepararConferida('Pessoa Encaminhamento Coordenador Fictícia', 'analista2');
    // Fatia 2: quem devolve a DOF conferida é o coordenador destinatário, não o admin.
    const devolvida = await requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/devolver-conferido`,
      sessao: sessao('coordenador'),
      corpo: { revisao: alvo.revisao, motivo: 'Reabrir para teste de destinatário fictício' },
    });
    expect(devolvida.status, devolvida.corpo).toBe(201);
    const aberta = await requisitar({ metodo: 'GET', rota: `documentos/${alvo.documentoId}`, sessao: sessao('admin') });
    expect(aberta.status, aberta.corpo).toBe(200);
    const rascunho = rascunhoDofSchema.parse(JSON.parse(aberta.corpo));
    const proprioCoordenador = await prepararConferida(
      'Pessoa Autor Coordenador Fictícia',
      'coordenador2',
      'coordenador2',
    );
    const reaberta = await requisitar({
      metodo: 'POST',
      rota: `documentos/${proprioCoordenador.documentoId}/devolver-conferido`,
      sessao: sessao('coordenador2'),
      corpo: { revisao: proprioCoordenador.revisao, motivo: 'Reabrir autoria coordenador para teste' },
    });
    expect(reaberta.status).toBe(201);
    const detalheCoordenador = await requisitar({
      metodo: 'GET',
      rota: `documentos/${proprioCoordenador.documentoId}`,
      sessao: sessao('coordenador2'),
    });
    const rascunhoCoordenador = rascunhoDofSchema.parse(JSON.parse(detalheCoordenador.corpo));
    for (const remetente of ['analista2', 'coordenador2']) {
      const lista = await requisitar({
        metodo: 'GET',
        rota: 'documentos/coordenadores?limite=50',
        sessao: sessao(remetente),
      });
      expect(lista.status).toBe(200);
      const itens = JSON.parse(lista.corpo).itens as Array<{ id: string }>;
      expect(itens.some((item) => item.id === idUsuario('admin'))).toBe(false);
      expect(itens.some((item) => item.id === idUsuario('coordenador'))).toBe(true);
      const envio = await requisitar({
        metodo: 'POST',
        rota: `documentos/${remetente === 'analista2' ? rascunho.id : rascunhoCoordenador.id}/encaminhar`,
        sessao: sessao(remetente),
        corpo: {
          revisao: remetente === 'analista2' ? rascunho.revisao : rascunhoCoordenador.revisao,
          destinatarioId: idUsuario('admin'),
        },
      });
      expect(envio.status, envio.corpo).toBe(400);
    }
    expect(
      (await requisitar({ metodo: 'GET', rota: 'documentos/coordenadores?limite=50', sessao: sessao('admin') })).status,
    ).toBe(403);
    await expect(
      banco().query(
        `INSERT INTO documentos.encaminhamento_dof
      (id, documento_id, encaminhado_por, destinatario_id) VALUES ($1, $2, $3, $4)`,
        [randomUUID(), rascunho.id, idUsuario('analista2'), idUsuario('admin')],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    const enviada = await requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/encaminhar`,
      sessao: sessao('analista2'),
      corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador2') },
    });
    expect(enviada.status, enviada.corpo).toBe(201);
    // A fila de encaminhados é de quem recebe (receber_encaminhamento); o admin consulta pela lista, só leitura.
    expect(
      (await requisitar({ metodo: 'GET', rota: 'documentos/encaminhados?limite=50', sessao: sessao('admin') })).status,
    ).toBe(403);
    const consulta = await requisitar({
      metodo: 'GET',
      rota: 'documentos/lista?grupo=DOF&aba=encaminhadas',
      sessao: sessao('admin'),
    });
    expect(consulta.status, consulta.corpo).toBe(200);
    const item = listaDocumentosSchema
      .parse(JSON.parse(consulta.corpo))
      .itens.find((linha) => linha.id === rascunho.id);
    expect(item).toMatchObject({
      somenteLeitura: true,
      acoes: { editar: false, conferir: false, devolver: false, emitir: false, retirarEncaminhamento: false },
    });
  });
});
