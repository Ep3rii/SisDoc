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

export function codigosAuditoriaDoFonte(raiz: string): { codigos: Set<string>; naoResolvidos: string[] } {
  const codigos = new Set<string>();
  const naoResolvidos: string[] = [];
  const fontes = arquivos(path.join(raiz, 'apps', 'api', 'src'));
  const arvores: ts.SourceFile[] = [];
  for (const arquivo of fontes) {
    const texto = readFileSync(arquivo, 'utf8');
    if (arquivo.endsWith('.sql')) {
      codigosDoSql(arquivo, texto, codigos, naoResolvidos);
      continue;
    }
    arvores.push(ts.createSourceFile(arquivo, texto, ts.ScriptTarget.Latest, true));
  }

  // Tabelas de resolução: propriedades com literal (`prefixoAuditoria: 'x'`) e constantes com inicializador
  // resolvível; o parâmetro da função que envolve o uso vale pelo próprio tipo (`acao: 'login' | 'troca_senha'`).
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

  /** Literais da união do tipo de um parâmetro (`'login' | 'troca_senha'`); vazio se o tipo não for só de literais. */
  const uniaoDe = (parametro: ts.ParameterDeclaration): string[] => {
    if (!parametro.type) return [];
    const tipos = ts.isUnionTypeNode(parametro.type) ? parametro.type.types : [parametro.type];
    return tipos.every((tipo) => ts.isLiteralTypeNode(tipo) && ts.isStringLiteral(tipo.literal))
      ? tipos.map((tipo) => ((tipo as ts.LiteralTypeNode).literal as ts.StringLiteral).text)
      : [];
  };
  /** Função que envolve o nó; o parâmetro de um auxiliar é repassado pelos chamadores (já contados). */
  const funcaoDe = (no: ts.Node): ts.SignatureDeclaration | undefined => {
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
  };
  const nomeFuncao = (funcao: ts.SignatureDeclaration | undefined) =>
    funcao && 'name' in funcao && funcao.name && ts.isIdentifier(funcao.name) ? funcao.name.text : undefined;

  const resolver = (expressao: ts.Expression, local: string, profundidade = 0): string[] | null => {
    if (profundidade > 5) return null;
    if (ts.isStringLiteralLike(expressao)) return [expressao.text];
    if (ts.isParenthesizedExpression(expressao)) return resolver(expressao.expression, local, profundidade + 1);
    if (ts.isConditionalExpression(expressao)) {
      const sim = resolver(expressao.whenTrue, local, profundidade + 1);
      const nao = resolver(expressao.whenFalse, local, profundidade + 1);
      return sim && nao ? [...sim, ...nao] : null;
    }
    if (ts.isTemplateExpression(expressao)) return resolverModelo(expressao, local, profundidade);
    if (ts.isIdentifier(expressao)) return resolverIdentificador(expressao, local, profundidade);
    return null;
  };
  /** Combinações de texto de um template literal; nulo se algum trecho não for resolvível. */
  const resolverModelo = (expressao: ts.TemplateExpression, local: string, profundidade: number): string[] | null => {
    let parciais = [expressao.head.text];
    for (const trecho of expressao.templateSpans) {
      const opcoes = resolver(trecho.expression, local, profundidade + 1);
      if (!opcoes) return null;
      parciais = parciais.flatMap((parcial) => opcoes.map((opcao) => `${parcial}${opcao}${trecho.literal.text}`));
    }
    return parciais;
  };
  const resolverIdentificador = (expressao: ts.Identifier, local: string, profundidade: number): string[] | null => {
    const nome = expressao.text;
    // Parâmetro de uma função que envolve o uso: vale o tipo dele (união de literais); no auxiliar, os chamadores.
    for (let funcao = funcaoDe(expressao); funcao; funcao = funcaoDe(funcao)) {
      const parametro = funcao.parameters.find((item) => ts.isIdentifier(item.name) && item.name.text === nome);
      if (!parametro) continue;
      if (AUXILIARES[nomeFuncao(funcao) ?? ''] !== undefined) return [];
      const literais = uniaoDe(parametro);
      return literais.length ? literais : null;
    }
    const achados = [...(propriedades.get(nome) ?? [])];
    for (const inicial of variaveis.get(nome) ?? []) {
      const valores = resolver(inicial, local, profundidade + 1);
      if (valores) achados.push(...valores);
    }
    return achados.length ? achados : null;
  };
  const registrar = (expressao: ts.Expression, local: string) => {
    const valores = resolver(expressao, local);
    if (valores) valores.forEach((valor) => codigos.add(valor));
    else naoResolvidos.push(`${local}: ${expressao.getText()}`);
  };

  /** INSERT escrito no TypeScript: literal na coluna acao ou parâmetro `$n` resolvido na lista da chamada. */
  const registrarInsert = (no: ts.Node, local: string) => {
    const acao = acaoDoInsert(no.getText());
    if (acao?.literal) {
      codigos.add(acao.literal);
      return;
    }
    if (acao?.parametro === undefined) {
      naoResolvidos.push(`${local}: INSERT sem coluna acao legível`);
      return;
    }
    const chamada = no.parent;
    const lista = ts.isCallExpression(chamada) ? chamada.arguments[1] : undefined;
    const valor = lista && ts.isArrayLiteralExpression(lista) ? lista.elements[acao.parametro - 1] : undefined;
    if (valor) registrar(valor, local);
    else naoResolvidos.push(`${local}: INSERT com parâmetro sem lista`);
  };

  for (const arvore of arvores) {
    const arquivo = path.relative(raiz, arvore.fileName).replaceAll('\\', '/');
    const visitar = (no: ts.Node): void => {
      const local = () => `${arquivo}:${arvore.getLineAndCharacterOfPosition(no.getStart()).line + 1}`;
      if (ts.isCallExpression(no)) {
        const alvo = no.expression;
        const nome = ts.isIdentifier(alvo) ? alvo.text : ts.isPropertyAccessExpression(alvo) ? alvo.name.text : '';
        const posicao = AUXILIARES[nome];
        if (posicao !== undefined && no.arguments[posicao]) registrar(no.arguments[posicao], local());
      }
      if ((ts.isStringLiteralLike(no) || ts.isTemplateExpression(no)) && INSERT.test(no.getText())) {
        registrarInsert(no, local());
      }
      ts.forEachChild(no, visitar);
    };
    visitar(arvore);
  }
  return { codigos, naoResolvidos };
}
