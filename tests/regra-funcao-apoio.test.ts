// Regra local sisdoc/max-linhas-funcao-apoio (Q1 nos testes): limite por função para o código de
// apoio, com os callbacks de describe/it/test e dos ganchos do vitest isentos.
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, it } from 'vitest';
import regra from '../eslint-regras/max-linhas-funcao-apoio.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const maximo = 3;
const opcoes = [{ max: maximo }];
const testador = new RuleTester({ languageOptions: { parser: tseslint.parser, sourceType: 'module' } });

/** Corpo de função com a quantidade pedida de linhas de código. */
function corpo(linhas: number): string {
  return Array.from({ length: linhas }, (_, indice) => `  const valor${indice} = ${indice};`).join('\n');
}

const longo = corpo(maximo);

testador.run('sisdoc/max-linhas-funcao-apoio', regra, {
  valid: [
    { code: `function curta() {\n  return 1;\n}`, options: opcoes },
    {
      code: `function comBrancosEComentarios() {\n\n  // explica o porquê\n  return 1;\n\n}`,
      options: opcoes,
    },
    { code: `describe('bloco', () => {\n${longo}\n});`, options: opcoes },
    { code: `it('caso', async () => {\n${longo}\n});`, options: opcoes },
    { code: `test.concurrent('caso', function () {\n${longo}\n});`, options: opcoes },
    { code: `beforeAll(async () => {\n${longo}\n});`, options: opcoes },
    { code: `afterEach(() => {\n${longo}\n});`, options: opcoes },
    { code: `it.each([1, 2])('caso %s', (numero) => {\n${longo}\n});`, options: opcoes },
    { code: "describe.skip.each`\n  a\n  ${1}\n`('bloco', () => {\n" + longo + '\n});', options: opcoes },
    { code: `it.skipIf(true)('caso', () => {\n${longo}\n});`, options: opcoes },
  ],
  invalid: [
    {
      code: `function apoioLongo() {\n${longo}\n}`,
      options: opcoes,
      errors: [{ messageId: 'excedido', data: { nome: 'apoioLongo', linhas: 5, maximo } }],
    },
    {
      code: `const montarCenario = async () => {\n${longo}\n};`,
      options: opcoes,
      errors: [{ messageId: 'excedido', data: { nome: 'montarCenario', linhas: 5, maximo } }],
    },
    {
      code: `class Pagina {\n  abrir() {\n${longo}\n  }\n}`,
      options: opcoes,
      errors: [{ messageId: 'excedido', data: { nome: 'abrir', linhas: 5, maximo } }],
    },
    {
      code: `it('caso', async () => {\n  await page.route('**', async (rota) => {\n${longo}\n  });\n});`,
      options: opcoes,
      errors: [{ messageId: 'excedido', data: { nome: 'callback de route', linhas: 5, maximo } }],
    },
    {
      code: `describe('bloco', () => {\n  const preparar = () => {\n${longo}\n  };\n});`,
      options: opcoes,
      errors: [{ messageId: 'excedido', data: { nome: 'preparar', linhas: 5, maximo } }],
    },
    {
      code: `(() => {\n${longo}\n})();`,
      options: opcoes,
      errors: [{ messageId: 'excedido', data: { nome: 'função anônima', linhas: 5, maximo } }],
    },
  ],
});
