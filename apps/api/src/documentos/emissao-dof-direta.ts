import type { EmitirDof, SituacaoEmissao } from '@sisdoc/contratos';
import { auditarConsultaFuncional } from '../seguranca/auditoria-funcional';
import { registrarConferenciaDof } from './conferencia-dof';
import { tentarBloqueioFonte, type LinhaRascunho, type RevisoesFonte } from './contexto-dof';
import type { ContextoEmissaoDof, DependenciasEmissaoDof } from './dependencias-emissao-dof';
import { MENSAGEM_FONTE_INVALIDA_EMISSAO } from './emissao-dof-conferida';
import { consultarAprovacaoDof } from './emissao-dof-gravacao';
import { MENSAGEM_SEM_APROVACAO } from './emissoes';
import { REVISAO_MAXIMA } from './encaminhamento-documento';
import type { Falha, Tentativa } from './resultado-transacao';
import { consultarSituacaoEmissao } from './situacao-emissao';

/** DOF localizada para emitir: a conferida ou, na emissão direta, o rascunho. */
export type DofLocalizada = { linha: LinhaRascunho; direta: boolean };
/** DOF relida e travada depois do lock da fonte, com as revisões da fonte comparadas à prova da prévia. */
export type DofDaPrevia = { atual: LinhaRascunho; revisoesPrevia: RevisoesFonte };

const SQL_EMISSAO_POR_CHAVE = `
      SELECT e.id, e.documento_id, e.emitido_por,
        EXISTS (SELECT 1 FROM documentos.emissao_aprovacao a WHERE a.emissao_id = e.id) AS oficial
      FROM documentos.emissao e WHERE e.chave_idempotencia = $1
    `;

/** Recusas da emissão, auditadas no documento; ausência e chave reutilizada vão sem pessoa. */
async function recusarEmissaoDof(
  contexto: ContextoEmissaoDof,
  id: string,
  pessoaId: string | null,
  acao:
    | 'emissao_dof_chave_reutilizada'
    | 'emissao_dof_nao_encontrada'
    | 'emissao_dof_direta_sem_revisao'
    | 'emissao_dof_revisao_invalida'
    | 'emissao_dof_direta_encaminhada'
    | 'emissao_dof_fonte_ocupada'
    | 'emissao_dof_fonte_alterada'
    | 'emissao_dof_com_pendencias'
    | 'emissao_dof_fonte_invalida'
    | 'emissao_dof_bloqueada_sem_aprovacao',
  falha: Falha,
): Promise<{ falha: Falha }> {
  const { cliente, sessao, ip } = contexto;
  await auditarConsultaFuncional(cliente, sessao, acao, 'documento', id, pessoaId, ip);
  return { falha };
}
type AcaoRecusaEmissaoDof = Parameters<typeof recusarEmissaoDof>[3];

/** Reconhece repetição oficial do mesmo documento/emitente e audita reutilização incompatível. */
export async function emissaoDofPorChave(
  contexto: ContextoEmissaoDof,
  id: string,
  chave: string,
): Promise<Tentativa<SituacaoEmissao> | undefined> {
  const { cliente, sessao, ip } = contexto;
  const consulta = await cliente.query<{ id: string; documento_id: string; emitido_por: string; oficial: boolean }>(
    SQL_EMISSAO_POR_CHAVE,
    [chave],
  );
  const existente = consulta.rows[0];
  if (!existente) return undefined;
  if (existente.documento_id !== id || existente.emitido_por !== sessao.usuario.id || !existente.oficial) {
    return recusarEmissaoDof(contexto, id, null, 'emissao_dof_chave_reutilizada', {
      tipo: 'conflito',
      mensagem: 'A chave de idempotência já foi usada em outra emissão. Reabra a DOF e tente novamente.',
    });
  }
  await auditarConsultaFuncional(cliente, sessao, 'emissao_dof_repetida', 'emissao', existente.id, null, ip);
  return { valor: await consultarSituacaoEmissao(cliente, existente.id) };
}

/**
 * Conferida: o próprio, a encaminhada ao coordenador e a conferida pelo autor sem encaminhamento (R14). Se não há,
 * o rascunho (emissão direta): o próprio documento ou o encaminhado ao coordenador (P5).
 */
export async function localizarDofParaEmissao(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  id: string,
  chave: string,
): Promise<DofLocalizada | Tentativa<SituacaoEmissao>> {
  const { cliente, sessao } = contexto;
  const { consulta } = dependencias;
  const conferida = await consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', true, 'conferido', false, true);
  if (conferida) return { linha: conferida, direta: false };
  const rascunho = await consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', true, 'rascunho');
  if (rascunho) return { linha: rascunho, direta: true };
  // Uma requisição concorrente com a mesma chave pode ter concluído enquanto aguardávamos o bloqueio.
  const concorrente = await emissaoDofPorChave(contexto, id, chave);
  if (concorrente) return concorrente;
  // O analista emite só o próprio documento (fatia 3); fora do escopo, a resposta não revela a existência.
  return recusarEmissaoDof(contexto, id, null, 'emissao_dof_nao_encontrada', {
    tipo: 'nao_encontrado',
    mensagem: 'Documento não encontrado.',
  });
}

