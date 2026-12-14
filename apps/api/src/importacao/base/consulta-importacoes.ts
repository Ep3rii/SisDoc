// Importações realizadas e situação da carga (spec 003, contracts/importacoes-api.md, seções 2 e 3). Só números,
// identificadores e nomes de quem agiu; nenhum valor de linha.
import type { CargaBaseDetalhe, CargaBaseResumo, PaginaImportacoes, SituacaoCargaBase } from '@sisdoc/contratos';
import type { ClienteSql } from './preparo/escritor-preparo';

type LinhaCarga = {
  id: string;
  canal: 'arquivo' | 'api';
  formato: 'base18' | 'pacote6';
  situacao: SituacaoCargaBase;
  fase: CargaBaseResumo['fase'];
  responsavel: string | null;
  iniciada_em: Date;
  concluida_em: Date | null;
  data_corte: string | null;
  lidas: string;
  retoma_carga_id: string | null;
  retomada_por: string | null;
  cursor: string;
};

const SELECAO = `
  SELECT c.id::text, c.canal, c.formato, c.situacao, c.fase, u.nome AS responsavel, c.iniciada_em, c.concluida_em,
         to_char(c.data_corte, 'YYYY-MM-DD') AS data_corte, c.retoma_carga_id::text,
         (SELECT r.id::text FROM importacao.carga r WHERE r.retoma_carga_id = c.id LIMIT 1) AS retomada_por,
         coalesce((SELECT sum(k.lidas) FROM importacao.carga_contagem k WHERE k.carga_id = c.id), 0)::text AS lidas,
         to_char(c.iniciada_em AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor
    FROM importacao.carga c LEFT JOIN seguranca.usuario u ON u.id = c.usuario_id`;

function resumo(linha: LinhaCarga): CargaBaseResumo {
  return {
    id: linha.id,
    canal: linha.canal,
    formato: linha.formato,
    situacao: linha.situacao,
    fase: linha.fase,
    responsavel: linha.responsavel,
    iniciadaEm: linha.iniciada_em.toISOString(),
    concluidaEm: linha.concluida_em?.toISOString() ?? null,
    dataCorte: linha.data_corte,
    totais: {
      lidas: Number(linha.lidas),
      incluir: 0,
      alterar: 0,
      inalteradas: 0,
      rejeitadas: 0,
      comAviso: 0,
      divergentes: 0,
      removidas: 0,
    },
    problemas: { rejeitadas: 0, divergentes: 0, avisos: 0 },
    podeDesfazer: false,
    motivoNaoDesfaz: linha.formato === 'base18' ? 'O desfazer da base entra numa próxima versão.' : null,
    retomaCargaId: linha.retoma_carga_id,
    retomadaPorCargaId: linha.retomada_por,
  };
}

export async function listarImportacoes(
  cliente: ClienteSql,
  consulta: { limite: number; cursor?: string; situacao?: SituacaoCargaBase },
): Promise<PaginaImportacoes> {
  const resultado = (await cliente.query(
    `${SELECAO}
      WHERE ($1::timestamptz IS NULL OR c.iniciada_em < $1::timestamptz) AND ($2::text IS NULL OR c.situacao = $2)
      ORDER BY c.iniciada_em DESC, c.id DESC LIMIT $3`,
    [consulta.cursor ?? null, consulta.situacao ?? null, consulta.limite + 1],
  )) as { rows: LinhaCarga[] };
  const itens = resultado.rows.slice(0, consulta.limite);
  return {
    itens: itens.map(resumo),
    proximoCursor: resultado.rows.length > consulta.limite ? itens[itens.length - 1].cursor : null,
  };
}

type LinhaDetalhe = {
  hash_pacote: string | null;
  manifesto: boolean | null;
  versao_depara: number | null;
  versao_catalogo: number | null;
  versoes_correspondencia: Record<string, number | null> | null;
  cancelado_por: string | null;
  cancelamento_pedido_em: Date | null;
  motivo_interrupcao: string | null;
  motivo_descarte: string | null;
  motivo_recusa: string | null;
  desfeita_por: string | null;
  desfeita_em: Date | null;
  desfazer_motivo: string | null;
};

