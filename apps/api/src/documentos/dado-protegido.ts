/**
 * Reconhece a falha de decifração ou autenticação de um dado protegido (texto fixo lançado pela proteção de
 * dados). Quem chama decide se trata também `SyntaxError`, o JSON decifrado que não pôde ser lido.
 */
export function dadoProtegidoInvalido(erro: unknown): boolean {
  return erro instanceof Error && erro.message === 'Dado protegido inválido ou corrompido.';
}
