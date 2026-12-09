import { snapshotEmissaoDofSchema, type RascunhoDof, type SituacaoEmissao } from '@sisdoc/contratos';
import { TEMPLATES_OFICIAIS } from '@sisdoc/templates';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { dataEmSaoPaulo } from '../data';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import type { LinhaRascunho } from './contexto-dof';
import type { ContextoEmissaoDof, DependenciasEmissaoDof } from './dependencias-emissao-dof';
import { consultarSituacaoEmissao } from './situacao-emissao';

/** Aprovação formal vigente da regra do documento e do modelo oficial da DOF. */
export type AprovacaoDof = {
  id: string;
  aprovado_por: string;
  referencia_decisao: string;
  aprovado_em: Date;
  regra_id: string;
  regra_codigo: string;
  regra_versao: string;
  template_id: string;
  template_versao: string;
  autor_id: string;
  autor_nome: string;
};

/** Quem conferiu a revisão emitida, para a assinatura do snapshot. */
export type ConferenteDof = { conferido_por: string; conferente_nome: string };

/** Tudo o que a gravação precisa, já validado pela emissão da conferida. */
export type EmissaoDofValidada = {
  id: string;
  chave: string;
  atual: LinhaRascunho;
  direta: boolean;
  rascunho: RascunhoDof;
  fonte: Record<string, unknown>;
  aprovacao: AprovacaoDof;
  conferente: ConferenteDof;
};

type NumeroReservadoDof = { numero: number; numeroFormatado: string };

const SQL_APROVACAO_DOF = `
      SELECT a.id, a.aprovado_por, a.referencia_decisao, a.aprovado_em,
        r.id AS regra_id, r.codigo AS regra_codigo, r.versao AS regra_versao,
        t.id AS template_id, t.versao AS template_versao, autor.id AS autor_id, autor.nome AS autor_nome
      FROM documentos.documento d
      JOIN documentos.regra_versao r ON r.id = d.regra_versao_id
      JOIN seguranca.usuario autor ON autor.id = d.criado_por
      JOIN documentos.template_versao t ON t.tipo = 'DOF' AND t.versao = $2
      JOIN documentos.aprovacao_modelo a ON a.tipo = 'DOF' AND a.regra_versao_id = r.id AND a.template_versao_id = t.id
      WHERE d.id = $1
    `;
const SQL_CRIAR_NUMERACAO_DOF = `
      INSERT INTO documentos.numeracao (tipo, ano, sufixo) VALUES ('DOF', $1, 'P')
      ON CONFLICT (tipo, ano) DO NOTHING
    `;
const SQL_TRAVAR_NUMERACAO_DOF = `
      SELECT ultimo_numero::text, sufixo FROM documentos.numeracao WHERE tipo = 'DOF' AND ano = $1 FOR UPDATE
    `;
const SQL_AVANCAR_NUMERACAO_DOF = `
      UPDATE documentos.numeracao SET ultimo_numero = ultimo_numero + 1
      WHERE tipo = 'DOF' AND ano = $1 RETURNING ultimo_numero::text
    `;
const SQL_INSERIR_EMISSAO_DOF = `
      INSERT INTO documentos.emissao
        (id, documento_id, tipo, ano, numero, numero_formatado, chave_idempotencia, snapshot_cifrado, emitido_por)
      VALUES ($1, $2, 'DOF', $3, $4, $5, $6, $7, $8)
    `;
const SQL_INSERIR_APROVACAO_EMISSAO_DOF = `
      INSERT INTO documentos.emissao_aprovacao (emissao_id, aprovacao_id, tipo) VALUES ($1, $2, 'DOF')
    `;
const SQL_INSERIR_JOB_PDF = `
      INSERT INTO documentos.job_pdf (id, emissao_id, status) VALUES ($1, $2, 'pendente')
    `;
const SQL_MARCAR_EMITIDO = `
      UPDATE documentos.documento SET status = 'emitido', atualizado_por = $2, atualizado_em = now()
      WHERE id = $1 AND status = 'conferido' AND revisao = $3
    `;

export async function consultarAprovacaoDof(cliente: PoolClient, id: string): Promise<AprovacaoDof | undefined> {
  const aprovacoes = await cliente.query<AprovacaoDof>(SQL_APROVACAO_DOF, [id, TEMPLATES_OFICIAIS.DOF]);
  return aprovacoes.rows[0];
}