const SELECAO_DETALHE = `
  SELECT c.hash_pacote, c.manifesto, c.versao_depara, c.versao_catalogo, c.versoes_correspondencia,
         uc.nome AS cancelado_por, c.cancelamento_pedido_em, c.motivo_interrupcao, c.motivo_descarte,
         c.motivo_recusa, ud.nome AS desfeita_por, c.desfeita_em, c.desfazer_motivo
    FROM importacao.carga c
    LEFT JOIN seguranca.usuario uc ON uc.id = c.cancelado_por
    LEFT JOIN seguranca.usuario ud ON ud.id = c.desfeita_por
   WHERE c.id = $1`;

async function linhas<T>(cliente: ClienteSql, sql: string, cargaId: string): Promise<T[]> {
  return ((await cliente.query(sql, [cargaId])) as { rows: T[] }).rows;
}

function versoes(linha: LinhaDetalhe): CargaBaseDetalhe['versoes'] {
  const correspondencia = (tipo: string) => linha.versoes_correspondencia?.[tipo] ?? null;
  return {
    depara: linha.versao_depara,
    catalogo: linha.versao_catalogo,
    correspondencias: {
      afastamento: correspondencia('afastamento'),
      ferias_status: correspondencia('ferias_status'),
      cod_vinculo: correspondencia('cod_vinculo'),
      tipo_mudanca: correspondencia('tipo_mudanca'),
    },
  };
}

/** Detalhe da carga; nulo se não existir. */
export async function detalharImportacao(cliente: ClienteSql, cargaId: string): Promise<CargaBaseDetalhe | null> {
  const [base] = await linhas<LinhaCarga>(cliente, `${SELECAO} WHERE c.id = $1`, cargaId);
  if (!base) return null;
  const [extra] = await linhas<LinhaDetalhe>(cliente, SELECAO_DETALHE, cargaId);
  const arquivos = await linhas<CargaBaseDetalhe['arquivos'][number]>(
    cliente,
    `SELECT nome, planilha, ano, linhas::int AS linhas, bytes::float8 AS bytes
       FROM importacao.carga_arquivo WHERE carga_id = $1 ORDER BY id`,
    cargaId,
  );
  const progresso = await linhas<CargaBaseDetalhe['progresso'][number] & { atualizadoEm: Date }>(
    cliente,
    `SELECT planilha, fase, linhas_total::float8 AS "linhasTotal", linhas_feitas::float8 AS "linhasFeitas",
            lotes_total AS "lotesTotal", lotes_feitos AS "lotesFeitos", atualizado_em AS "atualizadoEm"
       FROM importacao.carga_progresso WHERE carga_id = $1 ORDER BY atualizado_em, planilha`,
    cargaId,
  );
  return {
    ...resumo(base),
    arquivos,
    progresso: progresso.map((item) => ({ ...item, atualizadoEm: item.atualizadoEm.toISOString() })),
    contagens: await contagens(cliente, cargaId),
    porRegra: [],
    versoes: versoes(extra),
    resumoPacote: extra.hash_pacote,
    manifesto: extra.manifesto,
    modo: 'completa',
    canceladoPor: extra.cancelado_por,
    canceladoEm: extra.cancelamento_pedido_em?.toISOString() ?? null,
    motivoInterrupcao: extra.motivo_interrupcao,
    motivoDescarte: extra.motivo_descarte,
    motivoRecusa: extra.motivo_recusa,
    desfeitaPor: extra.desfeita_por,
    desfeitaEm: extra.desfeita_em?.toISOString() ?? null,
    desfazerMotivo: extra.desfazer_motivo,
    podeGravar: false,
    motivoNaoGrava: base.situacao === 'conferida' ? 'A gravação da base entra numa próxima versão.' : null,
  };
}

async function contagens(cliente: ClienteSql, cargaId: string): Promise<CargaBaseDetalhe['contagens']> {
  return linhas(
    cliente,
    `SELECT planilha, lidas::float8 AS lidas, normalizadas::float8 AS normalizadas,
            rejeitadas_diretas::float8 AS "rejeitadasDiretas", rejeitadas_cascata::float8 AS "rejeitadasCascata",
            com_aviso::float8 AS "comAviso", incluir::float8 AS incluir, alterar::float8 AS alterar,
            inalteradas::float8 AS inalteradas, divergentes::float8 AS divergentes, removidas::float8 AS removidas
       FROM importacao.carga_contagem WHERE carga_id = $1 ORDER BY planilha`,
    cargaId,
  );
}
