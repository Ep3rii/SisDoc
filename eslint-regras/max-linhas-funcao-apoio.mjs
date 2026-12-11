// Q1 nos testes: o max-lines-per-function do ESLint não sabe que os callbacks de describe/it são
// blocos de organização, e por isso fica desligado em tests/**. Esta regra conta as linhas do
// mesmo jeito (sem linhas em branco e sem linhas só de comentário, com o método ou a propriedade
// incluídos na contagem) e isenta apenas o callback passado direto a uma função de organização
// do vitest. Funções de apoio, arrow functions atribuídas, métodos e callbacks de page.route, map
// etc. continuam sujeitos ao limite. Diferente da regra do ESLint, IIFEs também contam: código de
// apoio não pode escapar do limite por estar embrulhado numa chamada imediata.

const funcoesOrganizacao = new Set([
  'describe',
  'suite',
  'it',
  'test',
  'beforeAll',
  'afterAll',
  'beforeEach',
  'afterEach',
]);

// Modificadores encadeáveis do vitest: it.each(...)(...), describe.skip(...), test.concurrent.each`...`.
const modificadoresOrganizacao = new Set([
  'each',
  'for',
  'concurrent',
  'sequential',
  'skip',
  'only',
  'todo',
  'fails',
  'skipIf',
  'runIf',
]);

/** Desce pela cadeia de chamadas e acessos até o identificador que nomeia a função chamada. */
function raizDaChamada(callee) {
  let atual = callee;
  while (atual) {
    if (atual.type === 'Identifier') return atual.name;
    if (atual.type === 'CallExpression') atual = atual.callee;
    else if (atual.type === 'TaggedTemplateExpression') atual = atual.tag;
    else if (atual.type === 'MemberExpression' && ehModificador(atual.property)) atual = atual.object;
    else return null;
  }
  return null;
}

function ehModificador(propriedade) {
  return propriedade.type === 'Identifier' && modificadoresOrganizacao.has(propriedade.name);
}

function ehBlocoDeOrganizacao(funcao) {
  const pai = funcao.parent;
  if (!pai || pai.type !== 'CallExpression' || !pai.arguments.includes(funcao)) return false;
  return funcoesOrganizacao.has(raizDaChamada(pai.callee));
}

/** Como no ESLint: para método, getter e setter, a contagem começa na chave, não no "(". */
function noContado(funcao) {
  const pai = funcao.parent;
  if (!pai || pai.value !== funcao) return funcao;
  if (pai.type === 'MethodDefinition') return pai;
  if (pai.type === 'Property' && (pai.method || pai.kind === 'get' || pai.kind === 'set')) return pai;
  return funcao;
}

function nomeDaChave(chave) {
  if (!chave) return null;
  if (chave.type === 'Identifier' || chave.type === 'PrivateIdentifier') return chave.name;
  if (chave.type === 'Literal') return String(chave.value);
  return null;
}

/** Nome legível para a mensagem: declaração, variável, propriedade ou método que recebe a função. */
function nomeDaFuncao(funcao) {
  if (funcao.id) return funcao.id.name;
  const pai = funcao.parent;
  if (pai?.type === 'VariableDeclarator' && pai.id.type === 'Identifier') return pai.id.name;
  if (pai?.type === 'AssignmentExpression' && pai.left.type === 'Identifier') return pai.left.name;
  const chave = ['Property', 'MethodDefinition', 'PropertyDefinition'].includes(pai?.type)
    ? nomeDaChave(pai.key)
    : null;
  if (chave) return chave;
  if (pai?.type === 'CallExpression' && pai.callee !== funcao) return `callback de ${nomeDaChamada(pai.callee)}`;
  return 'função anônima';
}

function nomeDaChamada(callee) {
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type === 'MemberExpression') return nomeDaChave(callee.property) ?? 'chamada';
  return 'chamada';
}

/** Linhas ocupadas só por comentário (a mesma regra do ESLint: comentário ao lado de código não conta). */
function linhasSoDeComentario(codigo) {
  const linhas = new Set();
  for (const comentario of codigo.getAllComments()) {
    const antes = codigo.getTokenBefore(comentario, { includeComments: false });
    const depois = codigo.getTokenAfter(comentario, { includeComments: false });
    let inicio = comentario.loc.start.line;
    let fim = comentario.loc.end.line;
    if (antes && antes.loc.end.line === inicio) inicio++;
    if (depois && depois.loc.start.line === fim) fim--;
    for (let linha = inicio; linha <= fim; linha++) linhas.add(linha);
  }
  return linhas;
}

function contarLinhas(no, linhasCodigo, comentarios) {
  let total = 0;
  for (let linha = no.loc.start.line; linha <= no.loc.end.line; linha++) {
    if (comentarios.has(linha) || /^\s*$/u.test(linhasCodigo[linha - 1])) continue;
    total++;
  }
  return total;
}

/** @type {import('eslint').Rule.RuleModule} */
const regra = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Limita as linhas das funções de apoio dos testes, isentando os callbacks de describe/it/test e dos ganchos do vitest',
    },
    schema: [
      {
        type: 'object',
        properties: { max: { type: 'integer', minimum: 1 } },
        required: ['max'],
        additionalProperties: false,
      },
    ],
    messages: {
      excedido:
        "A função '{{nome}}' tem {{linhas}} linhas (sem brancos e comentários); o máximo nos testes é {{maximo}}.",
    },
  },
  create(context) {
    const maximo = context.options[0].max;
    const codigo = context.sourceCode;
    let comentarios = null;

    function conferir(funcao) {
      if (ehBlocoDeOrganizacao(funcao)) return;
      comentarios ??= linhasSoDeComentario(codigo);
      const no = noContado(funcao);
      const linhas = contarLinhas(no, codigo.lines, comentarios);
      if (linhas <= maximo) return;
      const inicio = no.loc.start;
      context.report({
        node: no,
        loc: { start: inicio, end: { line: inicio.line, column: codigo.lines[inicio.line - 1].length } },
        messageId: 'excedido',
        data: { nome: nomeDaFuncao(funcao), linhas, maximo },
      });
    }

    return {
      FunctionDeclaration: conferir,
      FunctionExpression: conferir,
      ArrowFunctionExpression: conferir,
    };
  },
};

export default regra;
