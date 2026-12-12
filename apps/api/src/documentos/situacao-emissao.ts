import {
  situacaoEmissaoSchema,
  tipoDtcSchema,
  type ConferenciaEmissao,
  type ItemEmissao,
  type ItemHistorico,
  type SituacaoEmissao,
} from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import { perfilPermiteAcao } from '../seguranca/permissoes';
import { MAXIMO_TENTATIVAS_PDF } from './processador-pdf-emissao';

export type LinhaSituacao = {
  id: string;
  documento_id: string;
  pessoa_id: string;
  tipo: SituacaoEmissao['tipo'];
  numero_formatado: string;
  emitido_em: Date;
  emitido_por: string;
  emitido_por_nome: string;
  criado_por: string;
  status: 'emitido' | 'cancelado';
  revisao: number;
  cancelado_em: Date | null;
  pdf_status: SituacaoEmissao['pdf']['status'];
  tentativas: number;
  erro_sanitizado: string | null;
  artefato_id: string | null;
  sha256: Buffer | null;
  nome: string;
  matricula: string;
  autor_nome: string;
  conferido_por: string | null;
  conferido_por_nome: string | null;
  conferido_em: Date | null;
  mesmo_ato: boolean | null;
};
export const tiposPorGrupo = {
  DOF: ['DOF'],
  DTC: tipoDtcSchema.options,
} as const;

export const consultaSituacao = `
  SELECT e.id, e.documento_id, d.pessoa_id, d.revisao, e.tipo, e.numero_formatado, e.emitido_em, e.emitido_por,
    emitente.nome AS emitido_por_nome, d.criado_por, d.status, d.cancelado_em,
    j.status AS pdf_status, j.tentativas, j.erro_sanitizado, p.id AS artefato_id, p.sha256,
    pessoa.nome, v.matricula,
    autor.nome AS autor_nome, d.conferido_por, conferente.nome AS conferido_por_nome, d.conferido_em,
    d.conferido_em >= e.emitido_em AS mesmo_ato
  FROM documentos.emissao e
  JOIN documentos.emissao_aprovacao a ON a.emissao_id = e.id
  JOIN documentos.documento d ON d.id = e.documento_id
  JOIN nucleo.pessoa pessoa ON pessoa.id = d.pessoa_id
  JOIN nucleo.vinculo v ON v.id = d.vinculo_id
  JOIN seguranca.usuario emitente ON emitente.id = e.emitido_por
  JOIN seguranca.usuario autor ON autor.id = d.criado_por
  LEFT JOIN seguranca.usuario conferente ON conferente.id = d.conferido_por
  JOIN documentos.job_pdf j ON j.emissao_id = e.id
  LEFT JOIN documentos.artefato_pdf p ON p.emissao_id = e.id
`;

/**
 * Conferência literal, derivada na leitura (FR-015b; contracts/permissoes-e-emissao.md §6; nada é gravado):
 * `coordenador` se quem conferiu não é o autor; senão `sem_conferencia` se a conferência foi gravada no mesmo
 * ato da emissão (emissão direta: `conferido_em` usa clock_timestamp() e `emitido_em` usa now(), o início da
 * transação, logo conferido_em >= emitido_em); senão `autor` (o autor conferiu em ato próprio, antes).
 */
export function conferenciaLiteral(
  linha: Pick<LinhaSituacao, 'criado_por' | 'conferido_por' | 'mesmo_ato'>,
): ConferenciaEmissao {
  if (linha.conferido_por !== null && linha.conferido_por !== linha.criado_por) return 'coordenador';
  if (linha.conferido_por === null || linha.mesmo_ato !== false) return 'sem_conferencia';
  return 'autor';
}

export function apresentarSituacao(linha: LinhaSituacao): SituacaoEmissao {
  const disponivel = linha.pdf_status === 'concluido' && linha.artefato_id !== null;
  let erro = linha.erro_sanitizado;
  const conferencia = conferenciaLiteral(linha);
  if (linha.pdf_status === 'falhou' && linha.tentativas >= MAXIMO_TENTATIVAS_PDF) {
    erro =
      'A geração do PDF falhou repetidamente. Solicite ao administrador a verificação do Chromium e do diretório de PDFs; o número da emissão está preservado.';
  }
  return situacaoEmissaoSchema.parse({
    emissaoId: linha.id,
    documentoId: linha.documento_id,
    tipo: linha.tipo,
    numero: linha.numero_formatado,
    emitidoEm: linha.emitido_em.toISOString(),
    emitidoPorNome: linha.emitido_por_nome,
    status: linha.status,
    canceladoEm: linha.cancelado_em?.toISOString() ?? null,
    pdf: { status: linha.pdf_status, tentativas: linha.tentativas, erro, disponivel },
    autorNome: linha.autor_nome,
    conferencia,
    conferidoPorNome: conferencia === 'sem_conferencia' ? null : linha.conferido_por_nome,
    conferidoEm: conferencia === 'sem_conferencia' ? null : (linha.conferido_em?.toISOString() ?? null),
  });
}