/** Recusas do pedido, nesta ordem: confirmação da prévia (direta), revisão, encaminhamento do autor e fonte ocupada. */
export async function validarPedidoEmissaoDof(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  id: string,
  dados: EmitirDof,
  localizada: DofLocalizada,
): Promise<{ falha: Falha } | null> {
  const { cliente, sessao } = contexto;
  const { linha, direta } = localizada;
  const recusar = (acao: AcaoRecusaEmissaoDof, falha: Falha): Promise<{ falha: Falha }> =>
    recusarEmissaoDof(contexto, id, linha.pessoa_id, acao, falha);
  if (direta && (!dados.provaRelatorio || dados.revisaoConfirmada !== true)) {
    return recusar('emissao_dof_direta_sem_revisao', {
      tipo: 'invalido',
      mensagem: 'Revise a prévia e confirme antes de emitir.',
    });
  }
  if (linha.revisao !== dados.revisao || (direta && linha.revisao === REVISAO_MAXIMA)) {
    return recusar('emissao_dof_revisao_invalida', {
      tipo: 'conflito',
      mensagem: 'A revisão da DOF mudou. Reabra a lista de conferidos antes de emitir.',
    });
  }
  const autor = linha.criado_por === sessao.usuario.id;
  if (direta && autor && (await dependencias.consulta.encaminhamento(cliente, id))) {
    // P6: recolher sozinho esconderia um ato com motivo obrigatório; o autor retira antes de emitir.
    return recusar('emissao_dof_direta_encaminhada', {
      tipo: 'conflito',
      mensagem: 'Retire o encaminhamento antes de emitir.',
    });
  }
  if (!(await tentarBloqueioFonte(cliente))) {
    return recusar('emissao_dof_fonte_ocupada', {
      tipo: 'conflito',
      mensagem: 'A fonte está sendo atualizada. Aguarde e tente emitir novamente.',
    });
  }
  return null;
}

/** Com a fonte travada, relê a DOF e confere a prova da prévia contra as revisões atuais da fonte. */
export async function validarFonteDaPrevia(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  id: string,
  dados: EmitirDof,
  direta: boolean,
): Promise<{ falha: Falha } | DofDaPrevia> {
  const { cliente, sessao } = contexto;
  const { consulta } = dependencias;
  const estado = direta ? 'rascunho' : 'conferido';
  const atual = await consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', true, estado, false, !direta);
  if (!atual) throw new Error('DOF não pôde ser recuperada durante a emissão.');
  const revisoesPrevia = await consulta.consultarRevisoesFonte(cliente, atual);
  if (!consulta.fonteCorresponde(atual, revisoesPrevia, dados.provaFonte)) {
    return recusarEmissaoDof(contexto, id, atual.pessoa_id, 'emissao_dof_fonte_alterada', {
      tipo: 'conflito',
      mensagem: 'A fonte ou a revisão mudou desde a prévia. Reabra a prévia antes de emitir.',
    });
  }
  return { atual, revisoesPrevia };
}

/**
 * Emissão direta ("Emitir agora", R2): tudo o que pode recusar é verificado antes de gravar a conferência do
 * emitente, para que nenhuma recusa deixe o documento conferido sem emissão. Devolve a DOF relida já conferida.
 */
export async function conferirNaEmissaoDireta(
  dependencias: DependenciasEmissaoDof,
  contexto: ContextoEmissaoDof,
  id: string,
  dados: EmitirDof,
  previa: DofDaPrevia,
): Promise<{ falha: Falha } | { atual: LinhaRascunho }> {
  const { cliente, sessao, ip } = contexto;
  const { consulta, protetor } = dependencias;
  const { atual, revisoesPrevia } = previa;
  const recusar = (acao: AcaoRecusaEmissaoDof, mensagem: string): Promise<{ falha: Falha }> =>
    recusarEmissaoDof(contexto, id, atual.pessoa_id, acao, { tipo: 'conflito', mensagem });
  const apresentada = await consulta.apresentar(cliente, atual);
  if (!apresentada.processo || !atual.regra_atual) {
    return recusar(
      'emissao_dof_com_pendencias',
      'Há pendências que impedem a emissão. Consulte o relatório e corrija-as.',
    );
  }
  if ('erro' in (await consulta.lerFonte(cliente, atual, 'rascunho'))) {
    return recusar('emissao_dof_fonte_invalida', MENSAGEM_FONTE_INVALIDA_EMISSAO);
  }
  if (!(await consultarAprovacaoDof(cliente, id))) {
    return recusar('emissao_dof_bloqueada_sem_aprovacao', MENSAGEM_SEM_APROVACAO);
  }
  const conferido = await registrarConferenciaDof(
    cliente,
    sessao,
    ip,
    { consulta, protetor },
    atual,
    revisoesPrevia,
    dados.provaFonte,
    dados.provaRelatorio ?? '',
    { prefixoAuditoria: 'emissao_dof_direta', verbo: 'emitir' },
  );
  if ('falha' in conferido) return conferido;
  await auditarConsultaFuncional(cliente, sessao, 'dof_conferida', 'documento', id, atual.pessoa_id, ip, {
    direta: true,
  });
  const relida = await consulta.linha(cliente, id, sessao.usuario.id, 'alteracao', true, 'conferido', false, true);
  if (!relida) throw new Error('DOF conferida na emissão direta não pôde ser recuperada.');
  return { atual: relida };
}
