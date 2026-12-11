// Fatia 9 (T139; contracts/auditoria.md §3): códigos de auditoria gravados pelo código-fonte de apps/api/src, lidos por
// análise estática (API do compilador TypeScript), para provar que todo código tem frase em frases-auditoria.ts.
// Cobre as chamadas aos auxiliares que gravam auditoria e os INSERT diretos em seguranca.auditoria (também no
// esquema SQL). Uma expressão que a análise não consegue resolver a literais aparece em `naoResolvidos`, e o teste
// falha: quem criar uma forma nova de gravar auditoria precisa ensiná-la aqui.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** Auxiliares que recebem o código da ação; o número é a posição do argumento. */
const AUXILIARES: Readonly<Record<string, number>> = {
  auditarConsultaFuncional: 2,
  registrarEvento: 2,
  registrarAuditoria: 2,
  auditarDocumento: 1,
};
const INSERT = /INSERT INTO seguranca\.auditoria\s*\(([^)]*)\)\s*VALUES\s*\(/i;

function arquivos(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = path.join(pasta, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho);
    return /\.(ts|sql)$/.test(nome) && !nome.endsWith('.d.ts') ? [caminho] : [];
  });
}

/** Valores da lista VALUES (...) separados por vírgula no nível de cima (jsonb_build_object(...) conta como um). */
function valores(texto: string, inicio: number): string[] {
  const partes: string[] = [];
  let profundidade = 0;
  let atual = '';
  let aspas = false;
  for (let i = inicio; i < texto.length; i += 1) {
    const c = texto[i];
    if (c === "'") aspas = !aspas;
    if (!aspas && c === '(') profundidade += 1;
    if (!aspas && c === ')' && profundidade === 0) {
      partes.push(atual.trim());
      return partes;
    }
    if (!aspas && c === ')') profundidade -= 1;
    if (!aspas && c === ',' && profundidade === 0) {
      partes.push(atual.trim());
      atual = '';
      continue;
    }
    atual += c;
  }
  return partes;
}

/** Coluna `acao` de um INSERT em seguranca.auditoria: literal, parâmetro `$n` ou nada. */
function acaoDoInsert(texto: string): { literal?: string; parametro?: number } | null {
  const achado = INSERT.exec(texto);
  if (!achado) return null;
  const colunas = achado[1].split(',').map((coluna) => coluna.trim());
  const posicao = colunas.indexOf('acao');
  const lista = valores(texto, achado.index + achado[0].length);
  const valor = lista[posicao] ?? '';
  const literal = /^'([a-z_]+)'$/.exec(valor);
  if (literal) return { literal: literal[1] };
  const parametro = /^\$(\d+)$/.exec(valor);
  if (parametro) return { parametro: Number(parametro[1]) };
  return {};
}

/** Códigos dos INSERT em seguranca.auditoria de um arquivo SQL; o INSERT sem literal vai para `naoResolvidos`. */
function codigosDoSql(arquivo: string, texto: string, codigos: Set<string>, naoResolvidos: string[]): void {
  let resto = texto;
  for (let achado = INSERT.exec(resto); achado; achado = INSERT.exec(resto)) {
    const acao = acaoDoInsert(resto.slice(achado.index));
    if (acao?.literal) codigos.add(acao.literal);
    else naoResolvidos.push(`${path.basename(arquivo)}: INSERT sem código literal`);
    resto = resto.slice(achado.index + achado[0].length);
  }
}

type Coleta = { codigos: Set<string>; naoResolvidos: string[] };

/**
 * Tabelas de resolução: propriedades com literal (`prefixoAuditoria: 'x'`) e constantes com inicializador
 * resolvível; o parâmetro da função que envolve o uso vale pelo próprio tipo (`acao: 'login' | 'troca_senha'`).
 */
type Tabelas = { propriedades: Map<string, Set<string>>; variaveis: Map<string, ts.Expression[]> };

type Contexto = Coleta & Tabelas;

