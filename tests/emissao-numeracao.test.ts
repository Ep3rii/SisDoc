// Emissão da DOF, cadeia da numeração: os testes 1 a 9 dependem uns dos outros (emissões pendentes, números
// 1P a 7P e jobs de PDF) e rodam em ordem, sem a aprovação do modelo até o teste que a registra.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import {
  resultadoCopiaEmitidoSchema,
  rascunhoDofSchema,
  situacaoEmissaoSchema,
  type SituacaoEmissao,
} from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { ArmazenamentoPdf } from '../apps/api/dist/documentos/armazenamento-pdf.js';
import { MENSAGEM_SEM_APROVACAO } from '../apps/api/dist/documentos/emissoes.js';
import { ProcessadorPdfEmissao } from '../apps/api/dist/documentos/processador-pdf-emissao.js';
import { WorkerPdfEmissao } from '../apps/api/dist/documentos/worker-pdf-emissao.js';
import { registrarAprovacaoModelo } from '../apps/api/dist/setup/aprovacao-modelo.js';
import { usarSuiteEmissao } from './apoio/suite-emissao';
import {
  conferirAprovacaoSoPeloMigrador,
  conferirPdfDaEmissao,
  conferirRecusasDaEmissao,
  conferirSnapshotDofEmitido,
} from './apoio/verificacoes-emissao-dof';
import {
  aguardarPdfAutomatico,
  conferirCancelamentoCifrado,
  conferirExclusaoComCopia,
  conferirHistoricoPorPerfil,
  conferirJobComPosseExpirada,
  conferirNomesPdfDoDia,
  conferirRecusasDaCopia,
  conferirRecusasDoCancelamento,
} from './apoio/verificacoes-emissao-historico';

