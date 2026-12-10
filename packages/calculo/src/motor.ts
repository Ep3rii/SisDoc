import { calcularPeriodos } from './motor/periodo-calculado';
import { falhaCalculo } from './motor/somas';
import { entradaCalculoSchema, type ResultadoCalculo } from './motor/tipos-calculo';
import { avisosIniciais, ordenarPeriodos, validarIntervalos } from './motor/validacao-calculo';

// Reexporta só a API pública; os tipos internos do motor não entram no index do pacote.
export {
  entradaCalculoSchema,
  type AvisoCalculo,
  type EntradaCalculo,
  type ErroCalculo,
  type LinhaAnual,
  type PeriodoCalculado,
  type ResultadoCalculo,
  type TotaisCalculo,
} from './motor/tipos-calculo';

/**
 * Calcula contribuição e efetivo exercício com a mesma regra na API e no navegador.
 * Exige anos explícitos e confirmação de intervalo parcial, sem rateio automático.
 * Ajuste à posse e regras provisórias geram avisos; não constituem aprovação de emissão.
 */
export function calcular(entrada: unknown): ResultadoCalculo {
  const validacao = entradaCalculoSchema.safeParse(entrada);
  if (!validacao.success) {
    return {
      sucesso: false,
      avisos: [],
      erros: validacao.error.issues.map((item) => ({
        codigo: 'entrada_invalida',
        mensagem: 'Entrada de cálculo inválida; verifique o campo indicado.',
        caminho: item.path.map(String).join('.'),
      })),
    };
  }
  const dados = validacao.data;
  const avisos = avisosIniciais(dados);
  if (dados.tipo === 'DOF' && dados.periodos.length !== 1) {
    return falhaCalculo(avisos, 'quantidade_periodos', 'A DOF exige exatamente um período.');
  }
  const periodosOrdenados = ordenarPeriodos(dados.periodos);
  const falhaIntervalos = validarIntervalos(periodosOrdenados, dados.dataReferencia, avisos);
  if (falhaIntervalos) return falhaIntervalos;
  try {
    return calcularPeriodos(dados, periodosOrdenados, avisos);
  } catch (falha) {
    if (falha instanceof RangeError) {
      return falhaCalculo(avisos, 'limite_numerico', 'Os valores excedem a precisão numérica permitida.');
    }
    throw falha;
  }
}
