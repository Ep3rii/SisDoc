import { randomUUID, timingSafeEqual } from 'node:crypto';
import { type PoolClient } from 'pg';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { ProtetorDados } from '../seguranca/protecao-dados';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import { ConsultasDof } from './consulta-dof';
import { type LinhaRascunho, type RevisoesFonte } from './contexto-dof';
import { verificarPreconferenciaDof } from './preconferencia';
import { type Falha } from './resultado-transacao';

/**
 * Passo interno da conferência da DOF, no cliente da transação chamadora (R2): revalida a prova do relatório
 * da pré-conferência, recusa pendências, grava `conferencia_dof` com `conferido_por` = sessão e passa o
 * documento a `conferido` (revisão + 1). Usado pelo "Conferir" e pela emissão direta ("Emitir agora").
 * O insert não informa `conferido_em`: vale o padrão `clock_timestamp()` da coluna, base da regra do
 * "mesmo ato" (contracts/permissoes-e-emissao.md §6).
 */
export async function registrarConferenciaDof(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  ip: string,
  dependencias: { consulta: ConsultasDof; protetor: ProtetorDados },
  atual: LinhaRascunho,
  revisoes: RevisoesFonte,
  provaFonte: string,
  provaRelatorio: string,
  acao: { prefixoAuditoria: string; verbo: 'conferir' | 'emitir' },
): Promise<{ falha: Falha } | { revisao: number; conferidoEm: Date }> {
  const { verbo } = acao;
  // As recusas falam da ação que o operador pediu: "Conferir" ou "Emitir agora".
  const substantivo = verbo === 'emitir' ? 'a emissão' : 'a conferência';
  const rascunho = await dependencias.consulta.apresentar(cliente, atual);
  const relatorio = await verificarPreconferenciaDof(
    cliente,
    sessao,
    ip,
    rascunho,
    atual.regra_atual,
    dependencias.protetor,
    provaFonte,
  );
  if (!relatorio.provaRelatorio) throw new Error('Relatório vinculado à prévia não possui prova.');
  // A prova vem antes dos bloqueios: um relatório alterado não pode ser julgado pelas pendências atuais.
  if (!provaRelatorioConfere(provaRelatorio, relatorio.provaRelatorio)) {
    return recusarConferencia(
      { cliente, sessao, ip, atual, acao },
      '_relatorio_alterado',
      `As pendências ou os avisos mudaram. Verifique-os novamente antes de ${verbo}.`,
    );
  }
  if (relatorio.bloqueios.length > 0) {
    return recusarConferencia(
      { cliente, sessao, ip, atual, acao },
      '_com_pendencias',
      `Há pendências que impedem ${substantivo}. Consulte o relatório e corrija-as.`,
    );
  }
  return gravarConferenciaDof(cliente, sessao, atual, revisoes, relatorio.avisos);
}

/** Audita a recusa com o prefixo da ação pedida (conferir ou emitir agora) e a devolve como resultado. */
async function recusarConferencia(
  recusa: {
    cliente: PoolClient;
    sessao: SessaoAutenticada;
    ip: string;
    atual: LinhaRascunho;
    acao: { prefixoAuditoria: string };
  },
  sufixo: '_relatorio_alterado' | '_com_pendencias',
  mensagem: string,
): Promise<{ falha: Falha }> {
  const { cliente, sessao, ip, atual } = recusa;
  const { prefixoAuditoria } = recusa.acao;
  await auditarConsultaFuncional(
    cliente,
    sessao,
    `${prefixoAuditoria}${sufixo}`,
    'documento',
    atual.id,
    atual.pessoa_id,
    ip,
  );
  return { falha: { tipo: 'conflito', mensagem } };
}

/** Comparação em tempo constante; comprimentos diferentes já recusam (timingSafeEqual exige o mesmo tamanho). */
function provaRelatorioConfere(recebida: string, esperada: string): boolean {
  const bytesRecebidos = Buffer.from(recebida, 'hex');
  const bytesEsperados = Buffer.from(esperada, 'hex');
  return bytesRecebidos.length === bytesEsperados.length && timingSafeEqual(bytesRecebidos, bytesEsperados);
}

/** Grava a conferência com a revisão seguinte do documento e passa o documento a `conferido` no mesmo instante. */
async function gravarConferenciaDof(
  cliente: PoolClient,
  sessao: SessaoAutenticada,
  atual: LinhaRascunho,
  revisoes: RevisoesFonte,
  avisos: { codigo: string }[],
): Promise<{ revisao: number; conferidoEm: Date }> {
  const id = atual.id;
  const conferenciaId = randomUUID();
  await cliente.query(
    `
    INSERT INTO documentos.conferencia_dof
      (id, documento_id, revisao_documento, revisao_pessoa, revisao_vinculo, conferido_por, avisos)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
  `,
    [
      conferenciaId,
      id,
      atual.revisao + 1,
      revisoes.pessoa_revisao,
      revisoes.vinculo_revisao,
      sessao.usuario.id,
      avisos.map((aviso) => aviso.codigo),
    ],
  );
  const atualizado = await cliente.query<{ revisao: number; conferido_em: Date }>(
    `
    UPDATE documentos.documento SET status = 'conferido', conferido_por = $2,
      conferido_em = (SELECT conferido_em FROM documentos.conferencia_dof WHERE id = $3),
      atualizado_por = $2, atualizado_em = now(), revisao = revisao + 1
    WHERE id = $1 AND status = 'rascunho' AND revisao = $4
    RETURNING revisao, conferido_em
  `,
    [id, sessao.usuario.id, conferenciaId, atual.revisao],
  );
  if (!atualizado.rows[0]) throw new Error('A transição para conferido não pôde ser registrada.');
  return { revisao: atualizado.rows[0].revisao, conferidoEm: atualizado.rows[0].conferido_em };
}