/** Lê os fontes: os SQL são analisados na hora; os TypeScript viram árvores para as passagens seguintes. */
function lerFontes(raiz: string, coleta: Coleta): ts.SourceFile[] {
  const arvores: ts.SourceFile[] = [];
  for (const arquivo of arquivos(path.join(raiz, 'apps', 'api', 'src'))) {
    const texto = readFileSync(arquivo, 'utf8');
    if (arquivo.endsWith('.sql')) {
      codigosDoSql(arquivo, texto, coleta.codigos, coleta.naoResolvidos);
      continue;
    }
    arvores.push(ts.createSourceFile(arquivo, texto, ts.ScriptTarget.Latest, true));
  }
  return arvores;
}

function montarTabelas(arvores: ts.SourceFile[]): Tabelas {
  const propriedades = new Map<string, Set<string>>();
  const variaveis = new Map<string, ts.Expression[]>();
  const anotar = <T>(mapa: Map<string, Set<T>>, nome: string, valor: T) =>
    mapa.set(nome, new Set([...(mapa.get(nome) ?? []), valor]));
  for (const arvore of arvores) {
    const visitar = (no: ts.Node): void => {
      if (ts.isPropertyAssignment(no) && ts.isIdentifier(no.name) && ts.isStringLiteralLike(no.initializer)) {
        anotar(propriedades, no.name.text, no.initializer.text);
      }
      if (ts.isVariableDeclaration(no) && ts.isIdentifier(no.name) && no.initializer) {
        variaveis.set(no.name.text, [...(variaveis.get(no.name.text) ?? []), no.initializer]);
      }
      ts.forEachChild(no, visitar);
    };
    visitar(arvore);
  }
  return { propriedades, variaveis };
}

/** Literais da união do tipo de um parâmetro (`'login' | 'troca_senha'`); vazio se o tipo não for só de literais. */
function uniaoDe(parametro: ts.ParameterDeclaration): string[] {
  if (!parametro.type) return [];
  const tipos = ts.isUnionTypeNode(parametro.type) ? parametro.type.types : [parametro.type];
  return tipos.every((tipo) => ts.isLiteralTypeNode(tipo) && ts.isStringLiteral(tipo.literal))
    ? tipos.map((tipo) => ((tipo as ts.LiteralTypeNode).literal as ts.StringLiteral).text)
    : [];
}

/** Função que envolve o nó; o parâmetro de um auxiliar é repassado pelos chamadores (já contados). */
function funcaoDe(no: ts.Node): ts.SignatureDeclaration | undefined {
  for (let atual = no.parent; atual; atual = atual.parent) {
    if (
      ts.isFunctionDeclaration(atual) ||
      ts.isMethodDeclaration(atual) ||
      ts.isArrowFunction(atual) ||
      ts.isFunctionExpression(atual)
    )
      return atual;
  }
  return undefined;
}

function nomeFuncao(funcao: ts.SignatureDeclaration | undefined): string | undefined {
  return funcao && 'name' in funcao && funcao.name && ts.isIdentifier(funcao.name) ? funcao.name.text : undefined;
}

function resolver(tabelas: Tabelas, expressao: ts.Expression, local: string, profundidade = 0): string[] | null {
  if (profundidade > 5) return null;
  if (ts.isStringLiteralLike(expressao)) return [expressao.text];
  if (ts.isParenthesizedExpression(expressao)) return resolver(tabelas, expressao.expression, local, profundidade + 1);
  if (ts.isConditionalExpression(expressao)) {
    const sim = resolver(tabelas, expressao.whenTrue, local, profundidade + 1);
    const nao = resolver(tabelas, expressao.whenFalse, local, profundidade + 1);
    return sim && nao ? [...sim, ...nao] : null;
  }
  if (ts.isTemplateExpression(expressao)) return resolverModelo(tabelas, expressao, local, profundidade);
  if (ts.isIdentifier(expressao)) return resolverIdentificador(tabelas, expressao, local, profundidade);
  return null;
}

/** Combinações de texto de um template literal; nulo se algum trecho não for resolvível. */
function resolverModelo(
  tabelas: Tabelas,
  expressao: ts.TemplateExpression,
  local: string,
  profundidade: number,
): string[] | null {
  let parciais = [expressao.head.text];
  for (const trecho of expressao.templateSpans) {
    const opcoes = resolver(tabelas, trecho.expression, local, profundidade + 1);
    if (!opcoes) return null;
    parciais = parciais.flatMap((parcial) => opcoes.map((opcao) => `${parcial}${opcao}${trecho.literal.text}`));
  }
  return parciais;
}

