// Etapa (e): recálculo dos valores que vêm prontos (DI-5). O recebido continua gravado; se não bater, aviso
// com o esperado e o recebido, ou "não recalculado" com a causa raiz. Etapa (f): o que fica para a área.
// R6 e R7 ficam como proposta até a P7; N37 só roda com a marcação base_ipam aprovada (FR-031).
import { regra, type RegraCatalogo } from './regra-catalogo';
import type { NomePlanilha } from './planilhas';

const CONFERIR_RECALCULO = 'Conferir o valor recebido na origem; o recebido fica gravado e o recalculado só no aviso.';

function recalculo(
  codigo: string,
  planilha: NomePlanilha,
  campo: string,
  condicao: string,
  situacao: 'ativa' | 'proposta' = 'ativa',
): RegraCatalogo {
  return regra({
    codigo,
    etapa: 'e',
    planilhas: [planilha],
    campo,
    condicao,
    efeito: 'aviso',
    oQueFazer: CONFERIR_RECALCULO,
    situacao,
  });
}

export const REGRAS_RECALCULO: readonly RegraCatalogo[] = [
  recalculo(
    'R1',
    'avaliacao',
    'nota_chefia',
    'Soma de nota × peso dos 5 fatores aceitos, tolerância de 0,01; fora disso, não recalculado',
  ),
  recalculo(
    'R2',
    'avaliacao',
    'nota_final',
    'Igual à nota_chefia, salvo decisão NOTA REVISTA PELA COMISSÃO (então não é recalculada)',
  ),
  recalculo(
    'N23',
    'avaliacao',
    'divergencia_maior_20',
    '|auto − chefia| / chefia maior que 0,20; usa só a própria linha, inclusive nas rejeitadas em cascata',
  ),
  recalculo(
    'R3',
    'avaliacao',
    'conceito',
    'Só estágio: INSATISFATÓRIO < 60 ≤ REGULAR < 75 ≤ BOM < 90 ≤ EXCELENTE, pela nota final',
  ),
  recalculo(
    'N20',
    'ferias',
    'qtd_dias',
    'fim − início + 1; usa só a própria linha, inclusive nas rejeitadas em cascata',
  ),
  recalculo(
    'R4',
    'estagio_probatorio',
    'dias_suspensos',
    'Soma de (fim − início + 1) dos afastamentos com suspende_estagio = SIM que começam antes do fim já prorrogado',
  ),
  recalculo(
    'R5',
    'estagio_probatorio',
    'data_fim_prevista',
    'Início + 3 anos civis + dias_suspensos dias (29/02 + 3 anos = 28/02 quando o ano não é bissexto)',
  ),
  recalculo(
    'R6',
    'progressao',
    'media_avaliacoes',
    'Média das notas finais das avaliações anuais depois do ano do início do interstício e até o do processamento, as duas arredondadas a 2 casas',
    'proposta',
  ),
  recalculo(
    'R7',
    'promocao',
    'media_3_ultimas',
    'Média das notas finais das 3 últimas avaliações anuais até o ano do processamento, as duas arredondadas a 2 casas',
    'proposta',
  ),
];

const PENDENCIA_DA_AREA = 'A área registra a correspondência aprovada; o próximo pacote inclui a linha.';

export const REGRAS_AREA: readonly RegraCatalogo[] = [
  regra({
    codigo: 'X1',
    etapa: 'f',
    planilhas: ['evento'],
    campo: 'base_ipam, base_inss, usar_em_dof, usar_em_dtc',
    condicao: 'Evento novo, sem marcação no SisDoc; o evento e os lançamentos entram',
    efeito: 'aviso',
    oQueFazer: 'A área marca o evento no SisDoc, com a referência da aprovação.',
  }),
  regra({
    codigo: 'X2',
    etapa: 'f',
    planilhas: ['evento'],
    campo: 'base_ipam, base_inss, usar_em_dof, usar_em_dtc',
    condicao: 'Marcação do pacote diferente da do SisDoc; vale a do SisDoc',
    efeito: 'aviso',
    oQueFazer: 'Conferir com a área qual marcação vale; a do SisDoc continua valendo.',
  }),
  regra({
    codigo: 'X3',
    etapa: 'f',
    planilhas: ['afastamento_licenca'],
    campo: 'tipo_afastamento',
    condicao: 'tipo_afastamento sem correspondência aprovada com o tipo do histórico',
    efeito: 'rejeita',
    oQueFazer: PENDENCIA_DA_AREA,
  }),
  regra({
    codigo: 'X4',
    etapa: 'f',
    planilhas: ['ferias'],
    campo: 'status',
    condicao: 'status das férias sem correspondência aprovada com a situação; a situação não é gravada vazia',
    efeito: 'rejeita',
    oQueFazer: PENDENCIA_DA_AREA,
  }),
  regra({
    codigo: 'X5',
    etapa: 'f',
    planilhas: ['vinculo'],
    campo: 'cod_vinculo',
    condicao: 'cod_vinculo sem correspondência aprovada com regime jurídico e tipo de vínculo; leva a cascata',
    efeito: 'rejeita',
    oQueFazer: PENDENCIA_DA_AREA,
  }),
  regra({
    codigo: 'X6',
    etapa: 'f',
    planilhas: ['historico_vinculo'],
    campo: 'tipo_mudanca',
    condicao: 'tipo_mudanca sem correspondência aprovada com o tipo do histórico',
    efeito: 'rejeita',
    oQueFazer: PENDENCIA_DA_AREA,
  }),
  regra({
    codigo: 'N37',
    etapa: 'f',
    planilhas: ['lancamento_financeiro'],
    campo: 'valor',
    condicao:
      'IPAM (evento 810) diferente da alíquota sobre a base marcada pela área, por matrícula e mês, só na folha Pagamento',
    efeito: 'aviso',
    oQueFazer: 'Conferir o desconto do IPAM com a área; a regra só roda com a marcação base_ipam aprovada.',
    situacao: 'condicionada',
  }),
];
