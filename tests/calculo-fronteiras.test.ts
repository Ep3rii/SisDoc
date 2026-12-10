import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  calcular,
  calcularIncorporacao,
  diasEntre,
  diasInclusivos,
  distribuirAfastamento,
  linhasDeclaracaoDof,
  localizarVinculo,
  nivelDof,
  REGRAS_PLANILHA,
  textoPeriodos,
  textoTempo,
  type TotaisCalculo,
} from '../packages/calculo/dist/index.js';
import { casoVinculos, entradaSimples, ordemDeclaracao } from './apoio/casos-calculo.js';

describe('fronteiras e segurança do cálculo', () => {
  it('disponibiliza o pacote para o processo Node do servidor', () => {
    const require = createRequire(import.meta.url);
    const pacote: typeof import('../packages/calculo/dist/index.js') = require('@sisdoc/calculo');
    expect(pacote.converterDias(1311, pacote.REGRAS_PLANILHA)).toEqual({ anos: 3, meses: 7, dias: 6 });
  });

  it('não reinicia acumuladores nem aplica valores anuais a intervalo parcial sem confirmação', () => {
    const entrada = entradaSimples('2024-01-01', '2024-01-02');
    entrada.posse = '2020-01-01';
    expect(calcular(entrada)).toMatchObject({ sucesso: false, erros: [{ codigo: 'acumulado_anterior_necessario' }] });
    entrada.periodos[0].acumuladoAnterior = { ts: 729, pf: 180, origem: 'Histórico sintético conferido' };
    entrada.periodos[0].anos[0].ts = 1;
    entrada.periodos[0].anos[0].pf = 1;
    expect(calcular(entrada)).toMatchObject({ sucesso: false, erros: [{ codigo: 'ano_parcial_nao_confirmado' }] });
    entrada.periodos[0].anos[0].abrangencia = 'intervalo_declarado';
    const resultado = calcular(entrada);
    expect(resultado).toMatchObject({
      sucesso: true,
      totais: { diasBrutos: 2, contribuicaoMunicipio: 2, efetivoExercicio: 1 },
      periodos: [{ excessoTs: 0, excessoPf: 1 }],
    });
  });

  it('recusa acumulados anteriores maiores que o tempo decorrido desde a posse', () => {
    const entrada = entradaSimples('2024-01-01', '2024-12-31');
    entrada.posse = '2023-01-01';
    entrada.periodos[0].acumuladoAnterior = { ts: 365, pf: 1, origem: 'Histórico sintético' };
    expect(calcular(entrada)).toMatchObject({ sucesso: false, erros: [{ codigo: 'acumulado_inconsistente' }] });
  });

  it('retorna aviso e erro para afastamentos impossíveis, sem produzir resultado negativo', () => {
    const entrada = entradaSimples('2024-01-01', '2024-12-31');
    entrada.periodos[0].anos[0].ts = 366;
    entrada.periodos[0].anos[0].faltas = 1;
    expect(calcular(entrada)).toMatchObject({
      sucesso: false,
      avisos: expect.arrayContaining([expect.objectContaining({ codigo: 'deducoes_excedem_dias', ano: 2024 })]),
      erros: [{ codigo: 'afastamentos_excedem_dias' }],
    });
  });

  it('respeita os parâmetros versionados e não aceita uma marca de aprovação arbitrária', () => {
    const entrada = entradaSimples('2024-01-01', '2024-12-31');
    entrada.periodos[0].anos[0].ts = 2;
    entrada.periodos[0].anos[0].pf = 2;
    entrada.regras = { ...REGRAS_PLANILHA, limiteTs: 1, limitePf: 1, pfEntraNaSoma: false };
    expect(calcular(entrada)).toMatchObject({
      sucesso: true,
      totais: { diasBrutos: 366, contribuicaoMunicipio: 366, efetivoExercicio: 365 },
      periodos: [{ excessoTs: 1, excessoPf: 0 }],
    });
    expect(calcular({ ...entrada, regras: { ...entrada.regras, classificacao: 'aprovada' } })).toMatchObject({
      sucesso: false,
      erros: [{ codigo: 'entrada_invalida' }],
    });
  });

  it('aceita um único dia inclusivo, rejeita datas futuras e detecta estouro numérico', () => {
    const entrada = entradaSimples('2024-02-29', '2024-02-29');
    expect(calcular(entrada)).toMatchObject({ sucesso: true, totais: { diasBrutos: 1 } });
    expect(calcular({ ...entrada, dataReferencia: '2024-02-28' })).toMatchObject({
      sucesso: false,
      erros: [{ codigo: 'datas_invalidas' }],
    });
    entrada.periodos[0].anos[0].pb = Number.MAX_SAFE_INTEGER;
    entrada.periodos[0].anos[0].abrangencia = 'intervalo_declarado';
    expect(calcular(entrada)).toMatchObject({ sucesso: false, erros: [{ codigo: 'limite_numerico' }] });
  });

  it('conta corretamente os séculos não bissextos e os limites das datas suportadas', () => {
    expect(diasInclusivos('1899-12-31', '1900-03-01')).toBe(61);
    expect(diasInclusivos('1999-12-31', '2000-03-01')).toBe(62);
    expect(diasInclusivos('0001-01-01', '9999-12-31')).toBe(3652059);
    expect(() => diasEntre('2024-01-02', '2024-01-01')).toThrow('data final');
  });

  it('calcula incorporações somente com convenção e origem explícitas', () => {
    const intervalo = { inicio: '2024-01-01', fim: '2024-01-31' };
    expect(
      calcularIncorporacao({ forma: 'intervalo', tipo: 'PB', intervalo, convencao: 'exclusivo', origem: 'Sintética' }),
    ).toEqual({ dias: 30, origem: 'Sintética', convencao: 'exclusivo' });
    expect(
      calcularIncorporacao({ forma: 'intervalo', tipo: 'PB', intervalo, convencao: 'inclusivo', origem: 'Sintética' }),
    ).toEqual({ dias: 31, origem: 'Sintética', convencao: 'inclusivo' });
    expect(() => calcularIncorporacao({ forma: 'intervalo', tipo: 'PB', intervalo, origem: 'Sintética' })).toThrow();
    const entrada = entradaSimples('2024-01-01', '2024-12-31');
    expect(calcular(entrada)).toMatchObject({ sucesso: true, totais: { totalContribuicao: 366, pb: 0 } });
  });

  it.each(['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const)(
    'calcula incorporações anuais provisórias de %s sem alterar efetivo exercício',
    (tipo) => {
      const entrada = entradaSimples('2024-01-01', '2024-12-31');
      const resultado = calcular({
        ...entrada,
        tipo,
        periodos: [
          { ...entrada.periodos[0], anos: [{ ...entrada.periodos[0].anos[0], pb: 10, pv: 20, licencaPremio: 30 }] },
        ],
      });
      expect(resultado).toMatchObject({
        sucesso: true,
        totais: {
          contribuicaoMunicipio: 366,
          efetivoExercicio: 366,
          totalContribuicao: 426,
          pb: 10,
          pv: 20,
          licencaPremio: 30,
        },
        periodos: [{ totais: { totalContribuicao: 426 }, linhas: [{ pb: 10, pv: 20, licencaPremio: 30 }] }],
      });
      expect(resultado.avisos).toContainEqual(
        expect.objectContaining({
          codigo: 'incorporacao_dtc_provisoria',
          periodo: 1,
          ano: 2024,
        }),
      );
    },
  );

  it('distribui intervalos exatos por ano sem ratear totais anuais', () => {
    expect(
      distribuirAfastamento({
        forma: 'intervalo',
        tipo: 'licenca_ts',
        intervalo: { inicio: '2020-12-30', fim: '2021-01-02' },
      }),
    ).toEqual([
      {
        ano: 2020,
        tipo: 'licenca_ts',
        inicio: '2020-12-30',
        fim: '2020-12-31',
        dias: 2,
        abrangencia: 'intervalo_declarado',
      },
      {
        ano: 2021,
        tipo: 'licenca_ts',
        inicio: '2021-01-01',
        fim: '2021-01-02',
        dias: 2,
        abrangencia: 'intervalo_declarado',
      },
    ]);
    expect(distribuirAfastamento({ forma: 'anual', tipo: 'falta', ano: 2020, dias: 3 })).toEqual([
      { ano: 2020, tipo: 'falta', dias: 3, abrangencia: 'ano_civil' },
    ]);
  });

  it('preserva pontuação, pluralização e avisos de referência', () => {
    expect(textoPeriodos([])).toBe('');
    expect(textoTempo(0, REGRAS_PLANILHA)).toBe('');
    expect(textoTempo(1, REGRAS_PLANILHA)).toBe('1 dias, que correspondem a 01 dia.');
    expect(textoTempo(30, REGRAS_PLANILHA)).toBe('30 dias, que correspondem a 01 mês');
    expect(textoTempo(365, REGRAS_PLANILHA)).toBe('365 dias, que correspondem a 01 ano');
    expect(textoTempo(395, REGRAS_PLANILHA)).toBe('395 dias, que correspondem a 01 ano e 01 mês');
    expect(nivelDof('PNS-D')).toEqual({ nivel: 'PNS', avisos: [] });
    expect(nivelDof('DAI1')).toEqual({ nivel: '', avisos: [] });
    expect(nivelDof('UNICA')).toEqual({ nivel: '', avisos: ['Referência sem hífen; confira o nível.'] });
    const zero: TotaisCalculo = {
      diasBrutos: 0,
      contribuicaoMunicipio: 0,
      efetivoExercicio: 0,
      totalContribuicao: 10,
      pb: 10,
      pv: 0,
      licencaPremio: 0,
    };
    expect(ordemDeclaracao(linhasDeclaracaoDof(zero, REGRAS_PLANILHA))).toEqual(['pb_pv']);
  });

  it('recusa históricos incompletos, ciclos e matrículas ambíguas', () => {
    const base = casoVinculos.vinculos;
    const atual = base[1];
    expect(localizarVinculo({ matricula: atual.matricula, vinculos: [atual] })).toMatchObject({
      sucesso: false,
      codigo: 'historico_inconsistente',
    });
    expect(
      localizarVinculo({
        matricula: atual.matricula,
        vinculos: [{ ...base[0], matriculaAnteriorId: atual.id }, atual],
      }),
    ).toMatchObject({ sucesso: false, codigo: 'historico_inconsistente' });
    expect(
      localizarVinculo({
        matricula: atual.matricula,
        vinculos: [...base, { ...atual, id: '00000000-0000-4000-8000-000000000003', sistemaOrigem: 'outra-origem' }],
      }),
    ).toMatchObject({ sucesso: false, codigo: 'matricula_ambigua' });
    expect(
      localizarVinculo({
        matricula: atual.matricula,
        sistemaOrigem: 'origem-sintetica',
        vinculos: [...base, { ...atual, id: '00000000-0000-4000-8000-000000000003', sistemaOrigem: 'outra-origem' }],
      }),
    ).toMatchObject({ sucesso: true, atual: { id: atual.id } });
    expect(
      localizarVinculo({
        matricula: atual.matricula,
        vinculos: [{ ...base[0], pessoaId: '00000000-0000-4000-8000-000000000011' }, atual],
      }),
    ).toMatchObject({ sucesso: false, codigo: 'historico_inconsistente' });
  });
});
