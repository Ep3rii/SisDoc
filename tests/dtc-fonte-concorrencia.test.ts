// DTCs: a prova da fonte cobre pessoa e vínculo, e a escrita concorrente no histórico do vínculo gera conflito na
// conferência e na emissão. A suíte começa com as aprovações da DOF e das três DTCs.
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { situacaoEmissaoSchema, snapshotEmissaoDtcSchema } from '@sisdoc/contratos';
import type { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { CHAVE_BLOQUEIO_FONTE_DOF } from '../apps/api/dist/esquema/constantes.js';
import { usarSuiteDtc } from './apoio/suite-dtc';

/** Espera até 100 consultas, de 10 em 10 ms, a conexão do pid ficar presa num lock; devolve se ficou. */
async function aguardarEsperaPorLock(banco: Client, pid: number): Promise<boolean> {
  for (let tentativa = 0; tentativa < 100; tentativa += 1) {
    const aguardando = (
      await banco.query<{ esperando: boolean }>(
        "SELECT wait_event_type = 'Lock' AS esperando FROM pg_stat_activity WHERE pid = $1",
        [pid],
      )
    ).rows[0].esperando;
    if (aguardando) return true;
    await esperar(10);
  }
  return false;
}

describe('DTC IPAM, Comissionado e INSS de ponta a ponta', () => {
  const {
    api,
    banco,
    requisitar,
    sessao,
    criarDtc,
    previa,
    conferir,
    emitirDtc,
    auditorias,
    chaveVinculo,
    inserirHistorico,
  } = usarSuiteDtc({ aprovacoes: true });

  // R6: a DTC IPAM não lê períodos da base; a prova da fonte cobre pessoa e vínculo, e o vínculo
  // muda de revisão sempre que um registro do seu histórico entra, muda ou sai.
  it.each(['insercao', 'alteracao', 'remocao', 'pessoa'] as const)(
    '%s na fonte invalida prova antiga e emissão mesmo com prévia nova',
    async (mudanca) => {
      const criado = await criarDtc('DTC_IPAM', `Pessoa revisão fonte ${mudanca} fictícia`, 1);
      const historicoId = await inserirHistorico(banco(), criado.vinculoId, '1990-01-01');
      const antiga = await previa(criado.id);
      expect(antiga.fonte.periodosIpam).toEqual([]);
      if (mudanca === 'insercao') {
        await inserirHistorico(banco(), criado.vinculoId, '1991-01-01');
      } else if (mudanca === 'alteracao') {
        await banco().query("UPDATE nucleo.historico_funcional SET data_fim = '1990-01-30' WHERE id = $1", [
          historicoId,
        ]);
      } else if (mudanca === 'remocao') {
        await banco().query('DELETE FROM nucleo.historico_funcional WHERE id = $1', [historicoId]);
      } else {
        await banco().query(
          "UPDATE nucleo.pessoa SET end_bairro = 'Bairro fictício', revisao_fonte = revisao_fonte + 1 WHERE id = $1",
          [criado.pessoaId],
        );
      }
      const atual = await previa(criado.id);
      expect(atual.fonte.provaFonte).not.toBe(antiga.fonte.provaFonte);
      const conflito = await requisitar({
        metodo: 'POST',
        rota: `dtc/${criado.id}/conferir`,
        sessao: sessao('coordenador'),
        corpo: { revisao: antiga.documento.revisao, provaFonte: antiga.fonte.provaFonte, confirmar: true },
      });
      expect(conflito.status, conflito.corpo).toBe(409);
      expect(await auditorias('conferencia_dtc_fonte_alterada', criado.id)).toBe(1);
      await conferir(criado.id);
      const conferida = await previa(criado.id);
      expect(conferida.fonteSelecionadaAlterada).toBe(false);
      await inserirHistorico(banco(), criado.vinculoId, '1992-01-01');
      const renovada = await previa(criado.id);
      expect(renovada.fonteSelecionadaAlterada).toBe(true);
      for (const provaFonte of [conferida.fonte.provaFonte, renovada.fonte.provaFonte]) {
        const emissao = await requisitar({
          metodo: 'POST',
          rota: `dtc/${criado.id}/emitir`,
          sessao: sessao('coordenador'),
          chave: randomUUID(),
          corpo: { revisao: renovada.documento.revisao, provaFonte },
        });
        expect(emissao.status, emissao.corpo).toBe(409);
      }
      expect(
        (
          await banco().query('SELECT count(*)::int AS total FROM documentos.emissao WHERE documento_id = $1', [
            criado.id,
          ])
        ).rows[0].total,
      ).toBe(0);
      const devolvida = await requisitar({
        metodo: 'POST',
        rota: `dtc/${criado.id}/devolver`,
        sessao: sessao('coordenador2'),
        corpo: { revisao: renovada.documento.revisao, motivo: 'Reconferência da fonte fictícia alterada' },
      });
      expect(devolvida.status, devolvida.corpo).toBe(200);
      await conferir(criado.id, 'coordenador');
      expect((await previa(criado.id, 'coordenador')).fonteSelecionadaAlterada).toBe(false);
      const emitida = await emitirDtc(criado.id, 'coordenador');
      expect(emitida.status, emitida.corpo).toBe(200);
      const resultado = situacaoEmissaoSchema.parse(JSON.parse(emitida.corpo));
      const gravado = await banco().query('SELECT snapshot_cifrado FROM documentos.emissao WHERE id = $1', [
        resultado.emissaoId,
      ]);
      const snapshot = snapshotEmissaoDtcSchema.parse(
        JSON.parse(
          api()
            .protetor.decifrar(gravado.rows[0].snapshot_cifrado, {
              schema: 'documentos',
              tabela: 'emissao',
              registroId: resultado.emissaoId,
              campo: 'snapshot_cifrado',
            })
            .toString('utf8'),
        ),
      );
      expect(snapshot.fonte.periodosIpam).toEqual([]);
      expect(snapshot.fonte).toMatchObject({ numeroVinculo: 1, situacao: 'ATIVO' });
    },
  );

  it.each(['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] as const)(
    'retorna conflito na conferência e emissão durante %s concorrente no histórico do vínculo',
    async (operacao) => {
      const rascunho = await criarDtc('DTC_IPAM', `Pessoa concorrência ${operacao} fictícia`, 1);
      const alvo = await criarDtc('DTC_IPAM', `Pessoa emissão concorrência ${operacao} fictícia`, 1);
      await inserirHistorico(banco(), rascunho.vinculoId, '1990-01-01');
      const antiga = await previa(rascunho.id);
      await conferir(alvo.id);
      const conferida = await previa(alvo.id);
      const escritor = await api().conectar('migrador');
      const { matricula, numero } = await chaveVinculo(rascunho.vinculoId);
      try {
        await escritor.query('BEGIN');
        if (operacao === 'INSERT') {
          await inserirHistorico(escritor, rascunho.vinculoId, '1991-01-01');
        } else if (operacao === 'UPDATE') {
          await escritor.query(
            "UPDATE nucleo.historico_funcional SET data_fim = '1990-01-30' WHERE matricula = $1 AND numero_vinculo = $2",
            [matricula, numero],
          );
        } else if (operacao === 'DELETE') {
          await escritor.query('DELETE FROM nucleo.historico_funcional WHERE matricula = $1 AND numero_vinculo = $2', [
            matricula,
            numero,
          ]);
        } else {
          await escritor.query('TRUNCATE nucleo.historico_funcional');
        }
        const conflito = await requisitar({
          metodo: 'POST',
          rota: `dtc/${rascunho.id}/conferir`,
          sessao: sessao('coordenador'),
          corpo: { revisao: antiga.documento.revisao, provaFonte: antiga.fonte.provaFonte, confirmar: true },
        });
        expect(conflito.status, conflito.corpo).toBe(409);
        const emissao = await requisitar({
          metodo: 'POST',
          rota: `dtc/${alvo.id}/emitir`,
          sessao: sessao('coordenador'),
          chave: randomUUID(),
          corpo: { revisao: conferida.documento.revisao, provaFonte: conferida.fonte.provaFonte },
        });
        expect(emissao.status, emissao.corpo).toBe(409);
      } finally {
        await escritor.query('ROLLBACK');
        await escritor.end();
      }
      await conferir(rascunho.id);
      expect((await previa(alvo.id)).fonteSelecionadaAlterada).toBe(false);
    },
  );

  it('mantém a escrita no histórico em espera até o commit da conferência feita pela conexão da aplicação', async () => {
    const criado = await criarDtc('DTC_IPAM', 'Pessoa bloqueio até o commit fictícia', 1);
    const historicoId = await inserirHistorico(banco(), criado.vinculoId, '1990-01-01');
    const leitor = await api().pool.connect();
    const escritor = await api().conectar('migrador');
    let alteracao: Promise<unknown> | undefined;
    try {
      await leitor.query('BEGIN');
      expect(
        (
          await leitor.query<{ obtido: boolean }>('SELECT pg_try_advisory_xact_lock_shared($1, $2) AS obtido', [
            ...CHAVE_BLOQUEIO_FONTE_DOF,
          ])
        ).rows[0].obtido,
      ).toBe(true);
      const pid = (await escritor.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      alteracao = escritor.query("UPDATE nucleo.historico_funcional SET data_fim = '1990-01-30' WHERE id = $1", [
        historicoId,
      ]);
      expect(await aguardarEsperaPorLock(banco(), pid)).toBe(true);
      await leitor.query('COMMIT');
      await alteracao;
    } finally {
      await leitor.query('ROLLBACK');
      if (alteracao) await alteracao;
      leitor.release();
      await escritor.end();
    }
  });
});
