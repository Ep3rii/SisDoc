// Emissão da DOF, conferência pelo próprio autor e a regra do "mesmo ato" (fatia 2, FR-015b; data-model.md §2.4).
// A suíte já começa com a aprovação da DOF.
import { randomUUID } from 'node:crypto';
import {
  historicoEmissoesSchema,
  previaConferidaDofSchema,
  resultadoConferenciaDofSchema,
  situacaoEmissaoSchema,
} from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { ferramentasEmissaoDireta } from './apoio/emissao-direta-dof';
import { usarSuiteEmissao } from './apoio/suite-emissao';

describe('emissão da DOF em recursos descartáveis', () => {
  const suite = usarSuiteEmissao({ aprovacaoDof: true });
  const { banco, requisitar, sessao, idUsuario, prepararRascunho, provasPreconferencia, emitir } = suite;

  const { snapshotDe, tempos, emitirDireto } = ferramentasEmissaoDireta(suite);

  it('conferência: analista confere a própria DOF e, emitida por um coordenador, aparece como "Conferida pelo autor"', async () => {
    const alvo = await prepararRascunho('Pessoa Conferida Autor Fictícia', 'analista');
    const provas = await provasPreconferencia(alvo.documentoId, 'analista');
    const conferido = await requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/conferir`,
      sessao: sessao('analista'),
      corpo: {
        revisao: provas.revisao,
        provaFonte: provas.provaFonte,
        provaRelatorio: provas.provaRelatorio,
        confirmar: true,
      },
    });
    expect(conferido.status, conferido.corpo).toBe(201);
    const resultado = resultadoConferenciaDofSchema.parse(JSON.parse(conferido.corpo));
    // R14: a DOF conferida pelo autor sem encaminhamento aparece em Conferidas para os coordenadores, que podem emiti-la.
    const lista = await requisitar({
      metodo: 'GET',
      rota: 'documentos/conferidos?limite=50',
      sessao: sessao('coordenador2'),
    });
    expect(lista.status, lista.corpo).toBe(200);
    expect(JSON.parse(lista.corpo).itens.some((item: { id: string }) => item.id === alvo.documentoId)).toBe(true);
    const previa = await requisitar({
      metodo: 'GET',
      rota: `documentos/${alvo.documentoId}/dados-previa-conferida`,
      sessao: sessao('coordenador2'),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const dados = previaConferidaDofSchema.parse(JSON.parse(previa.corpo));
    expect(dados.revisao).toBe(resultado.revisao);
    const resposta = await emitir(
      { documentoId: alvo.documentoId, revisao: dados.revisao, provaFonte: dados.fonte.provaFonte },
      randomUUID(),
      'coordenador2',
    );
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    expect(emitida).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético coordenador2',
      conferencia: 'autor',
      conferidoPorNome: 'Operador sintético analista',
      conferidoEm: resultado.conferidoEm,
    });
    const registro = await tempos(alvo.documentoId);
    // Conferência em ato anterior: conferido_em < emitido_em.
    expect(registro.mesmo_ato).toBe(false);
    expect(registro.conferido_em.getTime()).toBeLessThan(registro.emitido_em.getTime());
    const snapshot = await snapshotDe(emitida.emissaoId);
    expect(snapshot.assinaturas.conferente.id).toBe(idUsuario('analista'));
    expect(snapshot.assinaturas.emitente.id).toBe(idUsuario('coordenador2'));
    const historico = historicoEmissoesSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'GET',
            rota: 'historico?tipo=DOF&escopo=todos',
            sessao: sessao('coordenador'),
          })
        ).corpo,
      ),
    );
    expect(historico.itens.find((item) => item.emissaoId === emitida.emissaoId)).toMatchObject({
      conferencia: 'autor',
    });
  });

  it('conferência: analista autor emite o próprio rascunho direto ("Emitida sem conferência") ou depois de conferi-lo ("Conferida pelo autor")', async () => {
    // Emissão direta pelo analista autor (US3 cena 6; contracts/permissoes-e-emissao.md §2, §8).
    const direto = await prepararRascunho('Pessoa Analista Direta Fictícia', 'analista');
    const provas = await provasPreconferencia(direto.documentoId, 'analista');
    const resposta = await emitirDireto(direto.documentoId, provas, randomUUID(), 'analista');
    expect(resposta.status, resposta.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
    expect(emitida).toMatchObject({
      documentoId: direto.documentoId,
      status: 'emitido',
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético analista',
      conferencia: 'sem_conferencia',
      conferidoPorNome: null,
      conferidoEm: null,
    });
    const snapshot = await snapshotDe(emitida.emissaoId);
    expect(snapshot.assinaturas.autor.id).toBe(idUsuario('analista'));
    expect(snapshot.assinaturas.emitente.id).toBe(idUsuario('analista'));
    expect((await tempos(direto.documentoId)).mesmo_ato).toBe(true);
    const emitente = await banco().query<{ emitido_por: string }>(
      'SELECT emitido_por FROM documentos.emissao WHERE documento_id = $1',
      [direto.documentoId],
    );
    expect(emitente.rows).toEqual([{ emitido_por: idUsuario('analista') }]);

    // Conferência em ato próprio e emissão depois, ambas pelo analista autor.
    const conferido = await prepararRascunho('Pessoa Analista Confere Emite Fictícia', 'analista');
    const provasConferencia = await provasPreconferencia(conferido.documentoId, 'analista');
    const conferencia = await requisitar({
      metodo: 'POST',
      rota: `documentos/${conferido.documentoId}/conferir`,
      sessao: sessao('analista'),
      corpo: {
        revisao: provasConferencia.revisao,
        provaFonte: provasConferencia.provaFonte,
        provaRelatorio: provasConferencia.provaRelatorio,
        confirmar: true,
      },
    });
    expect(conferencia.status, conferencia.corpo).toBe(201);
    const resultado = resultadoConferenciaDofSchema.parse(JSON.parse(conferencia.corpo));
    const previa = await requisitar({
      metodo: 'GET',
      rota: `documentos/${conferido.documentoId}/dados-previa-conferida`,
      sessao: sessao('analista'),
    });
    expect(previa.status, previa.corpo).toBe(200);
    const dados = previaConferidaDofSchema.parse(JSON.parse(previa.corpo));
    const alvo = { documentoId: conferido.documentoId, revisao: dados.revisao, provaFonte: dados.fonte.provaFonte };
    // Outro analista não emite a DOF conferida de outro autor.
    const alheia = await emitir(alvo, randomUUID(), 'analista2');
    expect(alheia.status, alheia.corpo).toBe(404);
    expect(JSON.parse(alheia.corpo).detail).toBe('Documento não encontrado.');
    const depois = await emitir(alvo, randomUUID(), 'analista');
    expect(depois.status, depois.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(depois.corpo))).toMatchObject({
      autorNome: 'Operador sintético analista',
      emitidoPorNome: 'Operador sintético analista',
      conferencia: 'autor',
      conferidoPorNome: 'Operador sintético analista',
      conferidoEm: resultado.conferidoEm,
    });
    expect((await tempos(conferido.documentoId)).mesmo_ato).toBe(false);
  });

  it('conferência: os padrões de tempo das colunas sustentam a regra do "mesmo ato"', async () => {
    const padroes = await banco().query<{ table_name: string; column_name: string; column_default: string | null }>(`
      SELECT table_name, column_name, column_default FROM information_schema.columns
      WHERE table_schema = 'documentos' AND ((table_name = 'emissao' AND column_name = 'emitido_em')
        OR (table_name IN ('conferencia_dof', 'conferencia_dtc') AND column_name = 'conferido_em'))
      ORDER BY table_name
    `);
    expect(padroes.rows.map((linha) => [linha.table_name, linha.column_default])).toEqual([
      ['conferencia_dof', 'clock_timestamp()'],
      ['conferencia_dtc', 'clock_timestamp()'],
      ['emissao', 'now()'],
    ]);
  });
});
