// DTCs de ponta a ponta, cadeia de emissão: os testes dependem uns dos outros (DTCs conferidas, aprovações
// registradas no teste "bloqueia", números por tipo) e rodam em ordem, num banco que começa sem aprovações.
import { randomUUID } from 'node:crypto';
import {
  documentoDtcSchema,
  resultadoCopiaEmitidoSchema,
  resultadoTransicaoDtcSchema,
  situacaoEmissaoSchema,
  type SituacaoEmissao,
  type TipoDtc,
} from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { MENSAGEM_SEM_APROVACAO } from '../apps/api/dist/documentos/emissoes.js';
import { registrarAprovacaoModelo } from '../apps/api/dist/setup/aprovacao-modelo.js';
import { usarSuiteDtc } from './apoio/suite-dtc';
import {
  conferirDtcCriadaNosMaximos,
  conferirEdicaoComMotivo,
  conferirHistoricoDtc,
  conferirPdfsNosMaximos,
  conferirPreviaDtc,
  conferirRecusasDaCopiaDtc,
  conferirSnapshotDtc,
} from './apoio/verificacoes-dtc';

describe('DTC IPAM, Comissionado e INSS de ponta a ponta', () => {
  const suite = usarSuiteDtc({ aprovacoes: false });
  const { banco, requisitar, sessao, worker, criarDtc, previa, conferir, emitirDtc, auditorias, prepararDofConferida } =
    suite;
  const conferidas = new Map<TipoDtc, { documentoId: string; revisao: number }>();
  const emitidas = new Map<TipoDtc | 'DOF', SituacaoEmissao>();

  it('cria nos máximos, edita com motivo, confere e devolve as três DTCs', async () => {
    const nomes: Record<TipoDtc, string> = {
      DTC_IPAM: 'Pessoa Ipam Fictícia',
      DTC_COMISSIONADO: 'Pessoa Comissionada Fictícia',
      DTC_INSS: 'Pessoa Inss Fictícia',
    };
    for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
      const criado = await criarDtc(tipo, nomes[tipo]);
      await conferirDtcCriadaNosMaximos(suite, criado, tipo);
      await conferirEdicaoComMotivo(suite, criado, tipo);
      await conferirPreviaDtc(suite, criado, nomes[tipo]);

      const primeira = await conferir(criado.id);
      expect(await auditorias('dtc_conferida', criado.id)).toBe(1);
      expect(
        (
          await requisitar({
            metodo: 'POST',
            rota: `dtc/${criado.id}/devolver`,
            sessao: sessao('analista'),
            corpo: { revisao: primeira.revisao, motivo: 'Devolução sintética' },
          })
        ).status,
      ).toBe(403);
      const devolvido = await requisitar({
        metodo: 'POST',
        rota: `dtc/${criado.id}/devolver`,
        sessao: sessao('coordenador2'),
        corpo: { revisao: primeira.revisao, motivo: 'Devolução sintética para revisão' },
      });
      expect(devolvido.status, devolvido.corpo).toBe(200);
      expect(resultadoTransicaoDtcSchema.parse(JSON.parse(devolvido.corpo)).status).toBe('rascunho');
      expect(await auditorias('dtc_conferida_devolvida', criado.id)).toBe(1);
      // O autor analista também pode conferir a própria DTC (A.3: criar/conferir = analista e coordenador).
      conferidas.set(tipo, await conferir(criado.id, 'analista'));
    }
    const lista = await requisitar({ metodo: 'GET', rota: 'dtc?estado=conferido', sessao: sessao('coordenador') });
    expect(lista.status, lista.corpo).toBe(200);
    expect(JSON.parse(lista.corpo).itens).toHaveLength(3);
    const devolucoes = await banco().query('SELECT count(*)::int AS total FROM documentos.devolucao_conferido_dtc');
    expect(devolucoes.rows[0].total).toBe(3);
  });

  it('bloqueia a emissão sem aprovação formal do tipo; o admin é recusado pela matriz (fatia 2)', async () => {
    for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
      const alvo = conferidas.get(tipo);
      if (!alvo) throw new Error(`DTC ${tipo} conferida ausente.`);
      const bloqueada = await emitirDtc(alvo.documentoId);
      expect(bloqueada.status, bloqueada.corpo).toBe(409);
      expect(JSON.parse(bloqueada.corpo).detail).toBe(MENSAGEM_SEM_APROVACAO);
      // Fatia 2: o admin só consulta documentos; a matriz recusa a emissão antes da regra de aprovação.
      const adminBloqueada = await emitirDtc(alvo.documentoId, 'admin');
      expect(adminBloqueada.status, adminBloqueada.corpo).toBe(403);
      expect(JSON.parse(adminBloqueada.corpo).detail).toBe('Seu perfil não permite esta ação.');
      expect(await auditorias('emissao_dtc_bloqueada_sem_aprovacao', alvo.documentoId)).toBe(1);
    }
    expect((await banco().query('SELECT count(*)::int AS total FROM documentos.emissao')).rows[0].total).toBe(0);
    expect((await banco().query('SELECT count(*)::int AS total FROM documentos.numeracao')).rows[0].total).toBe(0);

    // Aprovar a DOF não libera as DTCs.
    await registrarAprovacaoModelo(banco(), {
      tipo: 'DOF',
      aprovadoPor: 'Responsável fictício',
      referenciaDecisao: 'Decisão fictícia DOF',
    });
    const ipam = conferidas.get('DTC_IPAM');
    if (!ipam) throw new Error('DTC IPAM conferida ausente.');
    expect((await emitirDtc(ipam.documentoId)).status).toBe(409);

    for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
      await registrarAprovacaoModelo(banco(), {
        tipo,
        aprovadoPor: 'Responsável fictício',
        referenciaDecisao: `Decisão fictícia ${tipo}`,
      });
    }
    // Fatia 3: o analista emite só a própria DTC; a de outro autor responde 404 (regra de linha).
    const alheia = await emitirDtc(ipam.documentoId, 'analista2');
    expect(alheia.status, alheia.corpo).toBe(404);
    expect(JSON.parse(alheia.corpo).detail).toBe('Documento não encontrado.');
  });

  it('emite as três DTCs com numeração própria por tipo e snapshot imutável', async () => {
    const ano = new Date().getFullYear();
    for (const tipo of ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const) {
      const alvo = conferidas.get(tipo);
      if (!alvo) throw new Error(`DTC ${tipo} conferida ausente.`);
      const chave = randomUUID();
      const dados = await previa(alvo.documentoId);
      expect(dados.documento.revisao).toBe(alvo.revisao);
      const pedido = {
        metodo: 'POST' as const,
        rota: `dtc/${alvo.documentoId}/emitir`,
        sessao: sessao('coordenador'),
        chave,
        corpo: { revisao: alvo.revisao, provaFonte: dados.fonte.provaFonte },
      };
      const resposta = await requisitar(pedido);
      expect(resposta.status, resposta.corpo).toBe(200);
      const emitida = situacaoEmissaoSchema.parse(JSON.parse(resposta.corpo));
      expect(emitida).toMatchObject({ tipo, documentoId: alvo.documentoId, status: 'emitido', numero: `N° 1/${ano}` });
      expect(emitida.pdf.status).toBe('pendente');
      const repetida = await requisitar(pedido);
      expect(repetida.status, repetida.corpo).toBe(200);
      expect(situacaoEmissaoSchema.parse(JSON.parse(repetida.corpo)).emissaoId).toBe(emitida.emissaoId);
      expect(await auditorias('dtc_emitida', alvo.documentoId)).toBe(1);
      await conferirSnapshotDtc(suite, emitida, dados);
      emitidas.set(tipo, emitida);
    }
    const numeracao = await banco().query<{ tipo: string; ultimo_numero: string; sufixo: string }>(
      'SELECT tipo, ultimo_numero::text, sufixo FROM documentos.numeracao ORDER BY tipo',
    );
    expect(numeracao.rows).toEqual([
      { tipo: 'DTC_COMISSIONADO', ultimo_numero: '1', sufixo: '' },
      { tipo: 'DTC_INSS', ultimo_numero: '1', sufixo: '' },
      { tipo: 'DTC_IPAM', ultimo_numero: '1', sufixo: '' },
    ]);
    const ipam = emitidas.get('DTC_IPAM');
    if (!ipam) throw new Error('Emissão IPAM ausente.');
    await expect(
      banco().query("UPDATE documentos.documento SET status = 'conferido' WHERE id = $1", [ipam.documentoId]),
    ).rejects.toBeDefined();
  });

  it('gera os quatro PDFs (DOF e três DTCs) nos máximos, sem corte de conteúdo', async () => {
    const dof = await prepararDofConferida();
    const respostaDof = await requisitar({
      metodo: 'POST',
      rota: `documentos/${dof.documentoId}/emitir`,
      sessao: sessao('coordenador'),
      chave: randomUUID(),
      corpo: { revisao: dof.revisao, provaFonte: dof.provaFonte },
    });
    expect(respostaDof.status, respostaDof.corpo).toBe(200);
    emitidas.set('DOF', situacaoEmissaoSchema.parse(JSON.parse(respostaDof.corpo)));

    await worker().ciclo();
    for (const [tipo, emitida] of emitidas) {
      const situacao = situacaoEmissaoSchema.parse(
        JSON.parse(
          (
            await requisitar({
              metodo: 'GET',
              rota: `emissoes/${emitida.emissaoId}`,
              sessao: sessao('coordenador'),
            })
          ).corpo,
        ),
      );
      expect(situacao.pdf, tipo).toMatchObject({ status: 'concluido', disponivel: true, erro: null });
    }

    await conferirPdfsNosMaximos(suite, emitidas);

    const baixado = await requisitar({
      metodo: 'GET',
      rota: `emissoes/${emitidas.get('DTC_INSS')?.emissaoId ?? ''}/pdf`,
      sessao: sessao('coordenador'),
    });
    expect(baixado.headers['content-disposition']).toMatch(
      /filename="PESSOA_INSS_FICTICIA_DTC-INSS_\d{4}-\d{2}-\d{2}\.pdf"/,
    );
  });

  it('lista as cinco últimas DTCs no histórico e copia uma emissão como novo rascunho', async () => {
    for (const nome of ['Pessoa Extra Um Fictícia', 'Pessoa Extra Dois Fictícia', 'Pessoa Extra Três Fictícia']) {
      const criado = await criarDtc('DTC_IPAM', nome, 1);
      await conferir(criado.id);
      const resposta = await emitirDtc(criado.id);
      expect(resposta.status, resposta.corpo).toBe(200);
    }
    await conferirHistoricoDtc(suite);
    const origem = emitidas.get('DTC_COMISSIONADO');
    if (!origem) throw new Error('Emissão Comissionado ausente.');
    await conferirRecusasDaCopiaDtc(suite, origem);
    const copia = await requisitar({
      metodo: 'POST',
      rota: `dtc/${origem.documentoId}/copia`,
      sessao: sessao('analista'),
      corpo: { confirmar: true },
    });
    expect(copia.status, copia.corpo).toBe(201);
    const resultado = resultadoCopiaEmitidoSchema.parse(JSON.parse(copia.corpo));
    expect(resultado.origemEmissaoId).toBe(origem.emissaoId);
    const aberto = await requisitar({
      metodo: 'GET',
      rota: `dtc/${resultado.documentoId}`,
      sessao: sessao('analista'),
    });
    expect(aberto.status, aberto.corpo).toBe(200);
    const rascunho = documentoDtcSchema.parse(JSON.parse(aberto.corpo));
    expect(rascunho).toMatchObject({ tipo: 'DTC_COMISSIONADO', status: 'rascunho' });
    expect(rascunho.conteudo.cargos).toHaveLength(3);
    expect(rascunho.conteudo.periodos).toHaveLength(4);
    const original = await banco().query('SELECT status FROM documentos.documento WHERE id = $1', [origem.documentoId]);
    expect(original.rows[0].status).toBe('emitido');
    const porCoordenador = await requisitar({
      metodo: 'POST',
      rota: `dtc/${origem.documentoId}/copia`,
      sessao: sessao('coordenador2'),
      corpo: { confirmar: true },
    });
    expect(porCoordenador.status, porCoordenador.corpo).toBe(201);
  });

  it('cancela DTC emitida somente por administrador', async () => {
    const alvo = emitidas.get('DTC_IPAM');
    const outro = emitidas.get('DTC_INSS');
    if (!alvo || !outro) throw new Error('Emissões ausentes.');
    const motivo = 'Cancelamento sintético de DTC por erro material';
    const rota = `documentos/${alvo.documentoId}/cancelar`;
    for (const quem of ['analista', 'coordenador']) {
      expect(
        (await requisitar({ metodo: 'POST', rota, sessao: sessao(quem), corpo: { motivo, confirmar: true } })).status,
      ).toBe(403);
    }
    const cancelado = await requisitar({
      metodo: 'POST',
      rota,
      sessao: sessao('admin'),
      corpo: { motivo, confirmar: true },
    });
    expect(cancelado.status, cancelado.corpo).toBe(200);
    expect(situacaoEmissaoSchema.parse(JSON.parse(cancelado.corpo))).toMatchObject({
      status: 'cancelado',
      numero: alvo.numero,
    });
    expect(
      (await requisitar({ metodo: 'POST', rota, sessao: sessao('admin'), corpo: { motivo, confirmar: true } })).status,
    ).toBe(409);
    const porAdmin = await requisitar({
      metodo: 'POST',
      rota: `documentos/${outro.documentoId}/cancelar`,
      sessao: sessao('admin'),
      corpo: { motivo, confirmar: true },
    });
    expect(porAdmin.status, porAdmin.corpo).toBe(200);
    const status = await banco().query<{ status: string }>(
      'SELECT status FROM documentos.documento WHERE id = ANY($1::uuid[]) ORDER BY status',
      [[alvo.documentoId, outro.documentoId]],
    );
    expect(status.rows.map((linha) => linha.status)).toEqual(['cancelado', 'cancelado']);
    const ipamNumeracao = await banco().query<{ ultimo_numero: string }>(
      "SELECT ultimo_numero::text FROM documentos.numeracao WHERE tipo = 'DTC_IPAM'",
    );
    expect(ipamNumeracao.rows).toEqual([{ ultimo_numero: '4' }]);
  });
});
