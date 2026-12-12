// Módulos 4 e 5 da base (docs/DADOS_SISDOC.md, seções 5.5 e 5.6): ficha financeira e avaliação e carreira.
import { data, decimal, inteiro, simNao, texto, type CampoPlanilha } from './campos';

export const CAMPOS_EVENTO: readonly CampoPlanilha[] = [
  inteiro('cod_evento', 'sim'),
  texto('nome_evento', 'sim', 100),
  texto('tipo_evento', 'sim', 10),
  simNao('base_ipam', 'sim'),
  simNao('base_inss', 'sim'),
  simNao('usar_em_dof', 'sim'),
  simNao('usar_em_dtc', 'sim'),
];

export const CAMPOS_LANCAMENTO_FINANCEIRO: readonly CampoPlanilha[] = [
  texto('matricula', 'sim', 15),
  inteiro('ano', 'sim'),
  inteiro('mes', 'sim'),
  texto('tipo_folha', 'sim', 25),
  inteiro('cod_evento', 'sim'),
  decimal('quantidade', 'nao'),
  decimal('valor', 'sim', 'sensivel'),
];

export const CAMPOS_ESTAGIO_PROBATORIO: readonly CampoPlanilha[] = [
  texto('matricula', 'sim', 15),
  data('data_inicio', 'sim'),
  data('data_fim_prevista', 'sim'),
  inteiro('dias_suspensos', 'sim'),
  texto('resultado', 'condicional', 15),
  data('data_estabilidade', 'condicional'),
];

export const CAMPOS_AVALIACAO: readonly CampoPlanilha[] = [
  inteiro('id_avaliacao', 'sim'),
  texto('matricula', 'sim', 15),
  texto('tipo', 'sim', 20),
  texto('periodo_referencia', 'sim', 20),
  texto('avaliador_matricula', 'sim', 15),
  decimal('nota_autoavaliacao', 'sim'),
  decimal('nota_chefia', 'sim'),
  simNao('divergencia_maior_20', 'sim'),
  decimal('nota_final', 'sim'),
  texto('conceito', 'condicional', 15),
  texto('decisao_comissao', 'condicional', 60),
  data('data_ciencia', 'sim'),
  texto('recurso', 'nao', 200),
];

export const CAMPOS_AVALIACAO_FATOR: readonly CampoPlanilha[] = [
  inteiro('id_avaliacao', 'sim'),
  inteiro('fator', 'sim'),
  decimal('nota', 'sim'),
];

export const CAMPOS_FATOR_AVALIACAO: readonly CampoPlanilha[] = [
  inteiro('cod_fator', 'sim'),
  texto('descricao', 'sim', 100),
  decimal('peso', 'sim'),
  data('vigencia_inicio', 'sim'),
];

export const CAMPOS_PROGRESSAO: readonly CampoPlanilha[] = [
  texto('matricula', 'sim', 15),
  texto('padrao_anterior', 'sim', 1),
  texto('padrao_novo', 'sim', 1),
  data('inicio_intersticio', 'sim'),
  decimal('media_avaliacoes', 'sim'),
  data('data_processamento', 'sim'),
  data('data_efeito_financeiro', 'condicional'),
  texto('resultado', 'sim', 12),
];

export const CAMPOS_PROMOCAO: readonly CampoPlanilha[] = [
  texto('matricula', 'sim', 15),
  texto('classe_anterior', 'sim', 5),
  texto('classe_nova', 'sim', 5),
  data('inicio_intersticio', 'sim'),
  decimal('media_3_ultimas', 'sim'),
  data('data_processamento', 'sim'),
  data('data_efeito_financeiro', 'condicional'),
  texto('resultado', 'sim', 30),
];

export const CAMPOS_CAPACITACAO_TITULACAO: readonly CampoPlanilha[] = [
  texto('matricula', 'sim', 15),
  texto('tipo', 'sim', 15),
  texto('titulo_curso', 'sim', 200),
  texto('instituicao', 'sim', 200),
  inteiro('carga_horaria', 'sim'),
  data('data_conclusao', 'sim'),
  inteiro('id_documento', 'nao'),
];

export const CAMPOS_COMISSAO_DESENVOLVIMENTO: readonly CampoPlanilha[] = [
  texto('matricula_membro', 'sim', 15),
  texto('forma_ingresso', 'sim', 10),
  data('mandato_inicio', 'sim'),
  data('mandato_fim', 'sim'),
];
