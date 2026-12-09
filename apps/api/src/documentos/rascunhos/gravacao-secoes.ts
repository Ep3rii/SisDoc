import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import type { CodigoBlocoDof, RascunhoDof, ResultadoCalculoDof, SolicitarCalculoDof } from '@sisdoc/contratos';
import { DatabaseError, type PoolClient } from 'pg';
import { VERSAO_BLOCO_VAZIO } from '../../esquema/constantes';
import type { EscritaDof } from '../escrita-dof';
import type { DependenciasRascunho, OperacaoRascunho } from './dependencias-rascunho';
import { lerRascunhoEditavel } from './guardas-rascunho';
import type { BlocoDof, PlanoBlocos } from './secoes-rascunho';

export type BlocoNovo = { bloco: BlocoDof; ordem: number };

/** Grava entrada e resultado; a confirmação do início só é zerada aqui, quando o cálculo muda. Sem `revisao + 1`. */
export async function aplicarCalculo(
  cliente: PoolClient,
  escrita: EscritaDof,
  id: string,
  calculo: { entrada: SolicitarCalculoDof; resultado: ResultadoCalculoDof },
): Promise<void> {
  const { entrada, resultado } = calculo;
  await cliente.query(
    `
      UPDATE documentos.documento SET entrada_cifrada = $1, resultado_calculo_cifrado = $2, confirmacao_inicio_cifrada = NULL
      WHERE id = $3
    `,
    [
      escrita.cifrar('documento', id, 'entrada_cifrada', entrada),
      escrita.cifrar('documento', id, 'resultado_calculo_cifrado', resultado),
      id,
    ],
  );
  await cliente.query(
    'UPDATE documentos.documento_periodo SET inicio = $1, fim = $2 WHERE documento_id = $3 AND ordem = 1',
    [entrada.inicio, entrada.fim, id],
  );
}

/** Um bloco com identificador já usado (corrida entre duas abas) vira conflito em vez de erro interno. */
async function inserirBloco(
  cliente: PoolClient,
  escrita: EscritaDof,
  id: string,
  versao: string,
  novo: BlocoNovo,
): Promise<void> {
  const { bloco, ordem } = novo;
  const texto = escrita.cifrar('documento_bloco', bloco.id, 'texto_final_cifrado', bloco.texto);
  try {
    await cliente.query(
      `
          INSERT INTO documentos.documento_bloco
            (id, documento_id, bloco_versao_id, ordem, ativo, texto_final_cifrado)
          VALUES ($1, $2, $3, $4, $5, $6)
        `,
      [bloco.id, id, versao, ordem, bloco.ativo, texto],
    );
  } catch (erro) {
    if (erro instanceof DatabaseError && erro.code === '23505' && erro.constraint === 'documento_bloco_pkey') {
      throw new ConflictException('Identificador de bloco já utilizado; reabra e adicione o bloco novamente.');
    }
    throw erro;
  }
}

/** Insere blocos novos na transação existente, com a versão provisória do catálogo de cada código. */
export async function inserirBlocos(
  cliente: PoolClient,
  escrita: EscritaDof,
  id: string,
  novos: BlocoNovo[],
): Promise<void> {
  if (novos.length === 0) return;
  const codigos = [...new Set(novos.map(({ bloco }) => bloco.codigo))];
  const catalogo = await cliente.query<{ id: string; codigo: CodigoBlocoDof }>(
    `
      SELECT v.id, t.codigo FROM documentos.bloco_texto t
      JOIN documentos.bloco_versao v ON v.bloco_id = t.id
      WHERE t.ativo AND t.codigo = ANY($1::text[]) AND v.versao = $2
        AND t.tipos_documento @> ARRAY['DOF']::text[]
    `,
    [codigos, VERSAO_BLOCO_VAZIO],
  );
  if (catalogo.rows.length !== codigos.length) {
    throw new ServiceUnavailableException('As versões provisórias dos blocos não estão disponíveis.');
  }
  const versoes = new Map(catalogo.rows.map((item) => [item.codigo, item.id]));
  for (const novo of novos) {
    const versao = versoes.get(novo.bloco.codigo);
    if (!versao) throw new Error('Versão de bloco provisório ausente.');
    await inserirBloco(cliente, escrita, id, versao, novo);
  }
}

/** Grava os blocos alterados (texto cifrado) e insere os novos. Sem `revisao + 1`. */
export async function aplicarBlocos(
  cliente: PoolClient,
  escrita: EscritaDof,
  id: string,
  plano: PlanoBlocos,
): Promise<void> {
  for (const { bloco, ordem, novo } of plano) {
    if (novo) continue;
    const texto = escrita.cifrar('documento_bloco', bloco.id, 'texto_final_cifrado', bloco.texto);
    await cliente.query(
      `
        UPDATE documentos.documento_bloco SET ordem = $1, ativo = $2, texto_final_cifrado = $3
        WHERE id = $4 AND documento_id = $5
      `,
      [ordem, bloco.ativo, texto, bloco.id, id],
    );
  }
  await inserirBlocos(
    cliente,
    escrita,
    id,
    plano.filter((item) => item.novo),
  );
}

/** Grava o processo cifrado (ou a remoção). Sem `revisao + 1`. */
export async function aplicarProcesso(
  cliente: PoolClient,
  escrita: EscritaDof,
  id: string,
  processo: string | null,
): Promise<void> {
  await cliente.query('UPDATE documentos.documento SET processo_cifrado = $1 WHERE id = $2', [
    processo === null ? null : escrita.cifrar('documento', id, 'processo_cifrado', processo),
    id,
  ]);
}

/** O único `revisao + 1` de cada gravação, com autor e data. */
export async function avancarRevisaoRascunho(
  cliente: PoolClient,
  id: string,
  usuarioId: string,
): Promise<{ revisao: number; atualizadoEm: Date }> {
  const atualizado = await cliente.query<{ revisao: number; atualizado_em: Date }>(
    `
      UPDATE documentos.documento SET atualizado_por = $1, atualizado_em = now(), revisao = revisao + 1 WHERE id = $2
      RETURNING revisao, atualizado_em
    `,
    [usuarioId, id],
  );
  if (!atualizado.rows[0]) throw new Error('A revisão do rascunho não pôde ser avançada.');
  return { revisao: atualizado.rows[0].revisao, atualizadoEm: atualizado.rows[0].atualizado_em };
}

/** Relê o rascunho gravado, ainda travado para alteração, para a resposta das rotas antigas. */
export async function relerRascunho(
  dependencias: DependenciasRascunho,
  operacao: OperacaoRascunho,
  erro: string,
): Promise<RascunhoDof> {
  const atualizado = await lerRascunhoEditavel(dependencias, operacao);
  if (!atualizado) throw new Error(erro);
  return dependencias.consulta.apresentar(operacao.cliente, atualizado);
}

/** Relê só o que o próprio autor alcança, sem novo lock (criação, encaminhamento e recolhimento). */
export async function relerRascunhoDoAutor(
  dependencias: DependenciasRascunho,
  operacao: OperacaoRascunho,
  erro: string,
): Promise<RascunhoDof> {
  const atualizado = await dependencias.consulta.linha(operacao.cliente, operacao.id, operacao.sessao.usuario.id);
  if (!atualizado) throw new Error(erro);
  return dependencias.consulta.apresentar(operacao.cliente, atualizado);
}
