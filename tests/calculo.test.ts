import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  calcular,
  converterDias,
  diasInclusivos,
  linhasDeclaracaoDof,
  localizarVinculo,
  REGRAS_PLANILHA,
  textoPeriodos,
  textoTempo,
  type LinhaAnual,
} from '../packages/calculo/dist/index.js';
import {
  casoVinculos,
  casosConversao,
  casosMotor,
  entradaCaso,
  entradaSimples,
  ordemDeclaracao,
} from './apoio/casos-calculo.js';

describe('casos dourados de cálculo', () => {
  it('inclui todos os códigos obrigatórios nos arquivos JSON', () => {
    const codigos = new Set([
      ...casosConversao.map((caso) => caso.codigo),
      ...casosMotor.map((caso) => caso.codigo.replace(/-[a-d]$/, '')),
      casoVinculos.codigo,
    ]);
    expect([...codigos].sort()).toEqual([
      'GT-01',
      'GT-02',
      'GT-03',
      'GT-04',
      'GT-05',
      'GT-06',
      'GT-07',
      'GT-08',
      'GT-09',
      'GT-10',
      'GT-11',
      'GT-REF',
    ]);
  });

  it.each(casosConversao)('$codigo converte e formata o tempo', (caso) => {
    expect(converterDias(caso.dias, REGRAS_PLANILHA)).toEqual(caso.esperado);
    expect(textoTempo(caso.dias, REGRAS_PLANILHA)).toBe(caso.texto);
  });

  it.each(casosMotor)('$codigo calcula os valores e condicionais esperados', (caso) => {
    const entrada = entradaCaso(caso);
    const resultado = calcular(entrada);
    if (!resultado.sucesso) throw new Error(JSON.stringify(resultado.erros));
    expect(calcular(entrada)).toEqual(resultado);
    expect(resultado.regras.classificacao).toBe('provisoria');
    expect(resultado.avisos.map((aviso) => aviso.codigo)).toContain('regra_provisoria');
    if (caso.esperado.totais) expect(resultado.totais).toMatchObject(caso.esperado.totais);
    if (caso.esperado.textoContribuicao) {
      expect(textoTempo(resultado.totais.contribuicaoMunicipio, resultado.regras)).toBe(
        caso.esperado.textoContribuicao,
      );
    }
    if (caso.esperado.textoPeriodos) expect(textoPeriodos(resultado.periodos)).toBe(caso.esperado.textoPeriodos);
    if (caso.esperado.quantidadeLinhas)
      expect(resultado.periodos[0].linhas).toHaveLength(caso.esperado.quantidadeLinhas);
    if (caso.esperado.inicioEfetivo) expect(resultado.periodos[0].inicioEfetivo).toBe(caso.esperado.inicioEfetivo);
    for (const aviso of caso.esperado.avisos ?? []) {
      expect(resultado.avisos.map((item) => item.codigo)).toContain(aviso);
    }
    for (const linha of caso.esperado.linhas ?? []) {
      const { periodo, ...esperado } = linha;
      const calculada = resultado.periodos
        .find((item) => item.ordem === periodo)
        ?.linhas.find((item) => item.ano === linha.ano);
      expect(calculada).toMatchObject(esperado);
    }
    for (const periodo of caso.esperado.periodos ?? []) {
      const calculado = resultado.periodos.find((item) => item.ordem === periodo.ordem);
      expect(calculado).toMatchObject({
        ordem: periodo.ordem,
        excessoTs: periodo.excessoTs,
        excessoPf: periodo.excessoPf,
        totais: { efetivoExercicio: periodo.efetivoExercicio },
        aplicacaoExcessos: 'total_periodo',
      });
    }
    const declaracao = linhasDeclaracaoDof(resultado.totais, resultado.regras);
    if (caso.esperado.declaracao) expect(declaracao).toEqual(caso.esperado.declaracao);
    if (caso.esperado.ordemDeclaracao) expect(ordemDeclaracao(declaracao)).toEqual(caso.esperado.ordemDeclaracao);
  });

  it('GT-08 rejeita matrícula inexistente e preserva a ligação anterior', () => {
    expect(localizarVinculo({ matricula: casoVinculos.matriculaInexistente, vinculos: casoVinculos.vinculos })).toEqual(
      { sucesso: false, codigo: 'matricula_incorreta', mensagem: 'Matrícula incorreta' },
    );
    const resultado = localizarVinculo({ matricula: casoVinculos.matriculaAtual, vinculos: casoVinculos.vinculos });
    if (!resultado.sucesso) throw new Error(resultado.mensagem);
    expect(resultado.historico.map((vinculo) => vinculo.id)).toEqual(
      casoVinculos.vinculos.map((vinculo) => vinculo.id),
    );
    expect(resultado.atual.matriculaAnteriorId).toBe(casoVinculos.vinculos[0].id);
  });
});

