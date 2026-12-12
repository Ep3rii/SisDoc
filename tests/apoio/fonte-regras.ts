// Lê as regras da fonte detalhada (docs/DADOS_E_IMPORTACAO.md, "Regras do pacote" e "Cruzamento interno"): código,
// etapa e efeito de cada uma, e o quadro "tipo de erro injetado → regra". Referência do teste do catálogo (T008).
import { readFileSync } from 'node:fs';
import path from 'node:path';

export type RegraDaFonte = { codigo: string; etapa: string; efeito: string };

const ARQUIVO = path.join(process.cwd(), 'docs', 'DADOS_E_IMPORTACAO.md');
const CODIGO = /^[PGKNCRX]\d+[a-z]?$/;

function texto(): string {
  return readFileSync(ARQUIVO, 'utf8').replace(/\r\n/g, '\n');
}

function celulas(linha: string): string[] {
  return linha
    .split(/(?<!\\)\|/)
    .slice(1, -1)
    .map((parte) => parte.trim());
}

function efeitoDoTexto(texto: string): string {
  const efeito = ['Normaliza', 'Rejeita', 'Aviso'].find((inicio) => texto.startsWith(inicio));
  if (!efeito) throw new Error(`Efeito desconhecido na fonte detalhada: ${texto}`);
  return efeito.toLowerCase();
}

/** Efeito da linha pela última coluna do cabeçalho: "Efeito" (lê a célula), "Base limpa" (aviso) ou só "Condição". */
function efeitoDaLinha(cabecalho: string[], linha: string[]): string {
  const ultima = cabecalho[cabecalho.length - 1];
  if (ultima === 'Efeito') return efeitoDoTexto(linha[linha.length - 1]);
  if (ultima === 'Base limpa') return 'aviso';
  return 'recusa';
}

function etapaDaLinha(linha: string): string | null {
  if (linha.startsWith('**Regras do pacote**')) return 'pacote';
  return /^#### \(([a-f])\)/.exec(linha)?.[1] ?? null;
}

/** Regras das tabelas da fonte detalhada, na ordem em que aparecem. */
export function regrasDaFonte(): RegraDaFonte[] {
  const conteudo = texto();
  const inicio = conteudo.indexOf('**Regras do pacote**');
  const secao = conteudo.slice(inicio, conteudo.indexOf('### Relatório da validação', inicio));
  const regras: RegraDaFonte[] = [];
  let etapa = '';
  let cabecalho: string[] = [];
  for (const linha of secao.split('\n')) {
    etapa = etapaDaLinha(linha) ?? etapa;
    if (linha.startsWith('| # |')) cabecalho = celulas(linha);
    const partes = linha.startsWith('| ') ? celulas(linha) : [];
    if (partes.length && CODIGO.test(partes[0]))
      regras.push({ codigo: partes[0], etapa, efeito: efeitoDaLinha(cabecalho, partes) });
  }
  return regras;
}

/** Quadro do critério de aceite: tipo de erro injetado e os códigos de regra citados na célula. */
export function errosInjetadosDaFonte(): Map<string, string[]> {
  const conteudo = texto();
  const secao = conteudo.slice(conteudo.indexOf('| Tipo de erro injetado |'));
  const quadro = new Map<string, string[]>();
  for (const linha of secao.split('\n')) {
    if (!linha.startsWith('| ')) break;
    const partes = celulas(linha);
    const pares = [0, 2].filter((indice) => /^[A-Z_0-9]+$/.test(partes[indice] ?? ''));
    for (const indice of pares) quadro.set(partes[indice], partes[indice + 1].match(/[PGKNCRX]\d+[a-z]?/g) ?? []);
  }
  return quadro;
}