describe('emissão da DOF em recursos descartáveis', () => {
  const suite = usarSuiteEmissao({ aprovacaoDof: false });
  const { api, banco, requisitar, sessao, worker, prepararConferida, emitir, auditorias } = suite;
  const emissoes: SituacaoEmissao[] = [];
  const emissoesPendentes: Array<{ documentoId: string; revisao: number; provaFonte: string }> = [];

  it('bloqueia a emissão sem aprovação formal e não permite gravar a aprovação pelo aplicativo', async () => {
    const alvo = await prepararConferida();
    const antes = await banco().query('SELECT count(*)::int AS total FROM documentos.emissao');
    const bloqueada = await emitir(alvo, randomUUID());
    expect(bloqueada.status, bloqueada.corpo).toBe(409);
    expect(JSON.parse(bloqueada.corpo).detail).toBe(MENSAGEM_SEM_APROVACAO);
    // Fatia 2: o admin só consulta documentos; a emissão é recusada pela matriz antes da regra de aprovação.
    const adminBloqueada = await emitir(alvo, randomUUID(), 'admin');
    expect(adminBloqueada.status, adminBloqueada.corpo).toBe(403);
    expect(JSON.parse(adminBloqueada.corpo).detail).toBe('Seu perfil não permite esta ação.');
    expect(MENSAGEM_SEM_APROVACAO).toContain('npm run aprovar-modelo');
    const comFlag = await requisitar({
      metodo: 'POST',
      rota: `documentos/${alvo.documentoId}/emitir`,
      sessao: sessao('coordenador'),
      chave: randomUUID(),
      corpo: { revisao: alvo.revisao, provaFonte: alvo.provaFonte, oficial: true },
    });
    expect(comFlag.status).toBe(400);
    const depois = await banco().query('SELECT count(*)::int AS total FROM documentos.emissao');
    expect(depois.rows).toEqual(antes.rows);
    expect((await banco().query('SELECT count(*)::int AS total FROM documentos.numeracao')).rows[0].total).toBe(0);
    expect(
      (await banco().query('SELECT status FROM documentos.documento WHERE id = $1', [alvo.documentoId])).rows[0].status,
    ).toBe('conferido');
    expect(await auditorias('emissao_dof_bloqueada_sem_aprovacao', alvo.documentoId)).toBe(1);

    await conferirAprovacaoSoPeloMigrador(suite, alvo);
    emissoesPendentes.push(alvo);
  });

  it('emite DOF com mais de 41 anos após aprovação sintética, de forma idempotente, até o PDF', async () => {
    const aprovacao = await registrarAprovacaoModelo(banco(), {
      tipo: 'DOF',
      aprovadoPor: 'Aprovador fictício de testes',
      referenciaDecisao: 'docs/decisoes/022 (sintética)',
    });
    expect(aprovacao.modelo.template.versao).toBe('emissao-dof-3');
    await expect(
      registrarAprovacaoModelo(banco(), {
        tipo: 'DOF',
        aprovadoPor: 'Outro aprovador',
        referenciaDecisao: 'Repetida',
      }),
    ).rejects.toThrow();
    expect(await auditorias('modelo_aprovado', aprovacao.id)).toBe(1);
    await expect(
      banco().query('UPDATE documentos.aprovacao_modelo SET aprovado_por = $1 WHERE id = $2', ['Outro', aprovacao.id]),
    ).rejects.toMatchObject({ code: '55000' });

    const alvo = emissoesPendentes.shift();
    if (!alvo) throw new Error('DOF conferida sintética ausente.');
    await conferirRecusasDaEmissao(suite, alvo);

    const chave = randomUUID();
    const [primeira, repetida] = await Promise.all([emitir(alvo, chave), emitir(alvo, chave)]);
    expect(primeira.status, primeira.corpo).toBe(200);
    expect(repetida.status, repetida.corpo).toBe(200);
    const emitida = situacaoEmissaoSchema.parse(JSON.parse(primeira.corpo));
    expect(situacaoEmissaoSchema.parse(JSON.parse(repetida.corpo)).emissaoId).toBe(emitida.emissaoId);
    const ano = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(new Date());
    expect(emitida).toMatchObject({
      documentoId: alvo.documentoId,
      tipo: 'DOF',
      numero: `N° 1P/${ano}`,
      status: 'emitido',
    });
    expect(emitida.pdf.disponivel).toBe(false);
    const terceira = await emitir(alvo, chave);
    expect(situacaoEmissaoSchema.parse(JSON.parse(terceira.corpo)).emissaoId).toBe(emitida.emissaoId);
    expect((await banco().query('SELECT count(*)::int AS total FROM documentos.emissao')).rows[0].total).toBe(1);
    expect(
      (
        await banco().query(
          'SELECT count(*)::int AS total FROM documentos.job_pdf j JOIN documentos.emissao e ON e.id = j.emissao_id WHERE e.documento_id = $1',
          [alvo.documentoId],
        )
      ).rows[0].total,
    ).toBe(1);
    expect(
      (await auditorias('dof_emitida', emitida.emissaoId)) + (await auditorias('dof_emitida', alvo.documentoId)),
    ).toBe(1);
    const outra = await prepararConferida();
    const reuso = await emitir(outra, chave);
    expect(reuso.status, reuso.corpo).toBe(409);
    expect(JSON.parse(reuso.corpo).detail).toContain('chave de idempotência');
    emissoesPendentes.push(outra);

    const snapshot = await conferirSnapshotDofEmitido(suite, alvo, emitida, aprovacao);
    const concluida = await conferirPdfDaEmissao(suite, emitida, snapshot);
    emissoes.push(concluida);
  });

  it('numera emissões concorrentes em sequência, sem lacunas nem repetição', async () => {
    const alvos = [
      ...emissoesPendentes.splice(0),
      await prepararConferida(),
      await prepararConferida(),
      await prepararConferida('Outra Pessoa Fictícia'),
      await prepararConferida(),
    ];
    const respostas = await Promise.all(alvos.map((alvo) => emitir(alvo, randomUUID())));
    for (const resposta of respostas) expect(resposta.status, resposta.corpo).toBe(200);
    const situacoes = respostas.map((resposta) => situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo)));
    const numeros = situacoes.map((item) => Number(/^N° (\d+)P\/\d{4}$/.exec(item.numero)?.[1])).sort((a, b) => a - b);
    expect(numeros).toEqual([2, 3, 4, 5, 6]);
    const numeracao = await banco().query<{ ultimo_numero: string }>(
      "SELECT ultimo_numero::text FROM documentos.numeracao WHERE tipo = 'DOF'",
    );
    expect(numeracao.rows).toEqual([{ ultimo_numero: '6' }]);
    emissoes.push(...situacoes);
  });

  it('reprocessa o PDF que falhou com o mesmo número e nomeia colisões do mesmo dia', async () => {
    const alvo = emissoes[1];
    const falho = new ProcessadorPdfEmissao(
      api().pool,
      api().protetor,
      new ArmazenamentoPdf(api().config.pdf?.diretorio ?? ''),
      {
        DOF: async () => {
          throw new Error('Falha sintética de renderização.');
        },
      },
      30000,
    );
    const pendentes = await banco().query<{ emissao_id: string }>(`
      SELECT j.emissao_id FROM documentos.job_pdf j JOIN documentos.emissao_aprovacao a ON a.emissao_id = j.emissao_id
      WHERE j.status = 'pendente' ORDER BY j.criado_em, j.id
    `);
    expect(pendentes.rows).toHaveLength(5);
    const resultado = await falho.processarUm();
    expect(resultado.estado).toBe('falhou');
    const emissaoFalha = resultado.estado === 'falhou' ? resultado.emissaoId : '';
    const consultaFalha = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emissaoFalha}`,
      sessao: sessao('coordenador'),
    });
    const falha = situacaoEmissaoSchema.parse(JSON.parse(consultaFalha.corpo));
    expect(falha.pdf).toMatchObject({ status: 'falhou', tentativas: 1, disponivel: false });
    expect(falha.pdf.erro).toContain('mesmo número');
    await delay(2200);
    await worker().ciclo();
    const refeita = situacaoEmissaoSchema.parse(
      JSON.parse(
        (
          await requisitar({
            metodo: 'GET',
            rota: `emissoes/${emissaoFalha}`,
            sessao: sessao('coordenador'),
          })
        ).corpo,
      ),
    );
    expect(refeita.numero).toBe(falha.numero);
    expect(refeita.pdf).toMatchObject({ status: 'concluido', tentativas: 2, disponivel: true });
    const restantes = await banco().query(
      "SELECT count(*)::int AS total FROM documentos.job_pdf WHERE status <> 'concluido'",
    );
    expect(restantes.rows[0].total).toBe(0);
    expect(alvo).toBeDefined();

    await conferirNomesPdfDoDia(suite, emissoes);
  });

  it('encerra como falha o job com posse expirada e tentativas esgotadas, sem reivindicá-lo de novo', async () => {
    const alvo = emissoes[0].emissaoId;
    const original = (
      await banco().query<{ status: string; tentativas: number }>(
        'SELECT status, tentativas FROM documentos.job_pdf WHERE emissao_id = $1',
        [alvo],
      )
    ).rows[0];
    await conferirJobComPosseExpirada(suite, alvo, original);
  });

  it('inicia o worker com a aplicação e gera o PDF sem intervenção', async () => {
    delete process.env.SISDOC_WORKER_PDF;
    const automatico = new WorkerPdfEmissao(api().pool, api().config);
    try {
      automatico.onApplicationBootstrap();
      const alvo = await prepararConferida('Pessoa Automática Fictícia');
      const resposta = await emitir(alvo, randomUUID());
      expect(resposta.status, resposta.corpo).toBe(200);
      const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
      const atual = await aguardarPdfAutomatico(suite, emitida);
      expect(atual.pdf.status).toBe('concluido');
      expect(atual.numero).toMatch(/^N° 7P\/\d{4}$/);
      emissoes.push(atual);
    } finally {
      await automatico.onModuleDestroy();
      process.env.SISDOC_WORKER_PDF = 'desligado';
    }
  });
  it('lista o histórico por perfil, completo para o administrador', async () => {
    await conferirHistoricoPorPerfil(suite);
  });

  it('copia a emissão como novo rascunho sem alterar o documento emitido', async () => {
    const origem = emissoes[0];
    await conferirRecusasDaCopia(suite, origem);
    const copia = await requisitar({
      metodo: 'POST',
      rota: `documentos/${origem.documentoId}/copia`,
      sessao: sessao('analista'),
      corpo: { confirmar: true },
    });
    expect(copia.status, copia.corpo).toBe(201);
    const resultado = resultadoCopiaEmitidoSchema.parse(JSON.parse(copia.corpo));
    expect(resultado.origemEmissaoId).toBe(origem.emissaoId);
    expect(resultado.documentoId).not.toBe(origem.documentoId);
    const aberto = await requisitar({
      metodo: 'GET',
      rota: `documentos/${resultado.documentoId}`,
      sessao: sessao('analista'),
    });
    expect(aberto.status, aberto.corpo).toBe(200);
    const rascunho = rascunhoDofSchema.parse(JSON.parse(aberto.corpo));
    expect(rascunho).toMatchObject({ status: 'rascunho', processo: '1234/5678' });
    expect(rascunho.resultado.periodo.linhas).toHaveLength(45);
    const original = await banco().query('SELECT status FROM documentos.documento WHERE id = $1', [origem.documentoId]);
    expect(original.rows[0].status).toBe('emitido');
    expect(await auditorias('rascunho_copiado_de_emissao', resultado.documentoId)).toBe(1);
    await conferirExclusaoComCopia(suite, origem);
    const coordenador = await requisitar({
      metodo: 'POST',
      rota: `documentos/${origem.documentoId}/copia`,
      sessao: sessao('coordenador2'),
      corpo: { confirmar: true },
    });
    expect(coordenador.status, coordenador.corpo).toBe(201);
  });

  it('cancela emissão somente por administrador, com motivo cifrado', async () => {
    const alvo = emissoes[2];
    const rota = `documentos/${alvo.documentoId}/cancelar`;
    const motivo = 'Cancelamento sintético por erro material';
    await conferirRecusasDoCancelamento(suite, rota, motivo);
    const cancelado = await requisitar({
      metodo: 'POST',
      rota,
      sessao: sessao('admin'),
      corpo: { motivo, confirmar: true },
    });
    expect(cancelado.status, cancelado.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(cancelado.corpo))).toMatchObject({
      emissaoId: alvo.emissaoId,
      status: 'cancelado',
      numero: alvo.numero,
    });
    expect(
      (await requisitar({ metodo: 'POST', rota, sessao: sessao('admin'), corpo: { motivo, confirmar: true } })).status,
    ).toBe(409);
    await conferirCancelamentoCifrado(suite, alvo, motivo);
    const outro = emissoes[3];
    const porAdmin = await requisitar({
      metodo: 'POST',
      rota: `documentos/${outro.documentoId}/cancelar`,
      sessao: sessao('admin'),
      corpo: { motivo, confirmar: true },
    });
    expect(porAdmin.status, porAdmin.corpo).toBe(200);
    const numeracao = await banco().query<{ ultimo_numero: string }>(
      "SELECT ultimo_numero::text FROM documentos.numeracao WHERE tipo = 'DOF'",
    );
    expect(numeracao.rows).toEqual([{ ultimo_numero: '7' }]);
  });
});
