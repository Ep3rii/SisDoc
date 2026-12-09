import type { EmitirDtc, SituacaoEmissao } from '@sisdoc/contratos';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import { tentarBloqueioFonte } from '../contexto-dof';
import { consultarSituacaoEmissao, MENSAGEM_SEM_APROVACAO } from '../emissoes';
import { REVISAO_MAXIMA } from '../encaminhamento-documento';
import { FalhaComDesfazimento, type Falha, type Tentativa } from '../resultado-transacao';
import { registrarConferenciaDtc } from './conferencia-dtc';
import type { LinhaDtc, RevisoesFonte } from './consulta-dtc';
import type { ContextoOperacaoDtc, DependenciasDtc } from './dependencias-dtc';
import { consultarAprovacaoDtc, emitirConferidaDtc } from './emissao-conferida-dtc';
import { falhaDtc, MENSAGEM_FONTE_NAO_VALIDADA } from './recusas-dtc';
import { regraEncaminhamento } from './regras-dtc';

/** DTC localizada para emitir: a conferida ou, na emissão direta, o rascunho do emitente. */
type DtcParaEmissao = { linha: LinhaDtc; direta: boolean };

/** Reconhece repetição oficial do mesmo emitente/documento; reutilização incompatível é conflito auditado. */
async function emissaoDtcPorChave(
  contexto: ContextoOperacaoDtc,
  id: string,
  chave: string,
): Promise<Tentativa<SituacaoEmissao> | undefined> {
  const { cliente, sessao, ip } = contexto;
  const consulta = await cliente.query<{ id: string; documento_id: string; emitido_por: string; oficial: boolean }>(
    `
      SELECT e.id, e.documento_id, e.emitido_por,
        EXISTS (SELECT 1 FROM documentos.emissao_aprovacao a WHERE a.emissao_id = e.id) AS oficial
      FROM documentos.emissao e WHERE e.chave_idempotencia = $1
    `,
    [chave],
  );
  const existente = consulta.rows[0];
  if (!existente) return undefined;
  if (existente.documento_id !== id || existente.emitido_por !== sessao.usuario.id || !existente.oficial) {
    await auditarConsultaFuncional(cliente, sessao, 'emissao_dtc_chave_reutilizada', 'documento', id, null, ip);
    return falhaDtc(
      'conflito',
      'A chave de idempotência já foi usada em outra emissão. Reabra a DTC e tente novamente.',
    );
  }
  await auditarConsultaFuncional(cliente, sessao, 'emissao_dtc_repetida', 'emissao', existente.id, null, ip);
  return { valor: await consultarSituacaoEmissao(cliente, existente.id) };
}

/**
 * Conferida: o analista só a própria (regra de linha da consulta); o coordenador, qualquer uma. Emissão direta
 * ("Emitir agora", R2): o rascunho do próprio emitente ou, desde a fatia 3, o encaminhado a ele.
 */
async function localizarDtcParaEmissao(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
): Promise<DtcParaEmissao | undefined> {
  const { cliente, sessao } = contexto;
  const conferida = await dependencias.consulta.linha(cliente, sessao, id, {
    estados: ['conferido'],
    bloquear: 'alteracao',
  });
  if (conferida) return { linha: conferida, direta: false };
  const rascunho = await dependencias.consulta.linha(cliente, sessao, id, {
    estados: ['rascunho'],
    bloquear: 'alteracao',
  });
  const doEmitente =
    rascunho && (rascunho.criado_por === sessao.usuario.id || rascunho.destinatario_id === sessao.usuario.id);
  return doEmitente ? { linha: rascunho, direta: true } : undefined;
}

/**
 * Recusas comuns às duas emissões, na ordem: autor com encaminhamento (direta), revisão confirmada (direta),
 * revisão, lock da fonte e prova da prévia. Devolve as revisões da fonte lidas para a prova.
 */
async function validarEmissaoDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  dados: EmitirDtc,
  localizada: DtcParaEmissao & { regra: 'livre' | 'autor' },
): Promise<{ falha: Falha } | { revisoes: RevisoesFonte }> {
  const { cliente, sessao, ip } = contexto;
  const { linha, direta } = localizada;
  if (localizada.regra === 'autor' && direta) {
    // P6: recolher sozinho esconderia um ato com motivo obrigatório; o autor retira antes de emitir direto. Conferida
    // pelo destinatário com o encaminhamento aberto, o autor também emite, como na DOF (decisão de 29/11/2026).
    await auditarConsultaFuncional(cliente, sessao, 'emissao_dtc_encaminhada', 'documento', id, linha.pessoa_id, ip);
    return falhaDtc('conflito', 'Retire o encaminhamento antes de emitir.');
  }
  if (direta && dados.revisaoConfirmada !== true) {
    await auditarConsultaFuncional(
      cliente,
      sessao,
      'emissao_dtc_direta_sem_revisao',
      'documento',
      id,
      linha.pessoa_id,
      ip,
    );
    return falhaDtc('invalido', 'Revise a prévia e confirme antes de emitir.');
  }
  if (linha.revisao !== dados.revisao || (direta && linha.revisao === REVISAO_MAXIMA)) {
    return falhaDtc('conflito', 'A revisão da DTC mudou. Reabra a lista de conferidos antes de emitir.');
  }
  if (!(await tentarBloqueioFonte(cliente))) {
    return falhaDtc('conflito', 'A fonte está sendo atualizada. Aguarde e tente emitir novamente.');
  }
  const revisoes = await dependencias.consulta.consultarRevisoesFonte(cliente, linha);
  if (!dependencias.consulta.fonteCorresponde(linha, revisoes, dados.provaFonte)) {
    await auditarConsultaFuncional(cliente, sessao, 'emissao_dtc_fonte_alterada', 'documento', id, linha.pessoa_id, ip);
    return falhaDtc('conflito', 'A fonte ou a revisão mudou desde a prévia. Reabra a prévia antes de emitir.');
  }
  return { revisoes };
}

