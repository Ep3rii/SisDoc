// Regras de coerência entre tabelas, etapa (d). Todas avisam: a linha entra e a divergência fica para
// conferência. Nenhuma marca a falta de uma linha rejeitada ou divergente no mesmo pacote; aponta a causa raiz.
// Leituras adotadas onde a fonte era ambígua: specs/003-importacao-base-18/medicao-regras-cr.md.
import { regra, TODAS_AS_PLANILHAS, type EtapaRegra, type RegraCatalogo } from './regra-catalogo';
import type { NomePlanilha } from './planilhas';

const CONFERIR_COERENCIA = 'Conferir as duas tabelas na origem e corrigir a que estiver errada.';

function coerencia(codigo: string, planilhas: readonly NomePlanilha[], campo: string, condicao: string): RegraCatalogo {
  const etapa: EtapaRegra = 'd';
  return regra({ codigo, etapa, planilhas, campo, condicao, efeito: 'aviso', oQueFazer: CONFERIR_COERENCIA });
}

export const REGRAS_COERENCIA: readonly RegraCatalogo[] = [
  coerencia(
    'C1',
    ['vinculo', 'historico_cargo'],
    'data_fim',
    'Vínculo ativo sem exatamente um período aberto; desligado com período aberto; fim do último período diferente da demissão',
  ),
  coerencia(
    'C2',
    ['vinculo', 'historico_cargo'],
    'cod_cargo, letra_padrao, tabela, nivel, cod_unidade, cod_unidade_pai',
    'Período aberto com cargo, letra, tabela, nível, lotação ou secretaria diferentes dos do vínculo',
  ),
  coerencia(
    'C3',
    ['historico_cargo'],
    'data_inicio, data_fim',
    'Períodos sobrepostos, com lacuna (o seguinte não começa no dia seguinte) ou antes da admissão; 1º fora da admissão',
  ),
  coerencia(
    'C4',
    ['vinculo', 'historico_vinculo'],
    'tipo_mudanca, cod_vinculo',
    'Sem uma ADMISSÃO na admissão; desligado sem um DESLIGAMENTO na demissão; ativo com desligamento; readaptado sem READAPTAÇÃO; cod_vinculo diferente',
  ),
  coerencia(
    'C5',
    ['historico_vinculo', 'ato_funcional', 'progressao', 'promocao'],
    'data_movimento, data_efeito, data_efeito_financeiro',
    'Movimento, ato ou efeito depois do desligamento',
  ),
  coerencia(
    'C6',
    ['vinculo', 'historico_vinculo'],
    'comissionado, cod_cargo_comissionado, cod_cargo_atual',
    'Efetivos e estabilizados: comissionado sem nomeação em comissão aberta, ou o contrário; cargos atual, efetivo e em comissão incoerentes; desligado com nomeação sem exoneração',
  ),
  coerencia(
    'C6a',
    ['vinculo', 'historico_vinculo', 'historico_cargo'],
    'comissionado, cod_cargo_comissionado, cod_cargo_atual, cod_cargo_efetivo',
    'Comissionados puros: ativo não comissionado ou com cargos diferentes entre si; desligado comissionado; nomeação em comissão no histórico; período fora da TAB-CC',
  ),
  coerencia(
    'C7',
    ['ato_funcional', 'historico_vinculo', 'afastamento_licenca'],
    'assunto, data_efeito, numero_ato',
    'Ato sem fato, fato do histórico sem ato, ligação ambígua ou número do ato diferente (ano da data de efeito)',
  ),
  coerencia(
    'C8',
    ['progressao', 'promocao', 'historico_vinculo'],
    'resultado, data_efeito_financeiro',
    'Concedida sem a linha PROGRESSÃO ou PROMOÇÃO no histórico na data de efeito, ou linha no histórico sem concedida',
  ),
  coerencia(
    'C9',
    ['progressao', 'promocao', 'vinculo', 'historico_cargo'],
    'letra_padrao, classe',
    'Letra do vínculo ou classe do último período diferente da última progressão ou promoção concedida até o desligamento ou o corte',
  ),
  coerencia(
    'C10',
    ['progressao', 'promocao', 'vinculo', 'estagio_probatorio'],
    'inicio_intersticio',
    'Vínculo que não é efetivo nem estabilizado; efetivo sem estágio APROVADO até o processamento; interstício diferente do da anterior',
  ),
  coerencia(
    'C11',
    ['ferias', 'vinculo'],
    'data_inicio, data_fim, aquisitivo_inicio, aquisitivo_fim',
    'Gozo ou aquisitivo antes da admissão; aquisitivo depois do desligamento; fim do gozo depois do desligamento',
  ),
  coerencia(
    'C12',
    ['afastamento_licenca', 'vinculo'],
    'data_inicio, data_fim',
    'Início antes da admissão ou fim depois do desligamento; afastamentos da mesma matrícula sobrepostos',
  ),
  coerencia(
    'C13',
    ['estagio_probatorio', 'vinculo', 'historico_vinculo'],
    'resultado, data_inicio, data_estabilidade',
    'Estágio de quem não é efetivo; efetivo sem estágio; início diferente da admissão; REPROVADO sem desligamento por reprovação, ou o contrário; estabilidade diferente do fim previsto',
  ),
  coerencia(
    'C14',
    ['avaliacao', 'vinculo'],
    'avaliador_matricula, tipo, data_ciencia',
    'Avaliador igual ao avaliado; avaliação de estágio de quem não é efetivo; ciência fora do período do vínculo',
  ),
  coerencia(
    'C15',
    ['avaliacao', 'avaliacao_fator', 'fator_avaliacao'],
    'fator, decisao_comissao',
    'Número de fatores diferente de 5; fator fora do conjunto vigente no ano (só desempenho anual); decisão da comissão sem divergência, ou o contrário',
  ),
  coerencia(
    'C16',
    ['lancamento_financeiro', 'vinculo'],
    'ano, mes',
    'Competência antes do mês da admissão ou depois do mês do desligamento',
  ),
  coerencia(
    'C17',
    TODAS_AS_PLANILHAS,
    'datas de fatos já ocorridos',
    'Data de fato já ocorrido depois da data de corte; nas férias que não estão ABERTA, só o início do gozo',
  ),
  coerencia(
    'C18',
    ['ato_funcional', 'documento_digitalizado'],
    'id_documento',
    'Documento do ato de outra matrícula, ou o mesmo documento ligado a mais de um ato',
  ),
];
