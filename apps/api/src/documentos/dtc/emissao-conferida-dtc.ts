import {
  snapshotEmissaoDtcSchema,
  type DocumentoDtc,
  type FonteDtc,
  type SituacaoEmissao,
  type SnapshotEmissaoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import { TEMPLATES_OFICIAIS } from '@sisdoc/templates';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { auditarConsultaFuncional } from '../../seguranca/auditoria-funcional';
import { consultarSituacaoEmissao, MENSAGEM_SEM_APROVACAO } from '../emissoes';
import type { Falha, Tentativa } from '../resultado-transacao';
import type { LinhaDtc, RevisoesFonte } from './consulta-dtc';
import type { ContextoOperacaoDtc, DependenciasDtc } from './dependencias-dtc';
import { gravarEmissaoDtc, reservarNumeroDtc } from './numeracao-emissao-dtc';
import { falhaDtc } from './recusas-dtc';

/** Aprovação formal vigente da regra do documento e do modelo oficial do tipo de DTC. */
export type AprovacaoDtc = {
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

type ConferenciaRegistrada = {
  revisao_pessoa: string;
  revisao_vinculo: string;
  conferido_por: string;
  conferente_nome: string;
};

/** DTC conferida e travada a emitir, com as revisões da fonte já lidas; `direta` marca a auditoria. */
export type EmissaoConferidaDtc = {
  id: string;
  chave: string;
  linha: LinhaDtc;
  revisoes: RevisoesFonte;
  direta: boolean;
};

/** Tudo que a emissão validou da DTC conferida antes de reservar o número. */
type ConferidaValidada = {
  conferido: ConferenciaRegistrada;
  documento: DocumentoDtc;
  fonte: FonteDtc;
  aprovacao: AprovacaoDtc;
};

/** Aprovação formal vigente da regra do documento e do modelo oficial do tipo de DTC, ou undefined. */
export async function consultarAprovacaoDtc(
  cliente: PoolClient,
  id: string,
  tipo: TipoDtc,
): Promise<AprovacaoDtc | undefined> {
  const aprovacoes = await cliente.query<AprovacaoDtc>(
    `
      SELECT a.id, a.aprovado_por, a.referencia_decisao, a.aprovado_em,
        r.id AS regra_id, r.codigo AS regra_codigo, r.versao AS regra_versao,
        t.id AS template_id, t.versao AS template_versao, autor.id AS autor_id, autor.nome AS autor_nome
      FROM documentos.documento d
      JOIN documentos.regra_versao r ON r.id = d.regra_versao_id
      JOIN seguranca.usuario autor ON autor.id = d.criado_por
      JOIN documentos.template_versao t ON t.tipo = d.tipo AND t.versao = $2
      JOIN documentos.aprovacao_modelo a ON a.tipo = d.tipo AND a.regra_versao_id = r.id AND a.template_versao_id = t.id
      WHERE d.id = $1
    `,
    [id, TEMPLATES_OFICIAIS[tipo]],
  );
  return aprovacoes.rows[0];
}

/** Conferência da revisão atual; DTC conferida sem ela é inconsistência (500). */
async function consultarConferenciaRegistrada(
  cliente: PoolClient,
  id: string,
  revisao: number,
): Promise<ConferenciaRegistrada> {
  const conferencia = await cliente.query<ConferenciaRegistrada>(
    `
        SELECT c.revisao_pessoa::text, c.revisao_vinculo::text, c.conferido_por, u.nome AS conferente_nome
        FROM documentos.conferencia_dtc c JOIN seguranca.usuario u ON u.id = c.conferido_por
        WHERE c.documento_id = $1 AND c.revisao_documento = $2
      `,
    [id, revisao],
  );
  const conferido = conferencia.rows[0];
  if (!conferido) throw new Error('DTC conferida sem registro correspondente.');
  return conferido;
}

/** Recusas da emissão da conferida, na ordem: fonte conferida, pendências, leitura da fonte e aprovação. */
async function validarConferidaParaEmissao(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  emissao: EmissaoConferidaDtc,
): Promise<{ falha: Falha } | ConferidaValidada> {
  const { cliente, sessao, ip } = contexto;
  const { consulta } = dependencias;
  const { id, linha, revisoes } = emissao;
  const conferido = await consultarConferenciaRegistrada(cliente, id, linha.revisao);
  if (!(await consulta.fonteConferidaCorresponde(cliente, linha, revisoes))) {
    await auditarConsultaFuncional(cliente, sessao, 'emissao_dtc_fonte_alterada', 'documento', id, linha.pessoa_id, ip);
    return falhaDtc(
      'conflito',
      'A fonte (pessoa, vínculo ou períodos IPAM) mudou após a conferência ou não possui prova completa. Devolva a DTC para nova conferência.',
    );
  }
  const documento = consulta.apresentar(linha);
  if (documento.pendencias.length > 0 || !documento.conteudo.processo) {
    await auditarConsultaFuncional(cliente, sessao, 'emissao_dtc_com_pendencias', 'documento', id, linha.pessoa_id, ip);
    return falhaDtc(
      'conflito',
      `Há pendências que impedem a emissão. Devolva a DTC para correção. ${documento.pendencias.join(' ')}`.trim(),
    );
  }
  const leitura = await consulta.lerFonte(cliente, linha);
  if ('erro' in leitura) {
    return falhaDtc(
      'conflito',
      'Os dados da fonte não puderam ser validados. Solicite a verificação da fonte antes de emitir.',
    );
  }
  const aprovacao = await consultarAprovacaoDtc(cliente, id, linha.tipo);
  if (!aprovacao) {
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
  return { conferido, documento, fonte: leitura.fonte, aprovacao };
}

/** A fonte vai ao snapshot sem o que só identifica a prévia (documento, revisão e prova). */
function fonteParaSnapshot(fonte: FonteDtc): Omit<FonteDtc, 'documentoId' | 'revisao' | 'provaFonte'> {
  const copia: Partial<FonteDtc> = { ...fonte };
  delete copia.documentoId;
  delete copia.revisao;
  delete copia.provaFonte;
  return copia as Omit<FonteDtc, 'documentoId' | 'revisao' | 'provaFonte'>;
}

/** Identificação da emissão que entra no snapshot, além do que a validação já reuniu. */
type IdentificacaoEmissaoDtc = {
  id: string;
  linha: LinhaDtc;
  emissaoId: string;
  numero: number;
  ano: number;
  numeroFormatado: string;
  agora: Date;
  dataEmissao: string;
  emitente: { id: string; nome: string };
};

/** Snapshot oficial da emissão, validado pelo contrato. */
function montarSnapshotDtc(emissao: IdentificacaoEmissaoDtc, validada: ConferidaValidada): SnapshotEmissaoDtc {
  const { linha } = emissao;
  const { documento, aprovacao, conferido } = validada;
  return snapshotEmissaoDtcSchema.parse({
    classificacao: 'emissao',
    tipo: linha.tipo,
    documentoId: emissao.id,
    emissaoId: emissao.emissaoId,
    revisao: linha.revisao,
    numero: emissao.numero,
    ano: emissao.ano,
    numeroFormatado: emissao.numeroFormatado,
    emitidoEm: emissao.agora.toISOString(),
    dataEmissao: emissao.dataEmissao,
    nome: documento.nome,
    matricula: documento.matricula,
    fonte: fonteParaSnapshot(validada.fonte),
    conteudo: documento.conteudo,
    resultado: documento.resultado,
    processo: documento.conteudo.processo,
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
      conferente: { id: conferido.conferido_por, nome: conferido.conferente_nome },
      emitente: emissao.emitente,
    },
  });
}

/** Emite a DTC conferida já bloqueada: valida a fonte conferida, pendências e aprovação; grava número e snapshot. */
export async function emitirConferidaDtc(
  dependencias: DependenciasDtc,
  contexto: ContextoOperacaoDtc,
  emissao: EmissaoConferidaDtc,
): Promise<Tentativa<SituacaoEmissao>> {
  const { cliente, sessao, ip } = contexto;
  const { id, linha } = emissao;
  const validada = await validarConferidaParaEmissao(dependencias, contexto, emissao);
  if ('falha' in validada) return validada;
  const agora = (await cliente.query<{ agora: Date }>('SELECT now() AS agora')).rows[0].agora;
  const numeracao = await reservarNumeroDtc(cliente, linha.tipo, agora);
  const emissaoId = randomUUID();
  const emitente = { id: sessao.usuario.id, nome: sessao.usuario.nome };
  const snapshot = montarSnapshotDtc({ id, linha, emissaoId, agora, emitente, ...numeracao }, validada);
  await gravarEmissaoDtc(cliente, dependencias.protetor, {
    emissaoId,
    id,
    linha,
    numero: numeracao.numero,
    ano: numeracao.ano,
    numeroFormatado: numeracao.numeroFormatado,
    chave: emissao.chave,
    snapshot,
    aprovacaoId: validada.aprovacao.id,
    usuarioId: sessao.usuario.id,
  });
  await auditarConsultaFuncional(
    cliente,
    sessao,
    'dtc_emitida',
    'documento',
    id,
    linha.pessoa_id,
    ip,
    emissao.direta ? { direta: true } : undefined,
  );
  return { valor: await consultarSituacaoEmissao(cliente, emissaoId) };
}
