// Conversão das células lidas dos arquivos do pacote para os valores do layout de carga (datas e
// horas do Excel, valores com 2 casas, inteiros). Nada além do formato é corrigido.

const COLUNAS_DATA = new Set([
  'data_nascimento',
  'rg_data_expedicao',
  'data_nomeacao',
  'data_posse',
  'data_exercicio',
  'data_admissao',
  'data_desligamento',
  'data_inicio',
  'data_fim',
  'aquisitivo_inicio',
  'aquisitivo_fim',
  'vigencia_tabela',
]);
const COLUNAS_HORA = new Set(['horario_inicio', 'horario_fim']);
const COLUNAS_INTEIRO = new Set(['numero_vinculo', 'jornada_semanal', 'seq', 'id', 'dias', 'evento_jornada_semanal']);
const COLUNAS_VALOR = new Set(['valor']);

/** Data do arquivo: AAAA-MM-DD, ou número de série do Excel (célula de data em XLSX). */
function converterData(valor: string): string {
  if (/^\d{1,6}(\.0+)?$/.test(valor)) {
    const serie = Number.parseInt(valor, 10);
    // Excel conta dias desde 30/12/1899 (já incluído o falso 29/02/1900).
    const data = new Date(Date.UTC(1899, 11, 30) + serie * 86_400_000);
    return data.toISOString().slice(0, 10);
  }
  return valor;
}

/** Hora do arquivo: HH:MM, ou fração de dia do Excel (célula de hora em XLSX). */
function converterHora(valor: string): string {
  if (/^0?\.\d+$/.test(valor) || valor === '0') {
    const minutos = Math.round(Number(valor) * 24 * 60);
    return `${String(Math.floor(minutos / 60) % 24).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
  }
  return valor.length === 8 && /^\d{2}:\d{2}:00$/.test(valor) ? valor.slice(0, 5) : valor;
}

/** Valor monetário do arquivo: aceita célula numérica do XLSX (ex.: 1234.5) com no máximo 2 casas. */
function converterValor(valor: string): string {
  const numero = /^(\d+)(?:\.(\d{1,2}))?$/.exec(valor);
  if (!numero) return valor;
  return `${BigInt(numero[1]).toString()}.${(numero[2] ?? '').padEnd(2, '0')}`;
}

export function converterCelula(coluna: string, bruto: string | undefined): unknown {
  const valor = (bruto ?? '').trim();
  if (valor === '') return null;
  if (COLUNAS_DATA.has(coluna)) return converterData(valor);
  if (COLUNAS_HORA.has(coluna)) return converterHora(valor);
  if (COLUNAS_VALOR.has(coluna)) return converterValor(valor);
  if (COLUNAS_INTEIRO.has(coluna)) return /^-?\d+$/.test(valor) ? Number(valor) : valor;
  return valor;
}