/** Reserva o próximo número do ano com a linha da numeração travada até o fim da transação. */
async function reservarNumeroDof(cliente: PoolClient, ano: number): Promise<NumeroReservadoDof> {
  await cliente.query(SQL_CRIAR_NUMERACAO_DOF, [ano]);
  const numeracao = await cliente.query<{ ultimo_numero: string; sufixo: string }>(SQL_TRAVAR_NUMERACAO_DOF, [ano]);
  if (!numeracao.rows[0]) throw new Error('A numeração da DOF não pôde ser reservada.');
  const reservado = await cliente.query<{ ultimo_numero: string }>(SQL_AVANCAR_NUMERACAO_DOF, [ano]);
  const numero = Number(reservado.rows[0].ultimo_numero);
  if (!Number.isSafeInteger(numero) || numero < 1) throw new Error('O número reservado para a DOF é inválido.');
  return { numero, numeroFormatado: `N° ${numero}${numeracao.rows[0].sufixo}/${ano}` };
}

function montarSnapshotDof(
  sessao: SessaoAutenticada,
  emissao: EmissaoDofValidada,
  oficial: NumeroReservadoDof & { emissaoId: string; ano: number; agora: Date; dataEmissao: string },
): unknown {
  const { id, atual, rascunho, fonte, aprovacao, conferente } = emissao;
  return snapshotEmissaoDofSchema.parse({
    classificacao: 'emissao',
    tipo: 'DOF',
    documentoId: id,
    emissaoId: oficial.emissaoId,
    revisao: atual.revisao,
    numero: oficial.numero,
    ano: oficial.ano,
    numeroFormatado: oficial.numeroFormatado,
    emitidoEm: oficial.agora.toISOString(),
    dataEmissao: oficial.dataEmissao,
    nome: rascunho.nome,
    matricula: rascunho.matricula,
    fonte,
    entrada: rascunho.entrada,
    resultado: rascunho.resultado,
    blocos: rascunho.blocos,
    processo: rascunho.processo,
    regra: { id: aprovacao.regra_id, codigo: aprovacao.regra_codigo, versao: aprovacao.regra_versao },
    template: { id: aprovacao.template_id, versao: aprovacao.template_versao },
    aprovacao: {
      id: aprovacao.id,
      aprovadoPor: aprovacao.aprovado_por,
      referenciaDecisao: aprovacao.referencia_decisao,
      aprovadoEm: aprovacao.aprovado_em.toISOString(),
    },
    assinaturas: {
      autor: { id: aprovacao.autor_id, nome: aprovacao.autor_nome },
      conferente: { id: conferente.conferido_por, nome: conferente.conferente_nome },
      emitente: { id: sessao.usuario.id, nome: sessao.usuario.nome },
    },
  });
}

/**
 * Grava a emissão oficial: número, snapshot cifrado, vínculo com a aprovação, job do PDF e a transição para
 * `emitido`. Data, ano e `emitidoEm` do snapshot vêm de now() (início da transação); o insert não informa
 * `emitido_em`, que usa o mesmo padrão da coluna (regra do "mesmo ato").
 */
export async function gravarEmissaoDof(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  emissao: EmissaoDofValidada,
): Promise<{ valor: SituacaoEmissao }> {
  const { cliente, sessao, ip } = contexto;
  const { id, chave, atual, direta, aprovacao } = emissao;
  const tempo = await cliente.query<{ agora: Date }>('SELECT now() AS agora');
  const agora = tempo.rows[0].agora;
  const dataEmissao = dataEmSaoPaulo(agora);
  const ano = Number(dataEmissao.slice(0, 4));
  const reservado = await reservarNumeroDof(cliente, ano);
  const emissaoId = randomUUID();
  const snapshot = montarSnapshotDof(sessao, emissao, { ...reservado, emissaoId, ano, agora, dataEmissao });
  await cliente.query(SQL_INSERIR_EMISSAO_DOF, [
    emissaoId,
    id,
    ano,
    reservado.numero,
    reservado.numeroFormatado,
    chave,
    dependencias.escrita.cifrar('emissao', emissaoId, 'snapshot_cifrado', snapshot),
    sessao.usuario.id,
  ]);
  await cliente.query(SQL_INSERIR_APROVACAO_EMISSAO_DOF, [emissaoId, aprovacao.id]);
  await cliente.query(SQL_INSERIR_JOB_PDF, [randomUUID(), emissaoId]);
  const atualizado = await cliente.query(SQL_MARCAR_EMITIDO, [id, sessao.usuario.id, atual.revisao]);
  if (atualizado.rowCount !== 1) throw new Error('A transição para emitido não pôde ser registrada.');
  await auditarConsultaFuncional(
    cliente,
    sessao,
    'dof_emitida',
    'documento',
    id,
    atual.pessoa_id,
    ip,
    direta ? { direta: true } : undefined,
  );
  return { valor: await consultarSituacaoEmissao(cliente, emissaoId) };
}
