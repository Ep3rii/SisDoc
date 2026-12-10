import { escapar } from '../html';
import { analisarTextoDof, type ParteTextoDof } from '../variaveis-dof';

export const MENSAGEM_VARIAVEL_INVALIDA = 'O snapshot contém variável indisponível ou malformada nos blocos ativos.';

/** Na prévia, acumula as variáveis ausentes (na ordem da primeira ocorrência) e a presença de malformadas. */
export type RegistroVariaveisPrevia = { ausentes: Set<string>; malformadas: boolean };

/** Sem registro (emissão), recusa a parte inválida em vez de gerar documento aparente; na prévia, sinaliza. */
function parteComVariavelDof(
  parte: ParteTextoDof,
  variaveis: ReadonlyMap<string, string>,
  registroPrevia: RegistroVariaveisPrevia | null,
): string {
  if (parte.tipo === 'texto') return escapar(parte.conteudo);
  if (parte.tipo === 'malformada') {
    if (!registroPrevia) throw new Error(MENSAGEM_VARIAVEL_INVALIDA);
    registroPrevia.malformadas = true;
    return `<mark>Expressão malformada: ${escapar(parte.conteudo)}</mark>`;
  }
  const valor = variaveis.get(parte.nome);
  if (valor?.trim()) return escapar(valor);
  if (!registroPrevia) throw new Error(MENSAGEM_VARIAVEL_INVALIDA);
  registroPrevia.ausentes.add(parte.nome);
  return `<mark>Variável não disponível: ${escapar(parte.nome)}</mark>`;
}

/** Substitui as variáveis do texto com escape HTML; registro nulo indica emissão. */
export function textoComVariaveisDof(
  texto: string,
  variaveis: ReadonlyMap<string, string>,
  registroPrevia: RegistroVariaveisPrevia | null,
): string {
  return analisarTextoDof(texto)
    .map((parte) => parteComVariavelDof(parte, variaveis, registroPrevia))
    .join('');
}
