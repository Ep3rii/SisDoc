// Lê o dicionário das 18 planilhas da base (docs/DADOS_SISDOC.md, seção 5): nome, tipo e obrigatoriedade de cada
// campo, na ordem do documento. É a referência do teste do de-para (spec 003, T006).
import { readFileSync } from 'node:fs';
import path from 'node:path';

export type CampoDicionario = { nome: string; tipo: string; obrigatorio: string };

const ARQUIVO = path.join(process.cwd(), 'docs', 'DADOS_SISDOC.md');

/** Tipo da planilha (`campos.ts` do contrato) a partir do texto da coluna "Tipo" do dicionário. */
function tipoDoDicionario(texto: string): string {
  if (texto.startsWith('texto longo')) return 'texto_longo';
  if (texto.startsWith('texto')) return 'texto';
  if (texto.startsWith('inteiro')) return 'inteiro';
  if (texto.startsWith('decimal')) return 'decimal';
  if (texto === 'data') return 'data';
  if (texto === 'sim/não') return 'sim_nao';
  throw new Error(`Tipo desconhecido no dicionário da base: ${texto}`);
}

function obrigatoriedadeDoDicionario(texto: string): string {
  if (texto === 'Sim') return 'sim';
  if (texto === 'Não') return 'nao';
  if (texto.startsWith('Condicional')) return 'condicional';
  throw new Error(`Obrigatoriedade desconhecida no dicionário da base: ${texto}`);
}

/** Células de uma linha de tabela Markdown; `\|` dentro da célula não separa. */
function celulas(linha: string): string[] {
  return linha
    .split(/(?<!\\)\|/)
    .slice(1, -1)
    .map((parte) => parte.trim());
}

/** Campos de cada planilha, na ordem da seção 5. */
export function camposDoDicionarioBase(): Map<string, CampoDicionario[]> {
  const texto = readFileSync(ARQUIVO, 'utf8').replace(/\r\n/g, '\n');
  const secao = texto.slice(texto.indexOf('## 5. Dicionário da base'), texto.indexOf('## 6. Pendências'));
  const planilhas = new Map<string, CampoDicionario[]>();
  let atual: CampoDicionario[] | null = null;
  for (const linha of secao.split('\n')) {
    const cabecalho = /^#### `(\w+)`/.exec(linha);
    if (cabecalho) {
      atual = [];
      planilhas.set(cabecalho[1], atual);
      continue;
    }
    if (!atual || !linha.startsWith('| ') || /^\| (Campo|---)/.test(linha)) continue;
    const [nome, tipo, obrigatorio] = celulas(linha);
    atual.push({ nome, tipo: tipoDoDicionario(tipo), obrigatorio: obrigatoriedadeDoDicionario(obrigatorio) });
  }
  return planilhas;
}
