// Spec 003, fatia 1 (T007; FR-008, FR-032; contracts/depara-e-catalogo.md, seção 2): mudou o conteúdo do de-para ou
// do catálogo, muda a versão. Este teste guarda o SHA-256 de cada versão publicada; nunca altere um resumo já
// registrado: conteúdo novo pede versão nova, com o resumo dela acrescentado aqui.
import { createHash } from 'node:crypto';
import { CONTEUDO_CATALOGO, DEPARA_BASE, serializarArtefato, VERSAO_CATALOGO, VERSAO_DEPARA } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';

const RESUMOS_PUBLICADOS: Record<'depara' | 'catalogo', Record<number, string>> = {
  depara: { 1: 'e83dc9fc24340072c210a8fa1d32daa0279b3297f79c2ba87de1254dcf6c55a8' },
  catalogo: { 1: '7866841c20e9bd754f0123319840b00360fd5d88378119af0eb7a7885f5b2a99' },
};

function resumo(conteudo: unknown): string {
  return createHash('sha256').update(serializarArtefato(conteudo), 'utf8').digest('hex');
}

/** Verdadeiro só quando o conteúdo é exatamente o publicado com aquela versão. */
function conteudoConfereComVersao(tipo: 'depara' | 'catalogo', versao: number, conteudo: unknown): boolean {
  return RESUMOS_PUBLICADOS[tipo][versao] === resumo(conteudo);
}

describe('versões do de-para e do catálogo (spec 003, fatia 1)', () => {
  it('o conteúdo atual é o publicado com VERSAO_DEPARA e VERSAO_CATALOGO', () => {
    expect([VERSAO_DEPARA, VERSAO_CATALOGO]).toEqual([1, 1]);
    expect(resumo(DEPARA_BASE)).toBe(RESUMOS_PUBLICADOS.depara[VERSAO_DEPARA]);
    expect(resumo(CONTEUDO_CATALOGO)).toBe(RESUMOS_PUBLICADOS.catalogo[VERSAO_CATALOGO]);
  });

  it('uma cópia alterada com a mesma versão não confere', () => {
    const depara = structuredClone(DEPARA_BASE) as typeof DEPARA_BASE;
    expect(conteudoConfereComVersao('depara', VERSAO_DEPARA, depara)).toBe(true);
    const alterado = depara.map((item, indice) =>
      indice === 0 ? { ...item, campos: item.campos.slice().reverse() } : item,
    );
    expect(conteudoConfereComVersao('depara', VERSAO_DEPARA, alterado)).toBe(false);

    const catalogo = structuredClone(CONTEUDO_CATALOGO);
    expect(conteudoConfereComVersao('catalogo', VERSAO_CATALOGO, catalogo)).toBe(true);
    const regras = catalogo.regras.map((regra) => (regra.codigo === 'G6' ? { ...regra, efeito: 'rejeita' } : regra));
    expect(conteudoConfereComVersao('catalogo', VERSAO_CATALOGO, { ...catalogo, regras })).toBe(false);
  });

  it('a serialização não depende da ordem das chaves', () => {
    expect(serializarArtefato({ b: 1, a: [{ d: 2, c: undefined, e: 3 }] })).toBe('{"a":[{"d":2,"e":3}],"b":1}');
  });
});