export async function consultarSituacaoEmissao(cliente: PoolClient, emissaoId: string): Promise<SituacaoEmissao> {
  const consulta = await cliente.query<LinhaSituacao>(`${consultaSituacao} WHERE e.id = $1`, [emissaoId]);
  if (!consulta.rows[0]) throw new Error('Emissão oficial não encontrada.');
  return apresentarSituacao(consulta.rows[0]);
}

/** Autor do documento ou emitente. */
export function participaDaEmissao(
  sessao: SessaoAutenticada,
  linha: Pick<LinhaSituacao, 'criado_por' | 'emitido_por'>,
): boolean {
  return linha.criado_por === sessao.usuario.id || linha.emitido_por === sessao.usuario.id;
}

/** Autor, emitente ou perfil com histórico de terceiros que também cria rascunhos pode copiar a emissão. */
export function podeCopiarEmissao(
  sessao: SessaoAutenticada,
  origem: Pick<LinhaSituacao, 'criado_por' | 'emitido_por'>,
): boolean {
  return (
    participaDaEmissao(sessao, origem) ||
    (perfilPermiteAcao(sessao.usuario.papel, 'historico_terceiros') &&
      perfilPermiteAcao(sessao.usuario.papel, 'criar_rascunho'))
  );
}

export function podeVerEmissao(sessao: SessaoAutenticada, linha: LinhaSituacao): boolean {
  return (
    (participaDaEmissao(sessao, linha) && perfilPermiteAcao(sessao.usuario.papel, 'consultar_emissoes')) ||
    perfilPermiteAcao(sessao.usuario.papel, 'historico_terceiros')
  );
}

/** Escopo `todos`: quem vê emissões de terceiros ou cancela emitidos. */
export function podeConsultarTodas(papel: SessaoAutenticada['usuario']['papel']): boolean {
  return perfilPermiteAcao(papel, 'historico_terceiros') || perfilPermiteAcao(papel, 'cancelar_emitido');
}

type AcoesDaEmissao = Pick<ItemHistorico, 'podeCopiar' | 'podeCancelar' | 'podeBaixar' | 'podeExcluir'>;

/** Ações da linha pela matriz e pela participação; `bloqueada` (exclusão pendente) nega todas. */
function acoesDaEmissao(
  sessao: SessaoAutenticada,
  linha: LinhaSituacao,
  situacao: SituacaoEmissao,
  bloqueada: boolean,
): AcoesDaEmissao {
  const papel = sessao.usuario.papel;
  const participa = participaDaEmissao(sessao, linha);
  const ve = podeVerEmissao(sessao, linha);
  return {
    podeCopiar:
      !bloqueada &&
      perfilPermiteAcao(papel, 'criar_rascunho') &&
      (participa || perfilPermiteAcao(papel, 'historico_terceiros')),
    podeCancelar: !bloqueada && linha.status === 'emitido' && perfilPermiteAcao(papel, 'cancelar_emitido'),
    podeBaixar: !bloqueada && ve && situacao.pdf.disponivel,
    podeExcluir: !bloqueada && perfilPermiteAcao(papel, 'administrar_documentos'),
  };
}

/** Situação, identificação (só para quem pode ver) e ações da linha. */
function montarItem(sessao: SessaoAutenticada, linha: LinhaSituacao, bloqueada: boolean): ItemHistorico {
  const situacao = apresentarSituacao(linha);
  const ve = podeVerEmissao(sessao, linha);
  const acoes = acoesDaEmissao(sessao, linha, situacao, bloqueada);
  return {
    ...situacao,
    nome: ve ? linha.nome : null,
    matricula: ve ? linha.matricula : null,
    podeCopiar: acoes.podeCopiar,
    podeCancelar: acoes.podeCancelar,
    podeBaixar: acoes.podeBaixar,
    revisao: linha.revisao,
    podeExcluir: acoes.podeExcluir,
  };
}

/** Item do histórico antigo (`GET /historico`): sem o campo de exclusão em andamento. */
export function itemHistorico(sessao: SessaoAutenticada, linha: LinhaSituacao): ItemHistorico {
  return montarItem(sessao, linha, false);
}

/** Item da busca (`GET /emissoes`); com exclusão pendente (só o admin vê), nenhuma ação. */
export function itemEmissao(sessao: SessaoAutenticada, linha: LinhaSituacao, exclusaoPendente: boolean): ItemEmissao {
  return { ...montarItem(sessao, linha, exclusaoPendente), exclusaoEmAndamento: exclusaoPendente };
}
