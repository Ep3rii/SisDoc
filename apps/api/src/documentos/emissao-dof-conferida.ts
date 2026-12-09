import type { RascunhoDof, SituacaoEmissao } from '@sisdoc/contratos';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import type { LinhaRascunho, RevisoesFonte } from './contexto-dof';
import type { ContextoEmissaoDof, DependenciasEmissaoDof } from './dependencias-emissao-dof';
import { consultarAprovacaoDof, gravarEmissaoDof, type ConferenteDof } from './emissao-dof-gravacao';
import { MENSAGEM_SEM_APROVACAO } from './emissoes';
import { verificarPreconferenciaDof } from './preconferencia';
import type { Falha, Tentativa } from './resultado-transacao';

/** DOF conferida e travada que vai ser emitida; `direta` quando a conferência foi gravada nesta mesma transação. */
export type DofParaEmitir = { id: string; chave: string; atual: LinhaRascunho; direta: boolean };

export const MENSAGEM_FONTE_INVALIDA_EMISSAO =
  'Os dados da fonte não puderam ser validados. Solicite a verificação da fonte antes de emitir.';

const SQL_CONFERENCIA_VIGENTE_DOF = `
      SELECT c.revisao_pessoa::text, c.revisao_vinculo::text, c.conferido_por, u.nome AS conferente_nome
      FROM documentos.conferencia_dof c JOIN seguranca.usuario u ON u.id = c.conferido_por
      WHERE c.documento_id = $1 AND c.revisao_documento = $2
    `;

async function recusarEmissao(
  contexto: ContextoEmissaoDof,
  dof: DofParaEmitir,
  acao:
    | 'emissao_dof_fonte_alterada'
    | 'emissao_dof_com_pendencias'
    | 'emissao_dof_fonte_invalida'
    | 'emissao_dof_bloqueada_sem_aprovacao',
  mensagem: string,
): Promise<{ falha: Falha }> {
  const { cliente, sessao, ip } = contexto;
  await auditarConsultaFuncional(cliente, sessao, acao, 'documento', dof.id, dof.atual.pessoa_id, ip);
  return { falha: { tipo: 'conflito', mensagem } };
}

/** A conferência da revisão atual tem de ter visto a mesma revisão da pessoa e do vínculo que a fonte tem agora. */
async function validarConferenciaVigenteDof(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  dof: DofParaEmitir,
): Promise<{ falha: Falha } | { conferente: ConferenteDof }> {
  const { cliente } = contexto;
  const revisoes = await dependencias.consulta.consultarRevisoesFonte(cliente, dof.atual);
  const conferencia = await cliente.query<RevisoesDaConferencia & ConferenteDof>(SQL_CONFERENCIA_VIGENTE_DOF, [
    dof.id,
    dof.atual.revisao,
  ]);
  const conferido = conferencia.rows[0];
  if (!conferido) throw new Error('DOF conferida sem registro correspondente.');
  if (!revisoesConferem(conferido, revisoes)) {
    return recusarEmissao(
      contexto,
      dof,
      'emissao_dof_fonte_alterada',
      'A pessoa ou o vínculo mudou na fonte após a conferência. Devolva a DOF para nova conferência.',
    );
  }
  return { conferente: conferido };
}

type RevisoesDaConferencia = { revisao_pessoa: string; revisao_vinculo: string };

function revisoesConferem(conferido: RevisoesDaConferencia, revisoes: RevisoesFonte): boolean {
  return conferido.revisao_pessoa === revisoes.pessoa_revisao && conferido.revisao_vinculo === revisoes.vinculo_revisao;
}

/** Pré-conferência sem prova (só os bloqueios), processo informado e regra vigente; a recusa lista os bloqueios. */
async function validarPendenciasEmissaoDof(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  dof: DofParaEmitir,
): Promise<{ falha: Falha } | { rascunho: RascunhoDof }> {
  const { cliente, sessao, ip } = contexto;
  const { atual } = dof;
  const rascunho = await dependencias.consulta.apresentar(cliente, atual);
  const relatorio = await verificarPreconferenciaDof(
    cliente,
    sessao,
    ip,
    rascunho,
    atual.regra_atual,
    dependencias.protetor,
  );
  if (relatorio.bloqueios.length > 0 || !rascunho.processo || !atual.regra_atual) {
    const pendencias = relatorio.bloqueios.map((bloqueio) => bloqueio.mensagem).join(' ');
    return recusarEmissao(
      contexto,
      dof,
      'emissao_dof_com_pendencias',
      `Há pendências que impedem a emissão. Devolva a DOF para correção. ${pendencias}`.trim(),
    );
  }
  return { rascunho };
}

/** Campos da fonte que só servem à prova da prévia e ficam fora do snapshot da emissão. */
const CAMPOS_FORA_DO_SNAPSHOT = new Set(['documentoId', 'revisao', 'provaFonte']);

function fonteParaSnapshot(fonte: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fonte).filter(([campo]) => !CAMPOS_FORA_DO_SNAPSHOT.has(campo)));
}

/**
 * Emite a DOF conferida já bloqueada: valida a conferência vigente, as pendências, a fonte e a aprovação, nessa
 * ordem, e grava número, snapshot e job.
 */
export async function emitirDofConferida(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  dof: DofParaEmitir,
): Promise<Tentativa<SituacaoEmissao>> {
  const conferencia = await validarConferenciaVigenteDof(dependencias, contexto, dof);
  if ('falha' in conferencia) return conferencia;
  const pendencias = await validarPendenciasEmissaoDof(dependencias, contexto, dof);
  if ('falha' in pendencias) return pendencias;
  const leitura = await dependencias.consulta.lerFonte(contexto.cliente, dof.atual, 'conferido');
  if ('erro' in leitura) {
    return recusarEmissao(contexto, dof, 'emissao_dof_fonte_invalida', MENSAGEM_FONTE_INVALIDA_EMISSAO);
  }
  const aprovacao = await consultarAprovacaoDof(contexto.cliente, dof.id);
  if (!aprovacao) {
    return recusarEmissao(contexto, dof, 'emissao_dof_bloqueada_sem_aprovacao', MENSAGEM_SEM_APROVACAO);
  }
  return gravarEmissaoDof(dependencias, contexto, {
    ...dof,
    rascunho: pendencias.rascunho,
    fonte: fonteParaSnapshot(leitura.fonte),
    aprovacao,
    conferente: conferencia.conferente,
  });
}