/** Parâmetro de uma função que envolve o uso: vale o tipo dele (união de literais); no auxiliar, os chamadores. */
function literaisDoParametro(expressao: ts.Identifier): string[] | null | undefined {
  const nome = expressao.text;
  for (let funcao = funcaoDe(expressao); funcao; funcao = funcaoDe(funcao)) {
    const parametro = funcao.parameters.find((item) => ts.isIdentifier(item.name) && item.name.text === nome);
    if (!parametro) continue;
    if (AUXILIARES[nomeFuncao(funcao) ?? ''] !== undefined) return [];
    const literais = uniaoDe(parametro);
    return literais.length ? literais : null;
  }
  return undefined;
}

function resolverIdentificador(
  tabelas: Tabelas,
  expressao: ts.Identifier,
  local: string,
  profundidade: number,
): string[] | null {
  const doParametro = literaisDoParametro(expressao);
  if (doParametro !== undefined) return doParametro;
  const nome = expressao.text;
  const achados = [...(tabelas.propriedades.get(nome) ?? [])];
  for (const inicial of tabelas.variaveis.get(nome) ?? []) {
    const valores = resolver(tabelas, inicial, local, profundidade + 1);
    if (valores) achados.push(...valores);
  }
  return achados.length ? achados : null;
}

function registrar(contexto: Contexto, expressao: ts.Expression, local: string): void {
  const valores = resolver(contexto, expressao, local);
  if (valores) valores.forEach((valor) => contexto.codigos.add(valor));
  else contexto.naoResolvidos.push(`${local}: ${expressao.getText()}`);
}

/** INSERT escrito no TypeScript: literal na coluna acao ou parâmetro `$n` resolvido na lista da chamada. */
function registrarInsert(contexto: Contexto, no: ts.Node, local: string): void {
  const acao = acaoDoInsert(no.getText());
  if (acao?.literal) {
    contexto.codigos.add(acao.literal);
    return;
  }
  if (acao?.parametro === undefined) {
    contexto.naoResolvidos.push(`${local}: INSERT sem coluna acao legível`);
    return;
  }
  const chamada = no.parent;
  const lista = ts.isCallExpression(chamada) ? chamada.arguments[1] : undefined;
  const valor = lista && ts.isArrayLiteralExpression(lista) ? lista.elements[acao.parametro - 1] : undefined;
  if (valor) registrar(contexto, valor, local);
  else contexto.naoResolvidos.push(`${local}: INSERT com parâmetro sem lista`);
}

/** Chamadas aos auxiliares e INSERT em seguranca.auditoria de uma árvore. */
function percorrerArvore(contexto: Contexto, raiz: string, arvore: ts.SourceFile): void {
  const arquivo = path.relative(raiz, arvore.fileName).replaceAll('\\', '/');
  const visitar = (no: ts.Node): void => {
    const local = () => `${arquivo}:${arvore.getLineAndCharacterOfPosition(no.getStart()).line + 1}`;
    if (ts.isCallExpression(no)) {
      const alvo = no.expression;
      const nome = ts.isIdentifier(alvo) ? alvo.text : ts.isPropertyAccessExpression(alvo) ? alvo.name.text : '';
      const posicao = AUXILIARES[nome];
      if (posicao !== undefined && no.arguments[posicao]) registrar(contexto, no.arguments[posicao], local());
    }
    if ((ts.isStringLiteralLike(no) || ts.isTemplateExpression(no)) && INSERT.test(no.getText())) {
      registrarInsert(contexto, no, local());
    }
    ts.forEachChild(no, visitar);
  };
  visitar(arvore);
}

export function codigosAuditoriaDoFonte(raiz: string): { codigos: Set<string>; naoResolvidos: string[] } {
  const coleta: Coleta = { codigos: new Set<string>(), naoResolvidos: [] };
  const arvores = lerFontes(raiz, coleta);
  const contexto: Contexto = { ...coleta, ...montarTabelas(arvores) };
  for (const arvore of arvores) percorrerArvore(contexto, raiz, arvore);
  return { codigos: coleta.codigos, naoResolvidos: coleta.naoResolvidos };
}
