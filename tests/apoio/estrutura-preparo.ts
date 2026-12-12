// Estrutura esperada dos esquemas importacao (ampliado) e preparo (spec 003, data-model.md, seções 4 e 5).
import type { PlanilhaBase } from '@sisdoc/contratos';

/** Colunas novas de importacao.carga e de carga_ocorrencia e as colunas das 7 tabelas novas (seções 4.1 a 4.3). */
export const COLUNAS_IMPORTACAO_NOVAS: Record<string, string[]> = {
  'importacao.carga': [
    'formato',
    'fase',
    'data_corte',
    'manifesto',
    'versao_depara',
    'versao_catalogo',
    'versoes_correspondencia',
    'retoma_carga_id',
    'conferida_em',
    'gravacao_iniciada_em',
    'cancelamento_pedido_em',
    'cancelado_por',
    'interrompida_em',
    'motivo_interrupcao',
    'motivo_descarte',
    'motivo_recusa',
    'desfazer_motivo',
    'desfeita_por',
    'pulso_em',
  ],
  'importacao.carga_ocorrencia': [
    'arquivo',
    'regra',
    'campo',
    'causa_ocorrencia_id',
    'valor_original',
    'valor_novo',
    'valor_original_cifrado',
    'valor_novo_cifrado',
    'nao_recalculado',
  ],
  'importacao.carga_arquivo': ['carga_id', 'nome', 'planilha', 'ano', 'linhas', 'bytes', 'sha256'],
  'importacao.carga_progresso': [
    'carga_id',
    'planilha',
    'fase',
    'linhas_total',
    'linhas_feitas',
    'lotes_total',
    'lotes_feitos',
    'atualizado_em',
  ],
  'importacao.carga_contagem': [
    'carga_id',
    'planilha',
    'lidas',
    'normalizadas',
    'rejeitadas_diretas',
    'rejeitadas_cascata',
    'com_aviso',
    'incluir',
    'alterar',
    'inalteradas',
    'divergentes',
    'removidas',
  ],
  'importacao.carga_cascata': ['carga_id', 'causa_ocorrencia_id', 'planilha', 'arquivo', 'total', 'linhas'],
  'importacao.versao_artefato': ['tipo', 'versao', 'sha256', 'conteudo', 'registrada_em'],
  'importacao.correspondencia_versao': [
    'id',
    'tipo',
    'versao',
    'referencia_aprovacao',
    'registrada_por',
    'registrada_em',
  ],
  'importacao.correspondencia_item': ['versao_id', 'codigo_origem', 'valor'],
};

/** Colunas comuns a toda tabela do preparo, com o tipo do information_schema (seção 5). */
export const COLUNAS_COMUNS_PREPARO: [string, string][] = [
  ['linha', 'integer'],
  ['arquivo', 'integer'],
  ['resumo_bruto', 'bytea'],
  ['estado', 'text'],
  ['causa_ocorrencia_id', 'bigint'],
  ['acao', 'text'],
  ['chave_bruta', 'text'],
  ['registro_destino', 'text'],
];

const TIPOS_PREPARO: Record<string, string> = {
  texto: 'text',
  inteiro: 'bigint',
  decimal: 'numeric',
  data: 'date',
  sim_nao: 'boolean',
};

/** Nome físico da coluna cifrada, como no núcleo: feminino em `observacao` e `descricao`. */
export function colunaCifrada(campo: string): string {
  return ['observacao', 'descricao'].includes(campo) ? `${campo}_cifrada` : `${campo}_cifrado`;
}

/**
 * Uma coluna tipada por campo; os cifrados em `*_cifrado` (bytea) e o CPF também em `cpf_hash`. O `texto_ocr`
 * não entra no preparo: é lido e descartado (FR-018), e nenhuma regra o usa.
 */
export function colunasPreparoEsperadas(planilha: PlanilhaBase): [string, string][] {
  return planilha.campos
    .filter((campo) => campo.tipo !== 'texto_longo')
    .flatMap((campo): [string, string][] => {
      if (campo.protecao !== 'cifrado') return [[campo.nome, TIPOS_PREPARO[campo.tipo]]];
      const cifrada: [string, string] = [colunaCifrada(campo.nome), 'bytea'];
      return campo.nome === 'cpf' ? [cifrada, ['cpf_hash', 'bytea']] : [cifrada];
    });
}
