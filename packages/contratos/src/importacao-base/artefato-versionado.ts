// Serialização estável do de-para e do catálogo (spec 003, FR-032; contracts/depara-e-catalogo.md, seção 2).
// O SHA-256 desta serialização identifica o conteúdo de uma versão: o teste de versões o guarda e a API o grava
// em importacao.versao_artefato na primeira conferência de cada versão. O resumo fica a cargo de quem chama,
// porque este pacote também roda no navegador.

function ordenarChaves(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(ordenarChaves);
  if (valor === null || typeof valor !== 'object') return valor;
  const entradas = Object.entries(valor as Record<string, unknown>).filter(([, item]) => item !== undefined);
  entradas.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(entradas.map(([chave, item]) => [chave, ordenarChaves(item)]));
}

/** JSON com as chaves dos objetos em ordem, sem campos indefinidos: o mesmo conteúdo dá sempre o mesmo texto. */
export function serializarArtefato(valor: unknown): string {
  return JSON.stringify(ordenarChaves(valor));
}
