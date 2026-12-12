// Spec 003, fatia 1 (T008, parte estrutural; FR-022 a FR-032; contracts/depara-e-catalogo.md, seções 1 e 3): o
// catálogo versão 1 tem cada regra da fonte detalhada, com a etapa e o efeito dela. A cobertura "dispara / não
// dispara" de cada regra entra nas fatias 3 e 4.
import { CATALOGO_REGRAS, ERROS_INJETADOS } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { errosInjetadosDaFonte, regrasDaFonte } from './apoio/fonte-regras';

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
});
