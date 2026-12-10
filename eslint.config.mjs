// Política de qualidade de código do SisDOC (constituição, seção "Qualidade de código").
// As regras abaixo são a parte da política que uma ferramenta consegue verificar; o resto
// (nomes buscáveis, comentários de contexto, erros com contexto) é conferido na revisão do PR.
// Violações anteriores à política ficam em eslint-suppressions.json e saem dele à medida que
// o legado é refatorado em fatias; violação nova falha no CI.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const limiteLinhasArquivo = 300;
const limiteLinhasFuncao = 60;

// Nomes genéricos proibidos pela regra 3. "data" fica de fora de propósito: em português é
// "data" de calendário, e o domínio usa o termo o tempo todo (data_admissao, dataEmSaoPaulo).
const nomesGenericos = ['helper', 'helpers', 'util', 'utils', 'temp', 'tmp', 'handle', 'foo', 'bar', 'obj'];

export default defineConfig(
  {
    ignores: ['**/dist/**', '**/node_modules/**', 'referencias/**', 'Modelos e Documentação/**', '**/*.d.ts'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    rules: {
      'max-lines': ['error', { max: limiteLinhasArquivo, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: limiteLinhasFuncao, skipBlankLines: true, skipComments: true }],
      'max-depth': ['error', 2],
      'max-nested-callbacks': ['error', 3],
      'max-classes-per-file': ['error', 1],
      'no-else-return': ['error', { allowElseIf: false }],
      'no-lonely-if': 'error',
      'id-denylist': ['error', ...nomesGenericos],
      'no-console': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
    },
  },
  {
    // Só as duas regras clássicas de hooks; as regras do React Compiler ficam de fora (o projeto não o usa).
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' },
  },
  {
    // CLIs e scripts de operação conversam com o operador pelo terminal: console é a interface.
    files: ['**/*.cli.ts', 'scripts/**'],
    rules: { 'no-console': 'off' },
  },
  {
    // Q13: na API, log só pelo RegistroEventos (uma linha JSON com campos nomeados). Escrever direto
    // no terminal ou usar o Logger do Nest fica restrito aos arquivos que conversam com o operador.
    files: ['apps/api/src/**/*.ts'],
    ignores: [
      'apps/api/src/main.ts',
      'apps/api/src/**/*.cli.ts',
      'apps/api/src/setup/cli.ts',
      'apps/api/src/entrada-interativa.ts',
      'apps/api/src/saida-leitura.ts',
      'apps/api/src/infraestrutura/registro-eventos.ts',
    ],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'process', property: 'stdout', message: 'Registre eventos com RegistroEventos (Q13).' },
        { object: 'process', property: 'stderr', message: 'Registre eventos com RegistroEventos (Q13).' },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@nestjs/common',
              importNames: ['Logger', 'ConsoleLogger'],
              message: 'Registre eventos com RegistroEventos (Q13).',
            },
          ],
        },
      ],
    },
  },
  {
    // Nos testes, describe/it são blocos de organização, não funções de negócio. O ESLint não
    // distingue esses blocos das funções de apoio, então o limite por função fica desligado em
    // tests/** e só vale o limite por arquivo. As funções de apoio acima de 60 linhas são dívida
    // registrada em docs/QUALIDADE_CODIGO.md (seção 3).
    files: ['tests/**/*.{ts,tsx}'],
    rules: {
      'max-lines-per-function': 'off',
      'max-nested-callbacks': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
    },
  },
  {
    files: ['**/*.{cjs,js,mjs}'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        require: 'readonly',
        module: 'writable',
        process: 'readonly',
        console: 'readonly',
        __dirname: 'readonly',
        Buffer: 'readonly',
      },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  { files: ['**/*.mjs'], languageOptions: { sourceType: 'module' } },
  prettier,
);
