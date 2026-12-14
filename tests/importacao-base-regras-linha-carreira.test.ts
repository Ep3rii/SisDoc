// Etapa (a) da importação da base, avaliação e carreira (spec 003, T056; FR-023, FR-025): a função pura
// `avaliarLinha` em estagio_probatorio, avaliacao, avaliacao_fator, fator_avaliacao, progressao, promocao,
// capacitacao_titulacao e comissao_desenvolvimento, com N18, N19, N21, N22, N24 a N32, N33 e N38 (N30 com
// 29/02 + 3 anos = 28/02). Um caso que dispara e um que não, com o efeito do catálogo, o campo e o `rejeitada`.
// Sem banco; dados fictícios.
import { describe, it } from 'vitest';
import { dispara, naoDispara } from './apoio/regras-linha';

const GRUPO = [
  'estagio_probatorio',
  'avaliacao',
  'avaliacao_fator',
  'fator_avaliacao',
  'progressao',
  'promocao',
  'capacitacao_titulacao',
  'comissao_desenvolvimento',
] as const;
/** Resultado que não exige média, avanço nem efeito financeiro (efeito vazio é o certo). */
const NEGADA = { resultado: 'NEGADA', data_efeito_financeiro: '' };

describe('Etapa (a) da importação da base: avaliação e carreira', () => {
  it('a linha válida de cada planilha do grupo passa sem ocorrência', () => {
    for (const nome of GRUPO) naoDispara(nome, {}, 'nenhuma');
  });

  it('formato nas planilhas do grupo: decimal e data inválidos rejeitam (G9, G7)', () => {
    dispara('fator_avaliacao', { peso: 'UM' }, 'G9', 'peso', 'rejeitada');
    dispara('fator_avaliacao', { vigencia_inicio: '2015-02-29' }, 'G7', 'vigencia_inicio', 'rejeitada');
    dispara('capacitacao_titulacao', { id_documento: 'DOC1' }, 'G9', 'id_documento', 'rejeitada');
  });

  it('N18 dispara: fim do mandato antes do início', () => {
    dispara('comissao_desenvolvimento', { mandato_fim: '2019-12-31' }, 'N18', 'mandato_fim', 'rejeitada');
  });

  it('N18 não dispara: fim do mandato no dia do início', () => {
    naoDispara('comissao_desenvolvimento', { mandato_fim: '2020-01-01' }, 'N18');
  });

  it('N19 dispara: data_fim_prevista antes do início', () => {
    dispara('estagio_probatorio', { data_fim_prevista: '2009-12-31' }, 'N19', 'data_fim_prevista', 'rejeitada');
  });

  it('N19 não dispara: data_fim_prevista no dia do início', () => {
    naoDispara('estagio_probatorio', { data_fim_prevista: '2010-01-01' }, 'N19');
  });

  it('N21 dispara: nota da avaliação fora de 0 a 100, no campo da nota errada', () => {
    dispara('avaliacao', { nota_autoavaliacao: '-1' }, 'N21', 'nota_autoavaliacao', 'rejeitada');
    dispara('avaliacao', { nota_chefia: '100.01' }, 'N21', 'nota_chefia', 'rejeitada');
    dispara('avaliacao', { nota_final: '150' }, 'N21', 'nota_final', 'rejeitada');
  });

  it('N21 não dispara: notas nos limites 0 e 100', () => {
    naoDispara('avaliacao', { nota_autoavaliacao: '100.00', nota_chefia: '90.00', nota_final: '95.00' }, 'N21');
    naoDispara('avaliacao', { nota_final: '0' }, 'N21');
  });

  it('N22 dispara: nota do fator fora de 0 a 100', () => {
    dispara('avaliacao_fator', { nota: '100.5' }, 'N22', 'nota', 'rejeitada');
    dispara('avaliacao_fator', { nota: '-1' }, 'N22', 'nota', 'rejeitada');
  });

  it('N22 não dispara: nota do fator 0 e 100', () => {
    naoDispara('avaliacao_fator', { nota: '0' }, 'N22');
    naoDispara('avaliacao_fator', { nota: '100' }, 'N22');
  });

  it('N24 dispara: padrão fora de A a J, no campo do padrão errado', () => {
    dispara('progressao', { padrao_anterior: 'K' }, 'N24', 'padrao_anterior', 'rejeitada');
    dispara('progressao', { padrao_novo: 'X' }, 'N24', 'padrao_novo', 'rejeitada');
  });

  it('N24 não dispara: padrões I e J', () => {
    naoDispara('progressao', { padrao_anterior: 'I', padrao_novo: 'J' }, 'N24');
  });

  it('N25 dispara: padrão novo pula mais de uma letra', () => {
    dispara('progressao', { padrao_anterior: 'C', padrao_novo: 'E' }, 'N25', 'padrao_novo', 'rejeitada');
  });

  it('N25 não dispara: padrão novo na letra seguinte', () => {
    naoDispara('progressao', { padrao_anterior: 'A', padrao_novo: 'B' }, 'N25');
  });

  it('N26 dispara: CONCEDIDA sem avanço de padrão só avisa', () => {
    dispara('progressao', { padrao_anterior: 'C', padrao_novo: 'C' }, 'N26', 'padrao_novo', 'aviso');
  });

  it('N26 não dispara: NEGADA sem avanço de padrão', () => {
    naoDispara('progressao', { ...NEGADA, padrao_anterior: 'C', padrao_novo: 'C' }, 'N26');
  });

  it('N27 dispara: progressão CONCEDIDA com média abaixo de 70', () => {
    dispara('progressao', { media_avaliacoes: '69.99' }, 'N27', 'media_avaliacoes', 'rejeitada');
  });

  it('N27 não dispara: CONCEDIDA com média 70 e NEGADA com média baixa', () => {
    naoDispara('progressao', { media_avaliacoes: '70.00' }, 'N27');
    naoDispara('progressao', { ...NEGADA, media_avaliacoes: '50.00' }, 'N27');
  });

  it('N28 dispara: promoção CONCEDIDA com média abaixo de 70', () => {
    dispara('promocao', { media_3_ultimas: '69.99' }, 'N28', 'media_3_ultimas', 'rejeitada');
  });

  it('N28 não dispara: CONCEDIDA com média 70 e NEGADA com média baixa', () => {
    naoDispara('promocao', { media_3_ultimas: '70' }, 'N28');
    naoDispara('promocao', { ...NEGADA, media_3_ultimas: '60.00' }, 'N28');
  });

  it('N29 dispara: média fora de 0 a 100, no campo da média', () => {
    dispara('progressao', { media_avaliacoes: '100.01' }, 'N29', 'media_avaliacoes', 'rejeitada');
    dispara('promocao', { ...NEGADA, media_3_ultimas: '-0.50' }, 'N29', 'media_3_ultimas', 'rejeitada');
  });

  it('N29 não dispara: médias 100 e 0', () => {
    naoDispara('progressao', { media_avaliacoes: '100.00' }, 'N29');
    naoDispara('promocao', { ...NEGADA, media_3_ultimas: '0' }, 'N29');
  });

  it('N30 dispara: processamento antes do início do interstício + 3 anos civis', () => {
    dispara('progressao', { data_processamento: '2017-12-31' }, 'N30', 'data_processamento', 'rejeitada');
    dispara('promocao', { data_processamento: '2016-12-31' }, 'N30', 'data_processamento', 'rejeitada');
  });

  it('N30 não dispara: processamento exatamente no início + 3 anos', () => {
    naoDispara('progressao', { data_processamento: '2018-01-01' }, 'N30');
    naoDispara('promocao', { data_processamento: '2017-01-01' }, 'N30');
  });

  it('N30 dispara: início em 29/02 e processamento antes de 28/02 três anos depois', () => {
    const caso = {
      inicio_intersticio: '2016-02-29',
      data_processamento: '2019-02-27',
      data_efeito_financeiro: '2019-03-01',
    };
    dispara('progressao', caso, 'N30', 'data_processamento', 'rejeitada');
  });

  it('N30 não dispara: início em 29/02 e processamento em 28/02 três anos depois', () => {
    const caso = {
      inicio_intersticio: '2016-02-29',
      data_processamento: '2019-02-28',
      data_efeito_financeiro: '2019-03-01',
    };
    naoDispara('progressao', caso, 'N30');
  });

  it('N31 dispara: CONCEDIDA sem data de efeito financeiro', () => {
    dispara('progressao', { data_efeito_financeiro: '' }, 'N31', 'data_efeito_financeiro', 'rejeitada');
    dispara('promocao', { data_efeito_financeiro: '' }, 'N31', 'data_efeito_financeiro', 'rejeitada');
  });

  it('N31 não dispara: NEGADA sem data de efeito financeiro', () => {
    naoDispara('progressao', NEGADA, 'N31');
    naoDispara('promocao', NEGADA, 'N31');
  });

  it('N32 dispara: efeito financeiro antes do processamento só avisa', () => {
    dispara('progressao', { data_efeito_financeiro: '2018-05-31' }, 'N32', 'data_efeito_financeiro', 'aviso');
    dispara('promocao', { data_efeito_financeiro: '2017-05-31' }, 'N32', 'data_efeito_financeiro', 'aviso');
  });

  it('N32 não dispara: efeito financeiro no dia do processamento', () => {
    naoDispara('progressao', { data_efeito_financeiro: '2018-06-01' }, 'N32');
    naoDispara('promocao', { data_efeito_financeiro: '2017-06-01' }, 'N32');
  });

  it('N33 dispara: valor fora da lista do dicionário nas planilhas de carreira', () => {
    dispara('estagio_probatorio', { resultado: 'APROVADA' }, 'N33', 'resultado', 'rejeitada');
    dispara('avaliacao', { tipo: 'ANUAL' }, 'N33', 'tipo', 'rejeitada');
    dispara('progressao', { resultado: 'DEFERIDA' }, 'N33', 'resultado', 'rejeitada');
    dispara('promocao', { resultado: 'PENDENTE' }, 'N33', 'resultado', 'rejeitada');
    dispara('capacitacao_titulacao', { tipo: 'GRADUAÇÃO' }, 'N33', 'tipo', 'rejeitada');
  });

  it('N33 não dispara: outros valores da lista do dicionário', () => {
    naoDispara('estagio_probatorio', { resultado: 'REPROVADO' }, 'N33');
    naoDispara('avaliacao', { tipo: 'ESTÁGIO PROBATÓRIO' }, 'N33');
    naoDispara('progressao', NEGADA, 'N33');
    naoDispara('promocao', { resultado: 'AGUARDANDO VAGA/ORÇAMENTO', data_efeito_financeiro: '' }, 'N33');
    naoDispara('capacitacao_titulacao', { tipo: 'DOUTORADO' }, 'N33');
  });

  it('condicionais vazios do estágio passam: resultado e data de estabilidade', () => {
    naoDispara('estagio_probatorio', { resultado: '', data_estabilidade: '' }, 'N33');
  });

  it('N38 dispara: dias_suspensos negativo', () => {
    dispara('estagio_probatorio', { dias_suspensos: '-1' }, 'N38', 'dias_suspensos', 'rejeitada');
  });

  it('N38 não dispara: dias_suspensos positivo', () => {
    naoDispara('estagio_probatorio', { dias_suspensos: '15' }, 'N38');
  });
});
