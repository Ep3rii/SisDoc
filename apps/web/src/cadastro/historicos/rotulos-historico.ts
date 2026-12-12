// Rótulos legíveis e forma de exibição dos históricos funcional e financeiro (spec 002, FR-008, FR-009; fatia 7, T122).
// Só apresentação: o dado gravado não muda. O código gravado (ex.: FERIAS) continua indo à API no filtro, e um código
// desconhecido aparece como veio, sem tradução inventada. Os códigos são os do banco (esquema.sql,
// historico_funcional_tipo_check, historico_financeiro_tipo_check, situacao e terço das férias).
import { dataTabela } from '../../compartilhado/datas-tabela';

export type TabelaHistorico = 'historico_funcional' | 'historico_financeiro';

/** Tipos do histórico funcional, na ordem do banco, com acento e por extenso. */
export const TIPOS_FUNCIONAL: ReadonlyArray<readonly [codigo: string, rotulo: string]> = [
  ['LICENCA_PREMIO', 'Licença-prêmio'],
  ['LICENCA_SAUDE', 'Licença saúde'],
  ['LICENCA_SEM_REMUNERACAO', 'Licença sem remuneração'],
  ['INCORPORACAO_PUBLICA', 'Incorporação de tempo público'],
  ['INCORPORACAO_PRIVADA', 'Incorporação de tempo privado'],
  ['INCORPORACAO_LICENCA_PREMIO', 'Incorporação de licença-prêmio'],
  ['LICENCA_CAPACITACAO', 'Licença capacitação'],
  ['LICENCA_OUTRA', 'Outra licença'],
  ['FERIAS', 'Férias'],
  ['FALTA', 'Falta'],
  ['ABONO', 'Abono'],
  ['PROMOCAO', 'Promoção'],
  ['PROGRESSAO', 'Progressão'],
  ['EVENTO', 'Evento funcional'],
  ['REGISTRO_GERAL', 'Registro geral'],
  ['OBSERVACAO', 'Observação'],
];

/** Grupos do histórico financeiro (FR-009), na ordem da spec: Salário, Comissão e Vantagem. */
export const TIPOS_FINANCEIRO: ReadonlyArray<readonly [codigo: string, rotulo: string]> = [
  ['SALARIO', 'Salário'],
  ['COMISSAO', 'Comissão'],
  ['VANTAGEM', 'Vantagem'],
];

/**
 * Colunas de cada histórico, na ordem de leitura. A primeira (data de início, a da ordenação) fica fixa na rolagem
 * horizontal. As colunas sem nenhum valor na página não aparecem (a tabela fica estreita no filtro por tipo).
 */
export const COLUNAS: Readonly<Record<TabelaHistorico, ReadonlyArray<readonly [campo: string, rotulo: string]>>> = {
  historico_funcional: [
    ['data_inicio', 'Data de início'],
    ['data_fim', 'Data de fim'],
    ['tipo', 'Tipo de registro'],
    ['dias', 'Dias'],
    ['portaria', 'Portaria'],
    ['codigo_ocorrencia', 'Código da ocorrência'],
    ['descricao', 'Descrição'],
    ['aquisitivo_inicio', 'Início do período aquisitivo'],
    ['aquisitivo_fim', 'Fim do período aquisitivo'],
    ['situacao', 'Situação das férias'],
    ['terco_constitucional', 'Terço constitucional'],
    ['evento_setor', 'Setor'],
    ['evento_cargo', 'Cargo'],
    ['evento_referencia', 'Referência'],
    ['evento_jornada_semanal', 'Jornada semanal (horas)'],
    ['observacao', 'Observação'],
  ],
  historico_financeiro: [
    ['data_inicio', 'Data de início'],
    ['data_fim', 'Data de fim'],
    ['descricao', 'Descrição'],
    ['valor', 'Valor'],
    ['codigo', 'Código'],
    ['simbolo', 'Símbolo'],
    ['referencia', 'Referência'],
    ['vigencia_tabela', 'Vigência da tabela'],
    ['observacao', 'Observação'],
  ],
};

const SITUACOES_FERIAS: Readonly<Record<string, string>> = {
  GOZADAS: 'Gozadas',
  PARCIAL: 'Parcial',
  PROGRAMADA: 'Programada',
};
const SIM_NAO: Readonly<Record<string, string>> = { S: 'Sim', N: 'Não' };
const CAMPOS_DATA = new Set(['data_inicio', 'data_fim', 'aquisitivo_inicio', 'aquisitivo_fim', 'vigencia_tabela']);

/** Rótulo do tipo gravado; o código desconhecido aparece como veio (nada é inferido). */
export function rotuloTipo(tabela: TabelaHistorico, codigo: string): string {
  const lista = tabela === 'historico_funcional' ? TIPOS_FUNCIONAL : TIPOS_FINANCEIRO;
  return lista.find(([chave]) => chave === codigo)?.[1] ?? codigo;
}

/**
 * Valor monetário gravado (`numeric(15,2)` como texto, "1234.5") em reais, com milhar e duas casas, sem passar por
 * ponto flutuante: "R$ 1.234,50". Texto fora do formato aparece como veio.
 */
export function emReais(valor: string): string {
  const partes = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(valor.trim());
  if (!partes) return valor;
  const [, sinal, inteiro, centavos = ''] = partes;
  const milhar = inteiro.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sinal ? '-' : ''}R$ ${milhar},${centavos.padEnd(2, '0')}`;
}

/** Forma de exibição de um campo do histórico; vazio vira "—". */
export function valorExibicao(tabela: TabelaHistorico, campo: string, valor: string | null): string {
  if (valor === null || valor === '') return '—';
  if (campo === 'tipo') return rotuloTipo(tabela, valor);
  if (CAMPOS_DATA.has(campo)) return dataTabela(valor);
  if (tabela === 'historico_financeiro' && campo === 'valor') return emReais(valor);
  if (tabela === 'historico_funcional' && campo === 'situacao') return SITUACOES_FERIAS[valor] ?? valor;
  if (tabela === 'historico_funcional' && campo === 'terco_constitucional') return SIM_NAO[valor] ?? valor;
  return valor;
}

/** Colunas com algum valor nos registros da página (a data de início sempre fica, como primeira coluna). */
export function colunasComValor(
  tabela: TabelaHistorico,
  registros: ReadonlyArray<{ campos: Record<string, string | null> }>,
): ReadonlyArray<readonly [campo: string, rotulo: string]> {
  return COLUNAS[tabela].filter(
    ([campo]) =>
      campo === 'data_inicio' ||
      registros.some(
        (registro) =>
          registro.campos[campo] !== null && registro.campos[campo] !== undefined && registro.campos[campo] !== '',
      ),
  );
}
