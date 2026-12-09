import { ServiceUnavailableException } from '@nestjs/common';
import { REGRAS_PLANILHA } from '@sisdoc/calculo';
import type { ConteudoDtc, ResultadoCalculoDtc, TipoDtc } from '@sisdoc/contratos';
import { TEMPLATES_OFICIAIS } from '@sisdoc/templates';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import type { EscritaDof } from '../escrita-dof';
import { mudancasConteudoDtc } from './regras-dtc';

/** Dados de um rascunho novo de DTC (criação ou cópia de emissão), já calculado. */
export type NovoRascunhoDtc = {
  tipo: TipoDtc;
  pessoaId: string;
  vinculoId: string;
  conteudo: ConteudoDtc;
  resultado: ResultadoCalculoDtc;
  motivo: string;
};

/** Nova revisão do rascunho: conteúdo e cálculo cifrados, gravados só se a revisão lida ainda for a atual. */
export type AtualizacaoDtc = {
  id: string;
  conteudo: ConteudoDtc;
  resultado: ResultadoCalculoDtc;
  usuarioId: string;
  revisaoLida: number;
};

async function inserirPeriodosDtc(cliente: PoolClient, documentoId: string, conteudo: ConteudoDtc): Promise<void> {
  for (const [indice, periodo] of conteudo.periodos.entries()) {
    await cliente.query(
      `
        INSERT INTO documentos.documento_periodo (id, documento_id, ordem, inicio, fim, categoria, cargo)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [randomUUID(), documentoId, indice + 1, periodo.inicio, periodo.fim, periodo.categoria, periodo.cargo],
    );
  }
}

async function inserirCargosDtc(cliente: PoolClient, documentoId: string, conteudo: ConteudoDtc): Promise<void> {
  for (const [indice, cargo] of conteudo.cargos.entries()) {
    await cliente.query(
      `
        INSERT INTO documentos.documento_cargo_comissionado (
          id, documento_id, ordem, cargo, decreto_nomeacao, publicacao_nomeacao, data_entrada_exercicio,
          decreto_exoneracao, publicacao_exoneracao, data_encerramento
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `,
      [
        randomUUID(),
        documentoId,
        indice + 1,
        cargo.cargo,
        cargo.decretoNomeacao,
        cargo.publicacaoNomeacao,
        cargo.dataEntradaExercicio,
        cargo.decretoExoneracao,
        cargo.publicacaoExoneracao,
        cargo.dataEncerramento,
      ],
    );
  }
}

/** Substitui períodos e cargos atomicamente na transação existente, mantendo sua ordem explícita. */
export async function gravarFilhosDtc(cliente: PoolClient, documentoId: string, conteudo: ConteudoDtc): Promise<void> {
  await cliente.query('DELETE FROM documentos.documento_periodo WHERE documento_id = $1', [documentoId]);
  await cliente.query('DELETE FROM documentos.documento_cargo_comissionado WHERE documento_id = $1', [documentoId]);
  await inserirPeriodosDtc(cliente, documentoId, conteudo);
  await inserirCargosDtc(cliente, documentoId, conteudo);
}

/** Consulta admissão apenas quando o vínculo pertence à pessoa informada. */
export async function consultarAdmissaoDoVinculo(
  cliente: PoolClient,
  pessoaId: string,
  vinculoId: string,
): Promise<{ admissao: string | null } | undefined> {
  const consulta = await cliente.query<{ admissao: string | null }>(
    `
      SELECT to_char(data_admissao, 'YYYY-MM-DD') AS admissao FROM nucleo.vinculo WHERE id = $1 AND pessoa_id = $2
    `,
    [vinculoId, pessoaId],
  );
  return consulta.rows[0];
}

/** Exige modelo do tipo e configuração exata da regra vigente antes da criação. */
export async function versoesVigentesDtc(
  cliente: PoolClient,
  tipo: TipoDtc,
): Promise<{ template_id: string; regra_id: string }> {
  const versoes = await cliente.query<{ template_id: string; regra_id: string }>(
    `
      SELECT t.id AS template_id, r.id AS regra_id
      FROM documentos.template_versao t CROSS JOIN documentos.regra_versao r
      WHERE t.tipo = $1 AND t.versao = $2 AND r.codigo = $3 AND r.versao = $4 AND r.configuracao = $5::jsonb
    `,
    [tipo, TEMPLATES_OFICIAIS[tipo], REGRAS_PLANILHA.codigo, REGRAS_PLANILHA.versao, JSON.stringify(REGRAS_PLANILHA)],
  );
  const versao = versoes.rows[0];
  if (!versao) throw new ServiceUnavailableException('As versões de cálculo e modelo da DTC não estão disponíveis.');
  return versao;
}

/** Grava rascunho, processo, filhos e ajustes de criação em uma única transação. */
export async function inserirRascunhoDtc(
  cliente: PoolClient,
  escrita: EscritaDof,
  sessao: SessaoAutenticada,
  novo: NovoRascunhoDtc,
): Promise<string> {
  const versao = await versoesVigentesDtc(cliente, novo.tipo);
  const id = randomUUID();
  await cliente.query(
    `
      INSERT INTO documentos.documento (
        id, tipo, pessoa_id, vinculo_id, entrada_cifrada, resultado_calculo_cifrado,
        template_versao_id, regra_versao_id, criado_por, atualizado_por
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
    `,
    [
      id,
      novo.tipo,
      novo.pessoaId,
      novo.vinculoId,
      escrita.cifrar('documento', id, 'entrada_cifrada', { ...novo.conteudo, processo: null }),
      escrita.cifrar('documento', id, 'resultado_calculo_cifrado', novo.resultado),
      versao.template_id,
      versao.regra_id,
      sessao.usuario.id,
    ],
  );
  if (novo.conteudo.processo) {
    await cliente.query('UPDATE documentos.documento SET processo_cifrado = $2 WHERE id = $1', [
      id,
      escrita.cifrar('documento', id, 'processo_cifrado', novo.conteudo.processo),
    ]);
  }
  await gravarFilhosDtc(cliente, id, novo.conteudo);
  await escrita.registrarAjustes(cliente, id, sessao.usuario.id, novo.motivo, mudancasConteudoDtc(null, novo.conteudo));
  return id;
}

/** Substitui os filhos e grava a nova revisão; outra revisão gravada no meio do caminho é erro interno. */
export async function gravarAtualizacaoDtc(
  cliente: PoolClient,
  escrita: EscritaDof,
  atualizacao: AtualizacaoDtc,
): Promise<void> {
  const { id, conteudo } = atualizacao;
  await gravarFilhosDtc(cliente, id, conteudo);
  const atualizado = await cliente.query(
    `
        UPDATE documentos.documento SET entrada_cifrada = $2, resultado_calculo_cifrado = $3, processo_cifrado = $4,
          atualizado_por = $5, atualizado_em = now(), revisao = revisao + 1
        WHERE id = $1 AND status = 'rascunho' AND revisao = $6
      `,
    [
      id,
      escrita.cifrar('documento', id, 'entrada_cifrada', { ...conteudo, processo: null }),
      escrita.cifrar('documento', id, 'resultado_calculo_cifrado', atualizacao.resultado),
      conteudo.processo ? escrita.cifrar('documento', id, 'processo_cifrado', conteudo.processo) : null,
      atualizacao.usuarioId,
      atualizacao.revisaoLida,
    ],
  );
  if (atualizado.rowCount !== 1) throw new Error('A atualização da DTC não pôde ser registrada.');
}
