// Etapa (a) da importação da base, ficha financeira (spec 003, T056; FR-023, FR-025): a função pura `avaliarLinha`
// em evento e lancamento_financeiro, com G9 (inclusive a vírgula fora dos padrões da G8, rejeitada como G9), N33
// (tipo_evento e tipo_folha), N34, N35 (ano do arquivo no contexto) e N36. Um caso que dispara e um que não,
// com o efeito do catálogo, o campo e o `rejeitada`. Sem banco; dados fictícios.
import { describe, expect, it } from 'vitest';
import { linhaValida } from './apoio/base18-linhas-validas';
import {
  avaliar,
  avaliarLinha,
  DATA_CORTE_TESTE,
  dispara,
  naoDispara,
  ocorrenciaDa,
  planilhaDoContrato,
  semRegra,
} from './apoio/regras-linha';

const lancamento = planilhaDoContrato('lancamento_financeiro');

describe('Etapa (a) da importação da base: ficha financeira', () => {
  it('as linhas válidas do evento e do lançamento passam sem ocorrência', () => {
    naoDispara('evento', {}, 'nenhuma');
    naoDispara('lancamento_financeiro', {}, 'nenhuma');
  });

  it('G9 dispara: código, mês ou quantidade não numéricos', () => {
    dispara('evento', { cod_evento: 'X1001' }, 'G9', 'cod_evento', 'rejeitada');
    dispara('lancamento_financeiro', { mes: 'MAR' }, 'G9', 'mes', 'rejeitada');
    dispara('lancamento_financeiro', { quantidade: 'DEZ' }, 'G9', 'quantidade', 'rejeitada');
  });

  it('G9 dispara: vírgula fora dos padrões 123,45 e 1.234,56 não é normalizada (G8 rejeitado como G9)', () => {
    for (const valor of ['1,234.56', '12,345', '1.23,45', '1234,567', '1.234.56,7.8', ',50']) {
      const ocorrencia = dispara('lancamento_financeiro', { valor }, 'G9', 'valor', 'rejeitada');
      expect(ocorrencia.valorOriginal, valor).toBe(valor);
      expect(ocorrenciaDa(avaliar('lancamento_financeiro', { valor }), 'G8'), valor).toBeUndefined();
    }
  });

  it('G9 não dispara: decimal com ponto, e vírgula nos padrões aceitos vira G8', () => {
    expect(naoDispara('lancamento_financeiro', { valor: '1234.56' }, 'G9').valores.valor).toBe('1234.56');
    expect(semRegra('lancamento_financeiro', { valor: '1.234,56' }, 'G9').valores.valor).toBe('1234.56');
    expect(semRegra('lancamento_financeiro', { quantidade: '2,5' }, 'G9').valores.quantidade).toBe('2.5');
  });

  it('G12 dispara e não dispara nos sim/não do evento', () => {
    dispara('evento', { base_inss: 'N' }, 'G12', 'base_inss', 'rejeitada');
    expect(naoDispara('evento', { base_inss: 'SIM' }, 'G12').valores.base_inss).toBe(true);
  });

  it('N33 dispara: tipo_evento e tipo_folha fora da lista do dicionário', () => {
    dispara('evento', { tipo_evento: 'BONUS' }, 'N33', 'tipo_evento', 'rejeitada');
    dispara('lancamento_financeiro', { tipo_folha: 'Rescisão' }, 'N33', 'tipo_folha', 'rejeitada');
  });

  it('N33 não dispara: outros valores da lista do dicionário', () => {
    naoDispara('evento', { tipo_evento: 'DESCONTO' }, 'N33');
    naoDispara('lancamento_financeiro', { tipo_folha: 'Segunda Parcela 13' }, 'N33');
    naoDispara('lancamento_financeiro', { tipo_folha: 'Férias' }, 'N33');
  });

  it('N34 dispara: mês fora de 1 a 12', () => {
    dispara('lancamento_financeiro', { mes: '13' }, 'N34', 'mes', 'rejeitada');
    expect(dispara('lancamento_financeiro', { mes: '0' }, 'N34', 'mes', 'rejeitada').valorOriginal).toBe('0');
  });

  it('N34 não dispara: meses 1 e 12', () => {
    naoDispara('lancamento_financeiro', { mes: '1' }, 'N34');
    naoDispara('lancamento_financeiro', { mes: '12' }, 'N34');
  });

  it('N35 dispara: ano da linha diferente do ano do arquivo', () => {
    expect(dispara('lancamento_financeiro', { ano: '2023' }, 'N35', 'ano', 'rejeitada').valorOriginal).toBe('2023');
    const avaliada = avaliarLinha(lancamento, linhaValida('lancamento_financeiro'), {
      dataCorte: DATA_CORTE_TESTE,
      ano: 2025,
    });
    expect(avaliada.rejeitada).toBe(true);
    expect(ocorrenciaDa(avaliada, 'N35')).toMatchObject({ campo: 'ano', tipo: 'rejeitada', valorOriginal: '2024' });
  });

  it('N35 não dispara: ano da linha igual ao do arquivo', () => {
    const avaliada = avaliarLinha(lancamento, linhaValida('lancamento_financeiro', { ano: '2025' }), {
      dataCorte: DATA_CORTE_TESTE,
      ano: 2025,
    });
    expect(avaliada.ocorrencias).toEqual([]);
    expect(avaliada.rejeitada).toBe(false);
  });

  it('N36 dispara: valor negativo, inclusive depois da normalização da vírgula (o sinal segue)', () => {
    dispara('lancamento_financeiro', { valor: '-0.01' }, 'N36', 'valor', 'rejeitada');
    const avaliada = avaliar('lancamento_financeiro', { valor: '-1.234,56' });
    expect(avaliada.rejeitada).toBe(true);
    expect(ocorrenciaDa(avaliada, 'G8')).toMatchObject({ tipo: 'normalizada', valorNovo: '-1234.56' });
    expect(ocorrenciaDa(avaliada, 'N36')).toMatchObject({
      campo: 'valor',
      tipo: 'rejeitada',
      valorOriginal: '-1234.56',
    });
  });

  it('N36 não dispara: valor zero e desconto positivo', () => {
    naoDispara('lancamento_financeiro', { valor: '0.00' }, 'N36');
    naoDispara('lancamento_financeiro', { valor: '150.10' }, 'N36');
  });
});
