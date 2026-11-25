// Migração para o modelo de dados alvo (spec 000-baseline): testes individuais ainda não
// adaptados ficam em tests/pendentes-baseline.json ("testes") e são pulados só enquanto
// estiverem na lista. Cada fase remove os que adaptou; no fim da Fase 8 a lista some.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';

type Pendentes = { suites: string[]; testes: string[] };

const arquivo = path.join(process.cwd(), 'tests', 'pendentes-baseline.json');
const pendentes: Pendentes = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, 'utf8')) as Pendentes : { suites: [], testes: [] };

/** Igual a `it`, mas pula o teste enquanto o nome estiver na lista de pendentes da migração. */
export const itBaseline: typeof it = ((nome: string, ...resto: unknown[]) =>
  (pendentes.testes.includes(nome) ? it.skip : it)(nome, ...(resto as [never]))) as typeof it;
