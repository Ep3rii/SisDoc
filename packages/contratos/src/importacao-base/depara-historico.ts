// De-para, versão 1, do módulo 3 (histórico funcional e referências de dossiê; data-model.md da spec 003,
// seções 2.4, 2.5, 3.2 e 8). Só historico_vinculo, ferias e afastamento_licenca geram histórico (FR-013).
import {
  ampliado,
  atual,
  mapear,
  PELO_VINCULO,
  porCorrespondencia,
  soCruzamento,
  type DeparaPlanilha,
} from './depara-destinos';

export const DEPARA_HISTORICO_VINCULO: DeparaPlanilha = {
  planilha: 'historico_vinculo',
  campos: [
    mapear('matricula', atual('historico_funcional.matricula', PELO_VINCULO)),
    mapear('data_movimento', atual('historico_funcional.data_inicio')),
    mapear(
      'tipo_mudanca',
      porCorrespondencia('tipo_mudanca', 'historico_funcional.tipo_recebido', ['historico_funcional.tipo']),
    ),
    mapear('ato_numero', atual('historico_funcional.portaria')),
    mapear('ato_ano', atual('historico_funcional.portaria')),
    mapear('ato_descricao', atual('historico_funcional.descricao')),
    mapear('cod_vinculo', soCruzamento('Igual ao cod_vinculo do vínculo (C4)')),
    mapear('cod_cargo', ampliado('historico_funcional.evento_cargo_codigo')),
    mapear('cargo', atual('historico_funcional.evento_cargo')),
    mapear('horas_mensais', ampliado('historico_funcional.evento_horas_mensais')),
    mapear('cod_salario', atual('historico_funcional.evento_referencia')),
    mapear('valor_salario', ampliado('historico_funcional.evento_valor', { tambem: ['historico_financeiro.valor'] })),
  ],
};

export const DEPARA_HISTORICO_CARGO: DeparaPlanilha = {
  planilha: 'historico_cargo',
  campos: [
    mapear('matricula', atual('historico_financeiro.matricula', PELO_VINCULO)),
    mapear('cod_cargo', ampliado('historico_financeiro.cargo_codigo')),
    mapear('cargo', ampliado('historico_financeiro.cargo_descricao')),
    mapear('data_inicio', atual('historico_financeiro.data_inicio')),
    mapear('data_fim', atual('historico_financeiro.data_fim')),
    mapear('horas_mensais', ampliado('historico_financeiro.horas_mensais')),
    mapear('cod_referencia', atual('historico_financeiro.referencia')),
    mapear('letra_padrao', ampliado('historico_financeiro.letra_padrao')),
    mapear('tabela', ampliado('historico_financeiro.tabela_salarial')),
    mapear('nivel', ampliado('historico_financeiro.nivel', { tambem: ['vinculo.nivel'] })),
    mapear('classe', ampliado('historico_financeiro.classe', { tambem: ['vinculo.classe'] })),
    mapear('valor_salario', atual('historico_financeiro.valor')),
    mapear('cod_unidade', ampliado('historico_financeiro.lotacao_codigo')),
    mapear('unidade', ampliado('historico_financeiro.lotacao')),
    mapear('cod_unidade_pai', ampliado('historico_financeiro.secretaria_codigo')),
    mapear('unidade_pai', ampliado('historico_financeiro.secretaria')),
    mapear('especialidade', ampliado('historico_financeiro.especialidade')),
    mapear('carreira', ampliado('historico_financeiro.carreira')),
    mapear('observacao', atual('historico_financeiro.observacao')),
  ],
};

export const DEPARA_FERIAS: DeparaPlanilha = {
  planilha: 'ferias',
  campos: [
    mapear('movi_id', ampliado('historico_funcional.chave_carga')),
    mapear('matricula', atual('historico_funcional.matricula', PELO_VINCULO)),
    mapear('movimento', ampliado('historico_funcional.tipo_recebido')),
    mapear('data_inicio', atual('historico_funcional.data_inicio')),
    mapear('data_fim', atual('historico_funcional.data_fim')),
    mapear('qtd_dias', atual('historico_funcional.dias')),
    mapear('aquisitivo_inicio', atual('historico_funcional.aquisitivo_inicio')),
    mapear('aquisitivo_fim', atual('historico_funcional.aquisitivo_fim')),
    mapear(
      'status',
      porCorrespondencia('ferias_status', 'historico_funcional.situacao_recebida', ['historico_funcional.situacao']),
    ),
    mapear('memorando', ampliado('historico_funcional.memorando')),
    mapear('observacao', atual('historico_funcional.observacao')),
  ],
};

export const DEPARA_AFASTAMENTO_LICENCA: DeparaPlanilha = {
  planilha: 'afastamento_licenca',
  campos: [
    mapear('matricula', atual('historico_funcional.matricula', PELO_VINCULO)),
    mapear(
      'tipo_afastamento',
      porCorrespondencia('afastamento', 'historico_funcional.tipo_recebido', ['historico_funcional.tipo']),
    ),
    mapear('data_inicio', atual('historico_funcional.data_inicio')),
    mapear('data_fim', atual('historico_funcional.data_fim')),
    mapear('conta_efetivo_exercicio', ampliado('historico_funcional.conta_efetivo_exercicio')),
    mapear('suspende_estagio', ampliado('historico_funcional.suspende_estagio')),
    mapear('ato_numero', atual('historico_funcional.portaria')),
    mapear('ato_data', ampliado('historico_funcional.ato_data')),
  ],
};

export const DEPARA_ATO_FUNCIONAL: DeparaPlanilha = {
  planilha: 'ato_funcional',
  campos: [
    mapear('id_ato', ampliado('ato_funcional.id_ato')),
    mapear('matricula', ampliado('ato_funcional.matricula', PELO_VINCULO)),
    mapear('tipo_ato', ampliado('ato_funcional.tipo_ato')),
    mapear('numero_ato', ampliado('ato_funcional.numero_ato')),
    mapear('data_ato', ampliado('ato_funcional.data_ato')),
    mapear('data_publicacao_dom', ampliado('ato_funcional.data_publicacao_dom')),
    mapear('assunto', ampliado('ato_funcional.assunto')),
    mapear('data_efeito', ampliado('ato_funcional.data_efeito')),
    mapear('origem', ampliado('ato_funcional.origem')),
    mapear('id_documento', ampliado('ato_funcional.id_documento')),
  ],
};

export const DEPARA_DOCUMENTO_DIGITALIZADO: DeparaPlanilha = {
  planilha: 'documento_digitalizado',
  campos: [
    mapear('id_documento', ampliado('documento_referencia.id_documento')),
    mapear('matricula', ampliado('documento_referencia.matricula', PELO_VINCULO)),
    mapear('caminho_arquivo', ampliado('documento_referencia.caminho_arquivo')),
    mapear('pagina', ampliado('documento_referencia.pagina')),
    mapear('tipo_documento', ampliado('documento_referencia.tipo_documento')),
    mapear('texto_ocr', soCruzamento('Lido e não gravado até a decisão da pendência P4 (FR-018)')),
    mapear('status_ocr', ampliado('documento_referencia.status_ocr')),
    mapear('conferido_por', ampliado('documento_referencia.conferido_por')),
    mapear('data_conferencia', ampliado('documento_referencia.data_conferencia')),
  ],
};