/**
 * Emissão direta: toda recusa possível vem antes de gravar a conferência do emitente (nenhuma DTC fica conferida
 * sem emissão). Devolve a DTC relida já conferida e travada.
 */
async function prepararEmissaoDireta(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  linha: LinhaDtc,
  revisoesPrevia: RevisoesFonte,
): Promise<{ falha: Falha } | { linha: LinhaDtc }> {
  const { cliente, sessao, ip } = contexto;
  const { consulta } = dependencias;
  const previa = consulta.apresentar(linha);
  if (previa.pendencias.length > 0 || !previa.conteudo.processo) {
    await auditarConsultaFuncional(cliente, sessao, 'emissao_dtc_com_pendencias', 'documento', id, linha.pessoa_id, ip);
    return falhaDtc('conflito', `Há pendências que impedem a emissão. ${previa.pendencias.join(' ')}`.trim());
  }
  if ('erro' in (await consulta.lerFonte(cliente, linha))) return falhaDtc('conflito', MENSAGEM_FONTE_NAO_VALIDADA);
  if (!(await consultarAprovacaoDtc(cliente, id, linha.tipo))) {
    await auditarConsultaFuncional(
      cliente,
      sessao,
      'emissao_dtc_bloqueada_sem_aprovacao',
      'documento',
      id,
      linha.pessoa_id,
      ip,
    );
    return falhaDtc('conflito', MENSAGEM_SEM_APROVACAO);
  }
  await registrarConferenciaDtc(dependencias, cliente, sessao, { linha, revisoes: revisoesPrevia, documento: previa });
  await auditarConsultaFuncional(cliente, sessao, 'dtc_conferida', 'documento', id, linha.pessoa_id, ip, {
    direta: true,
  });
  const conferida = await consulta.linha(cliente, sessao, id, { estados: ['conferido'], bloquear: 'alteracao' });
  if (!conferida) throw new Error('DTC conferida na emissão direta não pôde ser recuperada.');
  return { linha: conferida };
}

/**
 * Uma tentativa completa de emissão, dentro da transação aberta pela fachada. Na emissão direta, uma recusa da
 * emissão da conferida desfaz a conferência gravada (FalhaComDesfazimento).
 */
export async function executarEmissaoDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  id: string,
  chave: string,
  dados: EmitirDtc,
): Promise<Tentativa<SituacaoEmissao>> {
  const { cliente, sessao, ip } = contexto;
  const repetida = await emissaoDtcPorChave(contexto, id, chave);
  if (repetida) return repetida;
  const localizada = await localizarDtcParaEmissao(dependencias, contexto, id);
  const regra = localizada ? regraEncaminhamento(contexto.sessao, localizada.linha) : 'outro';
  if (!localizada || regra === 'outro') {
    const concorrente = await emissaoDtcPorChave(contexto, id, chave);
    if (concorrente) return concorrente;
    await auditarConsultaFuncional(cliente, sessao, 'emissao_dtc_nao_encontrada', 'documento', id, null, ip);
    return falhaDtc('nao_encontrado', 'Documento não encontrado.');
  }
  const { direta } = localizada;
  const validacao = await validarEmissaoDtc(dependencias, contexto, id, dados, { ...localizada, regra });
  if ('falha' in validacao) return validacao;
  let linha = localizada.linha;
  let revisoes = validacao.revisoes;
  if (direta) {
    const preparo = await prepararEmissaoDireta(dependencias, contexto, id, linha, revisoes);
    if ('falha' in preparo) return preparo;
    linha = preparo.linha;
    revisoes = await dependencias.consulta.consultarRevisoesFonte(contexto.cliente, linha);
  }
  const resultado = await emitirConferidaDtc(dependencias, contexto, { id, chave, linha, revisoes, direta });
  if (direta && 'falha' in resultado) throw new FalhaComDesfazimento(resultado.falha);
  return resultado;
}
