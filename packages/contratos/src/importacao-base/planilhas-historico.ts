// Módulo 3 da base (docs/DADOS_SISDOC.md, seção 5.4): histórico funcional e referências de dossiê.
import { data, decimal, inteiro, simNao, texto, textoLongo, type CampoPlanilha } from './campos';

export const CAMPOS_HISTORICO_VINCULO: readonly CampoPlanilha[] = [
  texto('matricula', 'sim', 15),
  data('data_movimento', 'sim'),
  texto('tipo_mudanca', 'sim', 60),
  texto('ato_numero', 'sim', 10),
  inteiro('ato_ano', 'sim'),
  texto('ato_descricao', 'sim', 255, 'cifrado'),
  inteiro('cod_vinculo', 'sim'),
  inteiro('cod_cargo', 'sim'),
  texto('cargo', 'sim', 100),
  inteiro('horas_mensais', 'sim'),
  texto('cod_salario', 'nao', 10),
  decimal('valor_salario', 'nao', 'sensivel'),
];

export const CAMPOS_HISTORICO_CARGO: readonly CampoPlanilha[] = [
  texto('matricula', 'sim', 15),
  inteiro('cod_cargo', 'sim'),
  texto('cargo', 'sim', 100),
  data('data_inicio', 'sim'),
  data('data_fim', 'condicional'),
  inteiro('horas_mensais', 'sim'),
  texto('cod_referencia', 'sim', 15),
  texto('letra_padrao', 'sim', 1),
  texto('tabela', 'sim', 15),
  texto('nivel', 'sim', 20),
  texto('classe', 'sim', 5),
  decimal('valor_salario', 'sim', 'sensivel'),
  inteiro('cod_unidade', 'sim'),
  texto('unidade', 'sim', 100),
  inteiro('cod_unidade_pai', 'nao'),
  texto('unidade_pai', 'nao', 100),
  texto('especialidade', 'nao', 100),
  texto('carreira', 'sim', 60),
  texto('observacao', 'nao', 255),
];

export const CAMPOS_FERIAS: readonly CampoPlanilha[] = [
  inteiro('movi_id', 'sim'),
  texto('matricula', 'sim', 15),
  texto('movimento', 'sim', 60),
  data('data_inicio', 'sim'),
  data('data_fim', 'sim'),
  inteiro('qtd_dias', 'sim'),
  data('aquisitivo_inicio', 'sim'),
  data('aquisitivo_fim', 'sim'),
  texto('status', 'sim', 20),
  texto('memorando', 'nao', 30),
  texto('observacao', 'nao', 255, 'cifrado'),
];

export const CAMPOS_AFASTAMENTO_LICENCA: readonly CampoPlanilha[] = [
  texto('matricula', 'sim', 15),
  texto('tipo_afastamento', 'sim', 60),
  data('data_inicio', 'sim'),
  data('data_fim', 'sim'),
  simNao('conta_efetivo_exercicio', 'sim'),
  simNao('suspende_estagio', 'sim'),
  texto('ato_numero', 'nao', 15),
  data('ato_data', 'nao'),
];

export const CAMPOS_ATO_FUNCIONAL: readonly CampoPlanilha[] = [
  inteiro('id_ato', 'sim'),
  texto('matricula', 'sim', 15),
  texto('tipo_ato', 'sim', 20),
  texto('numero_ato', 'sim', 20),
  data('data_ato', 'sim'),
  data('data_publicacao_dom', 'nao'),
  texto('assunto', 'sim', 60),
  data('data_efeito', 'sim'),
  texto('origem', 'sim', 20),
  inteiro('id_documento', 'condicional'),
];

export const CAMPOS_DOCUMENTO_DIGITALIZADO: readonly CampoPlanilha[] = [
  inteiro('id_documento', 'sim'),
  texto('matricula', 'sim', 15),
  texto('caminho_arquivo', 'sim', 500),
  inteiro('pagina', 'sim'),
  texto('tipo_documento', 'sim', 60),
  textoLongo('texto_ocr', 'nao'),
  texto('status_ocr', 'sim', 12),
  texto('conferido_por', 'condicional', 15),
  data('data_conferencia', 'condicional'),
];
