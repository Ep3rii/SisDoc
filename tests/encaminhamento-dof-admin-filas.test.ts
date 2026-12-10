// Fatia 2, segunda parte: o admin fora do encaminhamento, o motivo da devolução só aos participantes e as filas
// (contracts/dtc-encaminhamento-e-devolucao.md §2; contracts/listas-documentos.md §1-§2). A primeira parte, com os
// contratos, está em tests/encaminhamento-dof.test.ts.
import { listaDocumentosSchema, rascunhoDofSchema, ultimaDevolucaoDofSchema } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { registrarAprovacaoModelo } from '../apps/api/dist/setup/aprovacao-modelo.js';
import {
  conferirPeloAutor,
  fabricaRascunhosDof,
  USUARIOS_COMPLETOS,
  usarServicoDescartavel,
} from './apoio/rascunho-dof-descartavel';

describe('criação sem motivo, conferência do autor e escopo do admin na DOF (fatia 2)', () => {
  const contexto = usarServicoDescartavel('encdof', USUARIOS_COMPLETOS);
  const { api, sessao, idUsuario } = contexto;
  const { criar } = fabricaRascunhosDof(contexto, { baseCpf: 930000000, prefixoMatricula: 'ENC' });

  it('recusa o admin (403) em encaminhar, recolher, devolver e nas filas do coordenador, mantendo a consulta', async () => {
    const rascunho = await criar('Pessoa Escopo Admin Fictícia', 'analista', { processo: '1234/5678' });
    const rota = `documentos/${rascunho.id}`;
    const admin = sessao('admin');
    const encaminhar = await api().requisitar({
      metodo: 'POST',
      rota: `${rota}/encaminhar`,
      sessao: admin,
      corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(encaminhar.status, encaminhar.corpo).toBe(403);
    const encaminhado = await api().requisitar({
      metodo: 'POST',
      rota: `${rota}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(encaminhado.status, encaminhado.corpo).toBe(201);
    const revisao = rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao;
    for (const destino of ['recolher', 'devolver', 'devolver-conferido']) {
      const resposta = await api().requisitar({
        metodo: 'POST',
        rota: `${rota}/${destino}`,
        sessao: admin,
        corpo: { revisao, motivo: 'Tentativa administrativa fictícia' },
      });
      expect(resposta.status, `${destino}: ${resposta.corpo}`).toBe(403);
    }
    for (const fila of [
      'documentos/encaminhados?limite=50',
      'documentos/coordenadores?limite=50',
      'documentos/conferidos?limite=50',
    ]) {
      expect((await api().requisitar({ metodo: 'GET', rota: fila, sessao: admin })).status, fila).toBe(403);
    }
    const lido = await api().requisitar({ metodo: 'GET', rota, sessao: admin });
    expect(lido.status, lido.corpo).toBe(200);
    expect(rascunhoDofSchema.parse(JSON.parse(lido.corpo)).encaminhamento?.destinatarioId).toBe(
      idUsuario('coordenador'),
    );
    expect((await api().requisitar({ metodo: 'GET', rota: `${rota}/dados-previa`, sessao: admin })).status).toBe(200);
    const encaminhamentos = await api().banco.query(
      'SELECT count(*)::int AS total FROM documentos.encaminhamento_dof WHERE documento_id = $1 AND recolhido_em IS NULL',
      [rascunho.id],
    );
    expect(encaminhamentos.rows[0].total).toBe(1);
  });
  async function lista(quem: string, aba: string) {
    const resposta = await api().requisitar({
      metodo: 'GET',
      rota: `documentos/lista?grupo=DOF&aba=${aba}`,
      sessao: sessao(quem),
    });
    expect(resposta.status, resposta.corpo).toBe(200);
    return { corpo: resposta.corpo, dados: listaDocumentosSchema.parse(JSON.parse(resposta.corpo)) };
  }

  // Fatia 5 (T093; contracts/dtc-encaminhamento-e-devolucao.md §2; SC-008).
  it('mostra o motivo da devolução da DOF só aos participantes: 403 para quem não participa e para o admin', async () => {
    const rascunho = await criar('Pessoa Motivo Participante Fictícia', 'analista', { processo: '1234/5678' });
    const rota = `documentos/${rascunho.id}/ultima-devolucao`;
    const encaminhado = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: rascunho.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(encaminhado.status, encaminhado.corpo).toBe(201);
    const motivo = 'Ajuste fictício da DOF: rever o ano de 1999.';
    const devolvido = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${rascunho.id}/devolver`,
      sessao: sessao('coordenador'),
      corpo: { revisao: rascunhoDofSchema.parse(JSON.parse(encaminhado.corpo)).revisao, motivo },
    });
    expect(devolvido.status, devolvido.corpo).toBe(201);
    for (const quem of ['analista', 'coordenador']) {
      const resposta = await api().requisitar({ metodo: 'GET', rota, sessao: sessao(quem) });
      expect(resposta.status, `${quem}: ${resposta.corpo}`).toBe(200);
      expect(ultimaDevolucaoDofSchema.parse(JSON.parse(resposta.corpo)).devolucao).toMatchObject({
        coordenadorNome: 'Operador sintético coordenador',
        motivo,
      });
    }
    for (const quem of ['analista2', 'coordenador2', 'admin']) {
      // Quem não participa continua lendo o rascunho compartilhado, mas não o motivo.
      expect(
        (await api().requisitar({ metodo: 'GET', rota: `documentos/${rascunho.id}`, sessao: sessao(quem) })).status,
        quem,
      ).toBe(200);
      const recusada = await api().requisitar({ metodo: 'GET', rota, sessao: sessao(quem) });
      expect(recusada.status, `${quem}: ${recusada.corpo}`).toBe(403);
      expect(JSON.parse(recusada.corpo).detail).toBe('Só quem participa do documento vê o motivo da devolução.');
      expect(recusada.corpo).not.toContain(motivo);
    }
    const leituras = await api().banco.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM seguranca.auditoria WHERE acao = 'devolucao_dof_consultada' AND entidade_id = $1",
      [rascunho.id],
    );
    expect(leituras.rows[0].total).toBe(2);
  });

  // Fatia 5 (T095; contracts/listas-documentos.md §1-§2; FR-017).
  it('traz nas filas quem devolveu, a quem foi encaminhada e a elegibilidade da emissão, sem decifrar o motivo', async () => {
    // Devolvidas: quem e quando, sem o motivo.
    const devolvida = await criar('Pessoa Fila Devolvida Fictícia', 'analista', { processo: '1234/5678' });
    const enviada = await api().requisitar({
      metodo: 'POST',
      rota: `documentos/${devolvida.id}/encaminhar`,
      sessao: sessao('analista'),
      corpo: { revisao: devolvida.revisao, destinatarioId: idUsuario('coordenador') },
    });
    expect(enviada.status, enviada.corpo).toBe(201);
    const motivo = 'Motivo fictício que a lista não pode decifrar.';
    expect(
      (
        await api().requisitar({
          metodo: 'POST',
          rota: `documentos/${devolvida.id}/devolver`,
          sessao: sessao('coordenador'),
          corpo: { revisao: rascunhoDofSchema.parse(JSON.parse(enviada.corpo)).revisao, motivo },
        })
      ).status,
    ).toBe(201);
    const devolvidas = await lista('analista', 'devolvidas');
    expect(devolvidas.dados.itens.find((item) => item.id === devolvida.id)).toMatchObject({
      devolucao: { devolvidoPorNome: 'Operador sintético coordenador', devolvidoEm: expect.any(String) },
      encaminhamento: null,
      conferencia: null,
    });
    expect(devolvidas.corpo).not.toContain(motivo);
    const leituras = await api().banco.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM seguranca.auditoria WHERE acao = 'devolucao_dof_consultada' AND entidade_id = $1",
      [devolvida.id],
    );
    expect(leituras.rows[0].total).toBe(0);

    // Encaminhadas: destinatário e data, para o autor e para o destinatário.
    const encaminhada = await criar('Pessoa Fila Encaminhada Fictícia', 'analista', { processo: '1234/5678' });
    expect(
      (
        await api().requisitar({
          metodo: 'POST',
          rota: `documentos/${encaminhada.id}/encaminhar`,
          sessao: sessao('analista'),
          corpo: { revisao: encaminhada.revisao, destinatarioId: idUsuario('coordenador') },
        })
      ).status,
    ).toBe(201);
    for (const quem of ['analista', 'coordenador']) {
      const item = (await lista(quem, 'encaminhadas')).dados.itens.find((linha) => linha.id === encaminhada.id);
      expect(item, quem).toMatchObject({
        encaminhamento: { destinatarioNome: 'Operador sintético coordenador', encaminhadoEm: expect.any(String) },
        devolucao: null,
      });
    }

    // Conferidas: o modelo sem aprovação torna a emissão inelegível; com aprovação, elegível; a fonte que mudou
    // depois da conferência também, e o documento continua na lista.
    const conferida = await criar('Pessoa Fila Conferida Fictícia', 'analista', { processo: '1234/5678' });
    await conferirPeloAutor(contexto, conferida, 'analista');
    const semAprovacao = (await lista('analista', 'conferidas')).dados.itens.find((item) => item.id === conferida.id);
    expect(semAprovacao).toMatchObject({
      conferencia: {
        conferidoPorNome: 'Operador sintético analista',
        conferidoEm: expect.any(String),
        peloAutor: true,
      },
      emissao: { elegivel: false, motivo: 'modelo_sem_aprovacao' },
      acoes: { emitir: true },
    });
    // Fatia 11 (T169): o campo `conferenciaDof` saiu; a conferência e a elegibilidade vêm só pelos campos acima.
    expect(semAprovacao).not.toHaveProperty('conferenciaDof');
    await registrarAprovacaoModelo(api().banco, {
      tipo: 'DOF',
      aprovadoPor: 'Aprovador fictício da fila',
      referenciaDecisao: 'Decisão sintética da fatia 5',
    });
    expect(
      (await lista('analista', 'conferidas')).dados.itens.find((item) => item.id === conferida.id)?.emissao,
    ).toEqual({ elegivel: true, motivo: null });
    await api().banco.query('UPDATE nucleo.pessoa SET revisao_fonte = revisao_fonte + 1 WHERE id = $1', [
      conferida.pessoaId,
    ]);
    for (const quem of ['analista', 'coordenador']) {
      const item = (await lista(quem, 'conferidas')).dados.itens.find((linha) => linha.id === conferida.id);
      expect(item?.emissao, quem).toEqual({ elegivel: false, motivo: 'dados_mudaram' });
      expect(item?.conferencia?.peloAutor, quem).toBe(true);
    }
  });
});
