// De-para, versão 1, dos módulos 4 e 5 (ficha financeira e avaliação e carreira; data-model.md da spec 003,
// seções 3.1, 3.3 e 8). Todas as colunas são do núcleo ampliado.
import { ampliado, mapear, PELO_VINCULO, soCruzamento, type DeparaPlanilha } from './depara-destinos';

const MARCACAO_DA_AREA = 'Marcação mantida no SisDoc pela área; a do pacote só é conferida (X1, X2)';

function todosAmpliados(planilha: string, tabela: string, campos: readonly string[]): DeparaPlanilha {
  return {
    planilha,
    campos: campos.map((campo) =>
      mapear(campo, ampliado(`${tabela}.${campo}`, campo === 'matricula' ? PELO_VINCULO : {})),
    ),
  };
}

export const DEPARA_EVENTO: DeparaPlanilha = {
  planilha: 'evento',
  campos: [
    mapear('cod_evento', ampliado('evento.cod_evento')),
    mapear('nome_evento', ampliado('evento.nome_evento')),
    mapear('tipo_evento', ampliado('evento.tipo_evento')),
    mapear('base_ipam', soCruzamento(MARCACAO_DA_AREA)),
    mapear('base_inss', soCruzamento(MARCACAO_DA_AREA)),
    mapear('usar_em_dof', soCruzamento(MARCACAO_DA_AREA)),
    mapear('usar_em_dtc', soCruzamento(MARCACAO_DA_AREA)),
  ],
};

export const DEPARA_LANCAMENTO_FINANCEIRO = todosAmpliados('lancamento_financeiro', 'lancamento_financeiro', [
  'matricula',
  'ano',
  'mes',
  'tipo_folha',
  'cod_evento',
  'quantidade',
  'valor',
]);

export const DEPARA_ESTAGIO_PROBATORIO = todosAmpliados('estagio_probatorio', 'estagio_probatorio', [
  'matricula',
  'data_inicio',
  'data_fim_prevista',
  'dias_suspensos',
  'resultado',
  'data_estabilidade',
]);

export const DEPARA_AVALIACAO = todosAmpliados('avaliacao', 'avaliacao', [
  'id_avaliacao',
  'matricula',
  'tipo',
  'periodo_referencia',
  'avaliador_matricula',
  'nota_autoavaliacao',
  'nota_chefia',
  'divergencia_maior_20',
  'nota_final',
  'conceito',
  'decisao_comissao',
  'data_ciencia',
  'recurso',
]);

export const DEPARA_AVALIACAO_FATOR = todosAmpliados('avaliacao_fator', 'avaliacao_fator', [
  'id_avaliacao',
  'fator',
  'nota',
]);

export const DEPARA_FATOR_AVALIACAO = todosAmpliados('fator_avaliacao', 'fator_avaliacao', [
  'cod_fator',
  'descricao',
  'peso',
  'vigencia_inicio',
]);

export const DEPARA_PROGRESSAO = todosAmpliados('progressao', 'progressao', [
  'matricula',
  'padrao_anterior',
  'padrao_novo',
  'inicio_intersticio',
  'media_avaliacoes',
  'data_processamento',
  'data_efeito_financeiro',
  'resultado',
]);

export const DEPARA_PROMOCAO = todosAmpliados('promocao', 'promocao', [
  'matricula',
  'classe_anterior',
  'classe_nova',
  'inicio_intersticio',
  'media_3_ultimas',
  'data_processamento',
  'data_efeito_financeiro',
  'resultado',
]);

export const DEPARA_CAPACITACAO_TITULACAO = todosAmpliados('capacitacao_titulacao', 'capacitacao_titulacao', [
  'matricula',
  'tipo',
  'titulo_curso',
  'instituicao',
  'carga_horaria',
  'data_conclusao',
  'id_documento',
]);

export const DEPARA_COMISSAO_DESENVOLVIMENTO: DeparaPlanilha = {
  planilha: 'comissao_desenvolvimento',
  campos: [
    mapear('matricula_membro', ampliado('comissao_desenvolvimento.matricula', PELO_VINCULO)),
    mapear('forma_ingresso', ampliado('comissao_desenvolvimento.forma_ingresso')),
    mapear('mandato_inicio', ampliado('comissao_desenvolvimento.mandato_inicio')),
    mapear('mandato_fim', ampliado('comissao_desenvolvimento.mandato_fim')),
  ],
};
