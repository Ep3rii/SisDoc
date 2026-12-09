import {
  resultadoTransicaoDtcSchema,
  type ConferirDtc,
  type DocumentoDtc,
  type ResultadoTransicaoDtc,
} from '@sisdoc/contratos';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import { tentarBloqueioFonte } from '../contexto-dof';
import { revisaoRecusada } from '../rascunhos/guardas-rascunho';
import type { Falha, Tentativa } from '../resultado-transacao';
import type { LinhaDtc, RevisoesFonte } from './consulta-dtc';
import type { ContextoOperacaoDtc, DependenciasDtc } from './dependencias-dtc';
import { falhaDtc, MENSAGEM_FONTE_NAO_VALIDADA } from './recusas-dtc';
import { regraEncaminhamento } from './regras-dtc';

/** O que a conferência validou e grava em seguida. */
export type ConferenciaValidada = { linha: LinhaDtc; revisoes: RevisoesFonte; documento: DocumentoDtc };

async function recusarConferenciaNaoEncontrada(contexto: ContextoOperacaoDtc, id: string): Promise<{ falha: Falha }> {
  const { cliente, sessao, ip } = contexto;
  await auditarConsultaFuncional(cliente, sessao, 'conferencia_dtc_nao_encontrada', 'documento', id, null, ip);
  return falhaDtc('nao_encontrado', 'Rascunho de DTC não encontrado para conferência.');
}

/**
 * Recusas da conferência, na ordem: rascunho visível, encaminhamento, revisão, lock da fonte, prova da prévia,
 * pendências e leitura da fonte.
 */
async function validarConferenciaDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  dados: ConferirDtc,
): Promise<{ falha: Falha } | ConferenciaValidada> {
  const { cliente, sessao, ip } = contexto;
  const { consulta } = dependencias;
  const linha = await consulta.linha(cliente, sessao, id, { estados: ['rascunho'], bloquear: 'alteracao' });
  if (!linha) return recusarConferenciaNaoEncontrada(contexto, id);
  const regra = regraEncaminhamento(sessao, linha);
  if (regra === 'outro') return recusarConferenciaNaoEncontrada(contexto, id);
  if (regra === 'autor') return falhaDtc('conflito', 'Retire o encaminhamento antes de conferir.');
  if (revisaoRecusada(linha, dados.revisao)) {
    return falhaDtc('conflito', 'A revisão do rascunho mudou ou atingiu o limite. Reabra a prévia antes de conferir.');
  }
  if (!(await tentarBloqueioFonte(cliente))) {
    return falhaDtc('conflito', 'A fonte está sendo atualizada. Aguarde e tente novamente.');
  }
  const revisoes = await consulta.consultarRevisoesFonte(cliente, linha);
  if (!consulta.fonteCorresponde(linha, revisoes, dados.provaFonte)) {
    await auditarConsultaFuncional(
      cliente,
      sessao,
      'conferencia_dtc_fonte_alterada',
      'documento',
      id,
      linha.pessoa_id,
      ip,
    );
    return falhaDtc('conflito', 'A fonte mudou desde a prévia. Feche e reabra a prévia antes de conferir.');
  }
  const documento = consulta.apresentar(linha);
  if (documento.pendencias.length > 0) {
    await auditarConsultaFuncional(
      cliente,
      sessao,
      'conferencia_dtc_com_pendencias',
      'documento',
      id,
      linha.pessoa_id,
      ip,
    );
    return falhaDtc('conflito', `Há pendências que impedem a conferência. ${documento.pendencias.join(' ')}`);
  }
  const leitura = await consulta.lerFonte(cliente, linha);
  if ('erro' in leitura) return falhaDtc('conflito', MENSAGEM_FONTE_NAO_VALIDADA);
  return { linha, revisoes, documento };
}

/**
 * Passo interno da conferência da DTC, no cliente da transação chamadora (R2): grava a prova da fonte da nova
 * revisão (registrarAjustes), a `conferencia_dtc` com `conferido_por` = sessão e a transição para conferido.
 * O insert não informa `conferido_em` (padrão clock_timestamp(), regra do "mesmo ato").
 */
export async function registrarConferenciaDtc(
  dependencias: DependenciasDtc,
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  conferencia: ConferenciaValidada,
): Promise<number> {
  const { linha, revisoes, documento } = conferencia;
  const conferenciaId = randomUUID();
  const prova = dependencias.consulta.assinarFonte({ ...linha, revisao: linha.revisao + 1 }, revisoes).toString('hex');
  await dependencias.escrita.registrarAjustes(
    cliente,
    linha.id,
    sessao.usuario.id,
    'Prova da fonte validada na conferência de DTC.',
    [{ campo: `dtc.provaFonte.${linha.revisao + 1}`, anterior: null, novo: prova }],
  );
  await cliente.query(
    `
      INSERT INTO documentos.conferencia_dtc
        (id, documento_id, revisao_documento, revisao_pessoa, revisao_vinculo, conferido_por, avisos)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `,
    [
      conferenciaId,
      linha.id,
      linha.revisao + 1,
      revisoes.pessoa_revisao,
      revisoes.vinculo_revisao,
      sessao.usuario.id,
      [...new Set(documento.resultado.avisos.map((aviso) => aviso.codigo))].slice(0, 40),
    ],
  );
  const atualizado = await cliente.query<{ revisao: number }>(
    `
      UPDATE documentos.documento SET status = 'conferido', conferido_por = $2,
        conferido_em = (SELECT conferido_em FROM documentos.conferencia_dtc WHERE id = $3),
        atualizado_por = $2, atualizado_em = now(), revisao = revisao + 1
      WHERE id = $1 AND status = 'rascunho' AND revisao = $4
      RETURNING revisao
    `,
    [linha.id, sessao.usuario.id, conferenciaId, linha.revisao],
  );
  if (!atualizado.rows[0]) throw new Error('A transição para conferido não pôde ser registrada.');
  return atualizado.rows[0].revisao;
}

/** Confere somente revisão e fonte correspondentes à prévia, registrando prova da nova revisão. */
export async function conferirDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  dados: ConferirDtc,
): Promise<Tentativa<ResultadoTransicaoDtc>> {
  const { cliente, sessao, ip } = contexto;
  const validacao = await validarConferenciaDtc(dependencias, contexto, id, dados);
  if ('falha' in validacao) return validacao;
  const revisao = await registrarConferenciaDtc(dependencias, contexto.cliente, contexto.sessao, validacao);
  await auditarConsultaFuncional(cliente, sessao, 'dtc_conferida', 'documento', id, validacao.linha.pessoa_id, ip);
  return { valor: resultadoTransicaoDtcSchema.parse({ documentoId: id, revisao, status: 'conferido' }) };
}
