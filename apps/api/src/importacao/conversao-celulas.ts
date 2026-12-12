// Conversão das células lidas dos arquivos do pacote para os valores do layout de carga (datas e
// horas do Excel, valores com 2 casas, inteiros). Nada além do formato é corrigido.
import { COLUNAS_NUCLEO, type TipoFisico } from './tabelas-nucleo';

/** Colunas lógicas de um tipo, tiradas do mapeamento do núcleo: uma coluna nova já entra na conversão. */
function colunasDoTipo(tipo: TipoFisico): Set<string> {
  return new Set(
    Object.values(COLUNAS_NUCLEO)
      .flat()
      .filter((coluna) => coluna.tipo === tipo)
      .map((coluna) => coluna.logica),
  );
}

const COLUNAS_DATA = colunasDoTipo('data');
const COLUNAS_HORA = colunasDoTipo('hora');
// seq e id identificam a linha e ficam fora de COLUNAS_NUCLEO.
const COLUNAS_INTEIRO = new Set([...colunasDoTipo('inteiro'), 'seq', 'id']);
const COLUNAS_VALOR = colunasDoTipo('valor');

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
