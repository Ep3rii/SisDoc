// Spec 003, fatia 1 (T008, parte estrutural; FR-022 a FR-032; contracts/depara-e-catalogo.md, seções 1 e 3): o
// catálogo versão 1 tem cada regra da fonte detalhada, com a etapa e o efeito dela. Fatia 3 (T063): toda regra
// ativa das etapas pacote, (a), (b), (c) e as X3 a X6 da (f) têm um caso "<código> dispara" e um "<código> não
// dispara" nos tests/importacao-base-*.test.ts; as etapas (d), (e), X1, X2 e N37 entram nas fatias 4 e 8.
// Só lê o catálogo e os arquivos de teste; sem banco.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CATALOGO_REGRAS, ERROS_INJETADOS } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { errosInjetadosDaFonte, regrasDaFonte } from './apoio/fonte-regras';

/** Regras cobertas até a fatia 3: as etapas inteiras e, da (f), só as da correspondência. */
const ETAPAS_COBERTAS: ReadonlySet<string> = new Set(['pacote', 'a', 'b', 'c']);
const REGRAS_F_COBERTAS: ReadonlySet<string> = new Set(['X3', 'X4', 'X5', 'X6']);
const CASOS_EXIGIDOS = ['dispara', 'não dispara'] as const;

/** Título literal de it/test (não conta it.skip nem it.todo); o título pode vir na linha seguinte. */
const TITULO_DE_CASO = /\b(?:it|test)(?:\.concurrent)?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*?)\1/g;
const CODIGO_NO_TITULO = /(?<!\w)([A-Z]\d+[a-z]?) (não dispara|dispara)\b/g;

function titulosDosTestes(): string[] {
  const pasta = path.join(process.cwd(), 'tests');
  const arquivos = readdirSync(pasta).filter((nome) => /^importacao-base-.+\.test\.ts$/.test(nome));
  return arquivos.flatMap((nome) =>
    [...readFileSync(path.join(pasta, nome), 'utf8').matchAll(TITULO_DE_CASO)].map((achado) => achado[2]),
  );
}

/** Para cada código, os casos ("dispara", "não dispara") que aparecem nos títulos. */
function casosPorCodigo(titulos: readonly string[]): Map<string, Set<string>> {
  const casos = new Map<string, Set<string>>();
  for (const titulo of titulos)
    for (const [, codigo, caso] of titulo.matchAll(CODIGO_NO_TITULO))
      casos.set(codigo, (casos.get(codigo) ?? new Set<string>()).add(caso));
  return casos;
}

describe('catálogo de regras versão 1 (spec 003, fatia 1)', () => {
  it('tem exatamente as regras da fonte detalhada, com códigos únicos', () => {
    const codigos = CATALOGO_REGRAS.map((regra) => regra.codigo);
    expect(new Set(codigos).size).toBe(codigos.length);
    const fonte = regrasDaFonte();
    expect(new Set(fonte.map((regra) => regra.codigo)).size).toBe(fonte.length);
    expect([...codigos].sort()).toEqual(fonte.map((regra) => regra.codigo).sort());
    expect(codigos).toHaveLength(116);
  });

  it('cada regra tem a etapa e o efeito da fonte detalhada', () => {
    const fonte = new Map(regrasDaFonte().map((regra) => [regra.codigo, regra]));
    const diferentes = CATALOGO_REGRAS.filter((regra) => {
      const daFonte = fonte.get(regra.codigo);
      return daFonte?.etapa !== regra.etapa || daFonte.efeito !== regra.efeito;
    }).map((regra) => `${regra.codigo}: ${regra.etapa}/${regra.efeito} ≠ ${JSON.stringify(fonte.get(regra.codigo))}`);
    expect(diferentes).toEqual([]);
  });

  it('cada regra tem planilhas, campo, condição e "O que fazer"', () => {
    const incompletas = CATALOGO_REGRAS.filter(
      (regra) =>
        regra.planilhas.length === 0 || !regra.campo.trim() || !regra.condicao.trim() || !regra.oQueFazer.trim(),
    ).map((regra) => regra.codigo);
    expect(incompletas).toEqual([]);
  });

  it('R6 e R7 são propostas (P7), N37 é condicionada (FR-031) e as demais estão ativas', () => {
    const porSituacao = (situacao: string) =>
      CATALOGO_REGRAS.filter((regra) => regra.situacao === situacao)
        .map((regra) => regra.codigo)
        .sort();
    expect(porSituacao('proposta')).toEqual(['R6', 'R7']);
    expect(porSituacao('condicionada')).toEqual(['N37']);
    expect(porSituacao('ativa')).toHaveLength(CATALOGO_REGRAS.length - 3);
  });

  it('não há regra do art. 39 (P12) nem da DIV-17 (P7)', () => {
    const textos = CATALOGO_REGRAS.map((regra) => `${regra.condicao} ${regra.oQueFazer}`).join('\n');
    expect(textos).not.toMatch(/art\. 39|DIV-17/);
  });

  it('o quadro "tipo de erro injetado → regra" é o da fonte detalhada e aponta regras do catálogo', () => {
    const codigos = new Set(CATALOGO_REGRAS.map((regra) => regra.codigo));
    const fonte = errosInjetadosDaFonte();
    expect(fonte.size).toBe(36);
    const doCatalogo = new Map(ERROS_INJETADOS.map((erro) => [erro.tipo, [...erro.regras]]));
    const esperado = new Map([...fonte].map(([tipo, regras]) => [tipo, regras.filter((regra) => codigos.has(regra))]));
    expect(doCatalogo).toEqual(esperado);
    expect(ERROS_INJETADOS.flatMap((erro) => erro.regras).filter((regra) => !codigos.has(regra))).toEqual([]);
  });

  it('cada tipo de erro injetado aponta ao menos uma regra ativa existente no catálogo', () => {
    const ativas = new Set(CATALOGO_REGRAS.filter((regra) => regra.situacao === 'ativa').map((regra) => regra.codigo));
    const semRegra = ERROS_INJETADOS.filter(
      (erro) => erro.regras.length === 0 || erro.regras.some((regra) => !ativas.has(regra)),
    ).map((erro) => `${erro.tipo}: ${erro.regras.join(', ')}`);
    expect(semRegra).toEqual([]);
  });

  it('cobertura: cada regra ativa da fatia 3 tem um caso "dispara" e um "não dispara" nos testes da base', () => {
    const casos = casosPorCodigo(titulosDosTestes());
    const exigidas = CATALOGO_REGRAS.filter(
      (regra) =>
        regra.situacao === 'ativa' && (ETAPAS_COBERTAS.has(regra.etapa) || REGRAS_F_COBERTAS.has(regra.codigo)),
    );
    expect(exigidas.length).toBeGreaterThan(60);
    const faltando = exigidas.flatMap((regra) =>
      CASOS_EXIGIDOS.filter((caso) => !casos.get(regra.codigo)?.has(caso)).map((caso) => `${regra.codigo} ${caso}`),
    );
    expect(faltando).toEqual([]);
  });
});
