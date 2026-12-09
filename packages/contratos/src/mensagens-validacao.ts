// Mensagens de validação em português claro, reaproveitáveis por qualquer leitura de dado (carga por
// arquivo e pull, ficha, futuras planilhas). Duas regras:
// - as mensagens personalizadas dos contratos (ex.: "Informe o CPF com 11 dígitos, sem pontuação.") têm
//   prioridade: o Zod só consulta o mapa abaixo para os problemas sem mensagem própria;
// - nenhuma mensagem contém o valor recebido (LGPD): o mapa olha só o TIPO do problema e os limites
//   do contrato (tamanho, faixa, valores aceitos), nunca o conteúdo da entrada.
import { z } from 'zod';

const OBRIGATORIO = 'campo obrigatório não preenchido';
const NAO_ACEITO = 'valor não aceito';

/** Número com separador de milhar (1.234.567), sem depender do Intl do ambiente. */
function numeroLegivel(valor: number | bigint): string {
  const texto = String(valor);
  const [inteiro, decimal] = texto.replace(/^-/, '').split('.');
  const agrupado = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${texto.startsWith('-') ? '-' : ''}${agrupado}${decimal ? `,${decimal}` : ''}`;
}

const plural = (quantidade: number | bigint, singular: string, varios: string) =>
  Number(quantidade) === 1 ? singular : varios;

/** Valores aceitos de enum/literal: são constantes do contrato, não dado recebido. */
function valoresAceitos(valores: readonly unknown[]): string {
  return valores.map((valor) => (typeof valor === 'string' ? valor : String(valor))).join(', ');
}

function tipoErrado(esperado: string): string {
  if (esperado === 'string') return 'informe um texto';
  if (esperado === 'number' || esperado === 'bigint') return 'informe um número, só com algarismos';
  if (esperado === 'int') return 'informe um número inteiro, sem casas decimais';
  if (esperado === 'boolean') return 'informe verdadeiro ou falso';
  if (esperado === 'date') return 'informe uma data válida';
  if (esperado === 'array') return 'informe uma lista';
  return 'tipo de dado não aceito';
}

function formatoInvalido(formato: string): string {
  if (formato === 'email') return 'informe um e-mail válido';
  if (formato === 'date') return 'informe a data no formato AAAA-MM-DD';
  if (formato === 'time') return 'informe a hora no formato HH:MM';
  if (formato === 'datetime') return 'informe a data e a hora no formato AAAA-MM-DDTHH:MM';
  if (formato === 'url') return 'informe um endereço (URL) válido';
  return 'formato não aceito';
}

function acima(problema: { origin: string; maximum: number | bigint; inclusive?: boolean; exact?: boolean }): string {
  const limite = numeroLegivel(problema.maximum);
  if (problema.origin === 'string') {
    return problema.exact
      ? `deve ter exatamente ${limite} ${plural(problema.maximum, 'caractere', 'caracteres')}`
      : `tamanho máximo de ${limite} ${plural(problema.maximum, 'caractere', 'caracteres')}`;
  }
  if (problema.origin === 'array' || problema.origin === 'set') {
    return problema.exact
      ? `deve ter exatamente ${limite} ${plural(problema.maximum, 'item', 'itens')}`
      : `no máximo ${limite} ${plural(problema.maximum, 'item', 'itens')}`;
  }
  if (problema.origin === 'date')
    return problema.inclusive === false
      ? 'a data deve ser anterior ao limite permitido'
      : 'a data passa do limite permitido';
  return problema.inclusive === false ? `deve ser menor que ${limite}` : `deve ser no máximo ${limite}`;
}

function abaixo(problema: { origin: string; minimum: number | bigint; inclusive?: boolean; exact?: boolean }): string {
  const limite = numeroLegivel(problema.minimum);
  if (problema.origin === 'string') {
    if (problema.exact) return `deve ter exatamente ${limite} ${plural(problema.minimum, 'caractere', 'caracteres')}`;
    // Texto aparado com mínimo 1 = vazio ou só espaços.
    return Number(problema.minimum) <= 1
      ? OBRIGATORIO
      : `tamanho mínimo de ${limite} ${plural(problema.minimum, 'caractere', 'caracteres')}`;
  }
  if (problema.origin === 'array' || problema.origin === 'set') {
    return problema.exact
      ? `deve ter exatamente ${limite} ${plural(problema.minimum, 'item', 'itens')}`
      : `no mínimo ${limite} ${plural(problema.minimum, 'item', 'itens')}`;
  }
  if (problema.origin === 'date')
    return problema.inclusive === false
      ? 'a data deve ser posterior ao limite permitido'
      : 'a data é anterior ao limite permitido';
  return problema.inclusive === false ? `deve ser maior que ${limite}` : `deve ser no mínimo ${limite}`;
}

/** Nomes de campos extras: só o nome (nunca o valor), encurtado. */
function camposExtras(chaves: readonly string[]): string {
  const nomes = chaves
    .slice(0, 5)
    .map((chave) => chave.slice(0, 40))
    .join(', ');
  const resto = chaves.length > 5 ? ` e mais ${chaves.length - 5}` : '';
  return `${plural(chaves.length, 'campo não reconhecido', 'campos não reconhecidos')}: ${nomes}${resto}`;
}

/**
 * Mapa de erros do Zod em português. Passe em `schema.safeParse(valor, { error: mapaErrosValidacao })`.
 * Só é usado para os problemas sem mensagem própria no contrato; nunca inclui o valor recebido.
 */
export const mapaErrosValidacao: z.core.$ZodErrorMap = (problema) => {
  switch (problema.code) {
    case 'invalid_type': {
      const recebido = (problema as { received?: unknown }).received;
      if ((problema.input === null || problema.input === undefined) && recebido === undefined) return OBRIGATORIO;
      return tipoErrado(problema.expected);
    }
    case 'too_big':
      return acima(problema);
    case 'too_small':
      return abaixo(problema);
    case 'invalid_format':
      return formatoInvalido(problema.format);
    case 'not_multiple_of':
      return `deve ser múltiplo de ${numeroLegivel(problema.divisor)}`;
    case 'unrecognized_keys':
      return camposExtras(problema.keys);
    case 'invalid_value':
      return `${NAO_ACEITO} (use um destes: ${valoresAceitos(problema.values)})`;
    default:
      return NAO_ACEITO;
  }
};

/** Primeira letra minúscula, salvo sigla (ex.: "CPF ..." continua "CPF ..."). */
function continuarFrase(mensagem: string): string {
  const texto = mensagem.trim().replace(/[.;:\s]+$/, '');
  return /^\p{Lu}(\p{Ll}|\s)/u.test(texto) ? texto[0].toLowerCase() + texto.slice(1) : texto;
}

function iniciarFrase(mensagem: string): string {
  const texto = mensagem.trim().replace(/[.;:\s]+$/, '');
  return texto ? texto[0].toUpperCase() + texto.slice(1) : texto;
}

/**
 * Descreve os problemas de uma validação numa frase por campo ("Rótulo: mensagem."), na ordem dos
 * campos e só o primeiro problema de cada campo, cabendo em `limite` caracteres (o que não couber é
 * contado no fim). `rotulo` converte o nome técnico do campo no rótulo legível.
 */
export function descreverProblemas(
  problemas: readonly z.core.$ZodIssue[],
  rotulo: (campo: string) => string,
  limite = 500,
): string {
  const vistos = new Set<string>();
  const frases: string[] = [];
  for (const problema of problemas) {
    const campo = problema.path.map(String).join('.');
    if (vistos.has(campo)) continue;
    vistos.add(campo);
    const mensagem = problema.message || NAO_ACEITO;
    frases.push(campo ? `${rotulo(campo)}: ${continuarFrase(mensagem)}.` : `${iniciarFrase(mensagem)}.`);
  }
  if (!frases.length) return 'Linha inválida.';
  let texto = '';
  for (let indice = 0; indice < frases.length; indice += 1) {
    const candidato = texto ? `${texto} ${frases[indice]}` : frases[indice];
    const restantes = frases.length - indice - 1;
    const sufixo = restantes ? ` (e mais ${restantes} ${plural(restantes, 'problema', 'problemas')} nesta linha).` : '';
    if (candidato.length + sufixo.length > limite) {
      const omitidos = frases.length - indice;
      const aviso = `(e mais ${omitidos} ${plural(omitidos, 'problema', 'problemas')} nesta linha).`;
      return texto
        ? `${texto} ${aviso}`.slice(0, limite)
        : `${frases[indice].slice(0, Math.max(0, limite - aviso.length - 2))}… ${aviso}`.slice(0, limite);
    }
    texto = candidato;
  }
  return texto;
}
