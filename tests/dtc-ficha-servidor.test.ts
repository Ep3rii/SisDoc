// DTCs e DOFs na ficha e nos documentos por pessoa: contagens totais, paginação, visibilidade vigente e falha do PDF
// na linha. A suíte começa com as aprovações da DOF e das três DTCs, então o registro condicional abaixo não ocorre.
import { randomUUID } from 'node:crypto';
import {
  documentoDtcSchema,
  documentosServidorSchema,
  fichaServidorSchema,
  listaDocumentosSchema,
} from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { consultarModeloVigente, registrarAprovacaoModelo } from '../apps/api/dist/setup/aprovacao-modelo.js';
import { corpoDtc } from './apoio/corpo-dtc';
import { usarSuiteDtc } from './apoio/suite-dtc';

describe('DTC IPAM, Comissionado e INSS de ponta a ponta', () => {
  const { banco, requisitar, sessao, criarFonte, conferir, emitirDtc, auditorias, prepararDofConferida } = usarSuiteDtc(
    { aprovacoes: true },
  );

  it('consulta ficha e documentos por pessoa com contagens totais, paginação e visibilidade vigente', async () => {
    const fonte = await criarFonte('Pessoa da ficha fictícia');
    await banco().query(
      `
      INSERT INTO nucleo.matricula (matricula, pessoa_id) SELECT 'FICHA-' || n, $1 FROM generate_series(1, 51) n
    `,
      [fonte.pessoaId],
    );
    await banco().query(
      `
      INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao, cargo_codigo, cargo_descricao)
      SELECT 'FICHA-' || n, 1, $1, 'ATIVO', 'Regime fictício', '1990-01-01', 'C1', 'Cargo fictício'
      FROM generate_series(1, 51) n
    `,
      [fonte.pessoaId],
    );
    for (const quem of ['analista', 'coordenador', 'admin']) {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: `servidores/${fonte.pessoaId}/ficha`,
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      const ficha = fichaServidorSchema.parse(JSON.parse(resposta.corpo));
      expect(ficha).toMatchObject({ totalVinculos: 52, totalHistoricoFuncional: 0 });
      expect(ficha.matriculas.flatMap((m) => m.vinculos)).toHaveLength(52);
    }
    const criar = async (quem: string) => {
      const resposta = await requisitar({
        metodo: 'POST',
        rota: 'dtc',
        sessao: sessao(quem),
        corpo: corpoDtc('DTC_IPAM', fonte, 1),
      });
      expect(resposta.status, resposta.corpo).toBe(201);
      return documentoDtcSchema.parse(JSON.parse(resposta.corpo));
    };
    const rascunho = await criar('analista2');
    const propria = await criar('analista');
    const terceira = await criar('analista2');
    await conferir(propria.id);
    await conferir(terceira.id);
    const emitida = await criar('analista2');
    await conferir(emitida.id);
    // A aprovação pode já ter sido registrada por um caso anterior desta suíte.
    if (!(await consultarModeloVigente(banco(), 'DTC_IPAM')).aprovacaoExistente) {
      await registrarAprovacaoModelo(banco(), {
        tipo: 'DTC_IPAM',
        aprovadoPor: 'Responsável fictício',
        referenciaDecisao: 'Ficha fictícia',
      });
    }
    const emissao = await emitirDtc(emitida.id);
    expect(emissao.status, emissao.corpo).toBe(200);
    const consultar = async (quem: string, query = '') => {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: `servidores/${fonte.pessoaId}/documentos${query}`,
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      return documentosServidorSchema.parse(JSON.parse(resposta.corpo));
    };
    const analista = await consultar('analista');
    expect(analista.itens.map((item) => item.id).sort()).toEqual([rascunho.id, propria.id].sort());
    // Fatia 5 (revisão): a ficha lista o rascunho de outro analista, mas a lista dele não o mostra a esta sessão;
    // `abrivel` segue a visibilidade de GET /documentos/lista, para a ficha não oferecer o que a lista não abre.
    const abriveis = (pagina: { itens: Array<{ id: string; abrivel: boolean }> }) =>
      Object.fromEntries(pagina.itens.map((item) => [item.id, item.abrivel]));
    expect(abriveis(analista)).toEqual({ [rascunho.id]: false, [propria.id]: true });
    const listaAnalista = listaDocumentosSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'GET',
            rota: 'documentos/lista?grupo=DTC&aba=rascunhos&limite=50',
            sessao: sessao('analista'),
          })
        ).corpo,
      ),
    );
    expect(listaAnalista.itens.some((item) => item.id === rascunho.id)).toBe(false);
    expect(analista.itens.every((item) => item.falhaPdf === null)).toBe(true);
    for (const quem of ['coordenador', 'admin']) {
      const pagina = await consultar(quem);
      expect(pagina.itens).toHaveLength(4);
      expect(pagina.itens.find((item) => item.id === emitida.id)).toMatchObject({
        situacao: 'emitido',
        emissaoId: JSON.parse(emissao.corpo).emissaoId,
        abrivel: true,
        falhaPdf: null,
      });
      expect(pagina.itens.every((item) => item.abrivel)).toBe(true);
      const vistos: string[] = [];
      let cursor: string | null = null;
      do {
        const parte = await consultar(quem, `?limite=1${cursor ? `&cursor=${cursor}` : ''}`);
        expect(parte.itens).toHaveLength(1);
        vistos.push(parte.itens[0].id);
        cursor = parte.proximoCursor;
      } while (cursor);
      expect(new Set(vistos).size).toBe(4);
    }
    // Fatia 5 (revisão; caso-limite "PDF que falhou"): a falha do PDF aparece já na linha da ficha.
    const emissaoId = String(JSON.parse(emissao.corpo).emissaoId);
    const original = (
      await banco().query<{ status: string; tentativas: number; erro_sanitizado: string | null }>(
        'SELECT status, tentativas, erro_sanitizado FROM documentos.job_pdf WHERE emissao_id = $1',
        [emissaoId],
      )
    ).rows[0];
    const falhaDaLinha = async () =>
      (await consultar('coordenador')).itens.find((item) => item.id === emitida.id)?.falhaPdf;
    await banco().query(
      "UPDATE documentos.job_pdf SET status = 'falhou', tentativas = 1, erro_sanitizado = 'Erro fictício.' WHERE emissao_id = $1",
      [emissaoId],
    );
    expect(await falhaDaLinha()).toBe('nova_tentativa');
    await banco().query('UPDATE documentos.job_pdf SET tentativas = 5 WHERE emissao_id = $1', [emissaoId]);
    expect(await falhaDaLinha()).toBe('persistente');
    await banco().query(
      'UPDATE documentos.job_pdf SET status = $2, tentativas = $3, erro_sanitizado = $4 WHERE emissao_id = $1',
      [emissaoId, original.status, original.tentativas, original.erro_sanitizado],
    );
    const outra = await criarFonte('Outra pessoa da ficha fictícia');
    const vazio = await requisitar({
      metodo: 'GET',
      rota: `servidores/${outra.pessoaId}/documentos`,
      sessao: sessao('admin'),
    });
    expect(documentosServidorSchema.parse(JSON.parse(vazio.corpo)).itens).toEqual([]);
    for (const sufixo of ['ficha', 'documentos']) {
      expect((await requisitar({ metodo: 'GET', rota: `servidores/${fonte.pessoaId}/${sufixo}` })).status).toBe(401);
      expect(
        (await requisitar({ metodo: 'GET', rota: `servidores/invalido/${sufixo}`, sessao: sessao('admin') })).status,
      ).toBe(400);
      expect(
        (await requisitar({ metodo: 'GET', rota: `servidores/${randomUUID()}/${sufixo}`, sessao: sessao('admin') }))
          .status,
      ).toBe(404);
    }
    expect(
      (
        await requisitar({
          metodo: 'GET',
          rota: `servidores/${fonte.pessoaId}/documentos?limite=51`,
          sessao: sessao('admin'),
        })
      ).status,
    ).toBe(400);
    expect(await auditorias('ficha_servidor_consultada', fonte.pessoaId)).toBe(3);
    expect(await auditorias('documentos_servidor_consultados', fonte.pessoaId)).toBeGreaterThan(0);
    const cancelado = await requisitar({
      metodo: 'POST',
      rota: `documentos/${emitida.id}/cancelar`,
      sessao: sessao('admin'),
      corpo: { motivo: 'Cancelamento da ficha fictícia', confirmar: true },
    });
    expect(cancelado.status, cancelado.corpo).toBe(200);
    expect((await consultar('admin')).itens.find((item) => item.id === emitida.id)?.situacao).toBe('cancelado');
    expect((await consultar('analista')).itens.some((item) => item.id === emitida.id)).toBe(false);
    const dof = await prepararDofConferida();
    const pessoaDof = await banco().query<{ pessoa_id: string }>(
      'SELECT pessoa_id FROM documentos.documento WHERE id = $1',
      [dof.documentoId],
    );
    for (const quem of ['analista', 'coordenador', 'coordenador2', 'admin']) {
      const resposta = await requisitar({
        metodo: 'GET',
        rota: `servidores/${pessoaDof.rows[0].pessoa_id}/documentos`,
        sessao: sessao(quem),
      });
      expect(resposta.status, resposta.corpo).toBe(200);
      const documentos = documentosServidorSchema.parse(JSON.parse(resposta.corpo));
      expect(documentos.itens.map((item) => item.id)).toEqual(quem === 'coordenador2' ? [] : [dof.documentoId]);
    }
  });
});