describe('propriedades com fast-check', () => {
  it('reconstrói os dias pela conversão comercial', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3652059 }), (dias) => {
        const convertido = converterDias(dias, REGRAS_PLANILHA);
        expect(convertido.anos * 365 + convertido.meses * 30 + convertido.dias).toBe(dias);
        expect(convertido.dias).toBeGreaterThanOrEqual(0);
        expect(convertido.dias).toBeLessThan(30);
      }),
      { numRuns: 1000 },
    );
  });

  it('soma todos os anos ao total inclusivo sem depender de fuso ou relógio', () => {
    const primeiroDia = Date.UTC(1900, 0, 1) / 86400000;
    const ultimoInicio = Date.UTC(2090, 0, 1) / 86400000;
    fc.assert(
      fc.property(
        fc.integer({ min: primeiroDia, max: ultimoInicio }),
        fc.integer({ min: 0, max: 3650 }),
        (dia, tamanho) => {
          const inicio = new Date(dia * 86400000).toISOString().slice(0, 10);
          const fim = new Date((dia + tamanho) * 86400000).toISOString().slice(0, 10);
          const resultado = calcular(entradaSimples(inicio, fim));
          if (!resultado.sucesso) throw new Error(JSON.stringify(resultado.erros));
          const soma = resultado.periodos
            .flatMap((periodo) => periodo.linhas)
            .reduce((total, linha) => total + linha.diasBrutos, 0);
          expect(diasInclusivos(inicio, fim)).toBe(tamanho + 1);
          expect(soma).toBe(tamanho + 1);
          expect(resultado.totais.diasBrutos).toBe(soma);
        },
      ),
      { numRuns: 500 },
    );
  });

  it('mantém contribuição maior ou igual ao exercício nos perfis DOF e IPAM', () => {
    const linha = fc.record({
      ts: fc.integer({ min: 0, max: 330 }),
      pf: fc.integer({ min: 0, max: 20 }),
      faltas: fc.integer({ min: 0, max: 3 }),
      ip: fc.integer({ min: 0, max: 3 }),
      outros: fc.integer({ min: 0, max: 3 }),
    });
    fc.assert(
      fc.property(fc.array(linha, { minLength: 4, maxLength: 4 }), (linhas) => {
        for (const tipo of ['DOF', 'DTC_IPAM'] as const) {
          const entrada = entradaSimples('2017-01-01', '2020-12-31');
          entrada.tipo = tipo;
          entrada.periodos[0].anos = entrada.periodos[0].anos.map((ano, indice) => ({ ...ano, ...linhas[indice] }));
          const resultado = calcular(entrada);
          if (!resultado.sucesso) throw new Error(JSON.stringify(resultado.erros));
          expect(resultado.totais.contribuicaoMunicipio).toBeGreaterThanOrEqual(resultado.totais.efetivoExercicio);
          const bruto = resultado.periodos[0].linhas.reduce(
            (soma: number, item: LinhaAnual) => soma + item.diasBrutos,
            0,
          );
          const diretas = linhas.reduce((soma, item) => soma + item.faltas + item.ip + item.outros, 0);
          const ts = linhas.reduce((soma, item) => soma + item.ts, 0);
          const pf = linhas.reduce((soma, item) => soma + item.pf, 0);
          expect(resultado.totais.contribuicaoMunicipio).toBe(bruto - diretas);
          expect(resultado.totais.efetivoExercicio).toBe(
            bruto - diretas - Math.max(0, ts - 730) - Math.max(0, pf - 180),
          );
        }
      }),
      { numRuns: 500 },
    );
  });
});
