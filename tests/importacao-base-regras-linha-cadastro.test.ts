// Etapa (a) da importação da base, pessoa e vínculo (spec 003, T056; FR-016, FR-023, FR-025, FR-026): a função
// pura `avaliarLinha` com as regras G3, G5, G5a, G7, G9, G12, G13 e N1 a N14 (um caso que dispara e um que não,
// com o efeito do catálogo, o campo e o `rejeitada`), opcional e condicional vazios. Sem banco; dados fictícios.
import { CAMPOS_G5A, PLANILHAS_BASE } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { PIS_VALIDO } from './apoio/base18-linhas-validas';
import {
  avaliar,
  avaliarLinha,
  contextoDe,
  dispara,
  naoDispara,
  ocorrenciaDa,
  planilhaDoContrato,
} from './apoio/regras-linha';

const repetido = (tamanho: number): string => 'A'.repeat(tamanho);
const regrasDe = (alteracoes: Record<string, string>, nome: 'pessoa' | 'vinculo' = 'vinculo'): string[] =>
  avaliar(nome, alteracoes).ocorrencias.map((ocorrencia) => ocorrencia.regra);
const PIS_DV_ERRADO = `${PIS_VALIDO.slice(0, 10)}${(Number(PIS_VALIDO[10]) + 1) % 10}`;

describe('Etapa (a) da importação da base: pessoa e vínculo', () => {
  it('a linha válida de cada planilha tem as colunas do dicionário e passa sem ocorrência', () => {
    for (const planilha of PLANILHAS_BASE) {
      const nomes = planilha.campos.map((campo) => campo.nome).sort();
      const avaliada = avaliar(planilha.nome);
      expect(avaliada.ocorrencias, planilha.nome).toEqual([]);
      expect(avaliada.rejeitada, planilha.nome).toBe(false);
      expect(Object.keys(avaliada.valores).sort(), planilha.nome).toEqual(nomes);
    }
  });

  it('valores canônicos: inteiro como texto, data aaaa-mm-dd, sim/não booleano, texto aparado e vazio nulo', () => {
    const { valores } = avaliar('vinculo', { readaptado: 'SIM' });
    expect(valores).toMatchObject({
      numfunc: '10001',
      data_admissao: '2010-03-15',
      demitido: false,
      readaptado: true,
      nivel: 'NIVEL I',
      data_demissao: null,
      cod_cargo_comissionado: null,
    });
  });

  it('G3 dispara: linha com número de campos diferente do cabeçalho', () => {
    const avaliada = avaliarLinha(planilhaDoContrato('pessoa'), null, contextoDe('pessoa'));
    expect(avaliada.rejeitada).toBe(true);
    expect(avaliada.ocorrencias).toHaveLength(1);
    expect(avaliada.ocorrencias[0]).toMatchObject({ regra: 'G3', campo: 'linha', tipo: 'rejeitada' });
  });

  it('G3 não dispara: linha com todos os campos', () => {
    naoDispara('pessoa', {}, 'G3');
  });

  it('G5 dispara: obrigatório vazio ou só com espaços, de texto, data e sim/não', () => {
    dispara('vinculo', { matricula: '' }, 'G5', 'matricula', 'rejeitada');
    dispara('vinculo', { data_admissao: '' }, 'G5', 'data_admissao', 'rejeitada');
    dispara('vinculo', { demitido: '' }, 'G5', 'demitido', 'rejeitada');
    dispara('pessoa', { nome: '   ' }, 'G5', 'nome', 'rejeitada');
    expect(ocorrenciaDa(avaliar('pessoa', { nome: '' }), 'G5a')).toBeUndefined();
  });

  it('G5 não dispara: obrigatório preenchido', () => {
    naoDispara('vinculo', { matricula: '1000009' }, 'G5');
  });

  it('G5a dispara: cada campo da pessoa da lista G5a vazio rejeita com G5a, não G5', () => {
    for (const campo of CAMPOS_G5A) {
      dispara('pessoa', { [campo]: '' }, 'G5a', campo, 'rejeitada');
      expect(ocorrenciaDa(avaliar('pessoa', { [campo]: '' }), 'G5'), campo).toBeUndefined();
    }
  });

  it('G5a não dispara: campos da lista G5a preenchidos', () => {
    naoDispara('pessoa', { nome_mae: 'OUTRA MAE FICTICIA', endereco_bairro: 'OUTRO BAIRRO' }, 'G5a');
  });

  it('opcional vazio passa: todos os opcionais da pessoa e do vínculo vazios', () => {
    for (const nome of ['pessoa', 'vinculo'] as const) {
      const opcionais = planilhaDoContrato(nome).campos.filter((campo) => campo.obrigatorio === 'nao');
      naoDispara(nome, Object.fromEntries(opcionais.map((campo) => [campo.nome, ''])), 'G5');
    }
  });

  it('opcional preenchido com valor ilegível rejeita: data (G7), inteiro (G9), sim/não (G12), texto (G13)', () => {
    dispara('pessoa', { rg_data_emissao: '2000-13-01' }, 'G7', 'rg_data_emissao', 'rejeitada');
    dispara('vinculo', { numfunc: '10O01' }, 'G9', 'numfunc', 'rejeitada');
    dispara('vinculo', { readaptado: 'TALVEZ' }, 'G12', 'readaptado', 'rejeitada');
    dispara('pessoa', { nome_social: repetido(121) }, 'G13', 'nome_social', 'rejeitada');
  });

  it('entre os obrigatórios condicionais, só N7, N10 e N31 rejeitam o vazio', () => {
    const condicionais = PLANILHAS_BASE.flatMap((planilha) =>
      planilha.campos
        .filter((campo) => campo.obrigatorio === 'condicional')
        .map((campo) => [planilha.nome, campo.nome] as const),
    );
    const rejeitados = condicionais.filter(([nome, campo]) => avaliar(nome, { [campo]: '' }).rejeitada);
    expect(rejeitados.map(([nome, campo]) => `${nome}.${campo}`).sort()).toEqual([
      'progressao.data_efeito_financeiro',
      'promocao.data_efeito_financeiro',
    ]);
    expect(regrasDe({ demitido: 'SIM', data_demissao: '' })).toEqual(['N7']);
    expect(regrasDe({ comissionado: 'SIM', cod_cargo_comissionado: '' })).toEqual(['N10']);
    expect(avaliar('progressao', { data_efeito_financeiro: '' }).ocorrencias.map((item) => item.regra)).toEqual([
      'N31',
    ]);
  });

  it('regras N não rodam quando uma regra G ou K rejeitou a linha', () => {
    expect(regrasDe({ data_admissao: '2010-02-30', horas_semanais: '35' })).toEqual(['G7']);
    expect(regrasDe({ cpf: '11111111111', sexo: 'X' }, 'pessoa')).toEqual(['K3']);
  });

  it('G7 dispara: formato inválido ou data impossível, nos dois formatos', () => {
    for (const valor of ['2010-02-30', '30/02/2020', '2010-13-01', '00/01/2010', '15-03-2010', 'MARCO 2010'])
      expect(dispara('vinculo', { data_admissao: valor }, 'G7', 'data_admissao', 'rejeitada').valorOriginal).toBe(
        valor,
      );
  });

  it('G7 não dispara: data aaaa-mm-dd válida, inclusive 29/02 de ano bissexto', () => {
    expect(naoDispara('vinculo', { data_admissao: '2012-02-29' }, 'G7').valores.data_admissao).toBe('2012-02-29');
  });

  it('G9 dispara: inteiro ou decimal não numérico', () => {
    dispara('vinculo', { cod_unidade: '11A' }, 'G9', 'cod_unidade', 'rejeitada');
    dispara('vinculo', { valor_salario: 'MIL' }, 'G9', 'valor_salario', 'rejeitada');
  });

  it('G9 não dispara: inteiro com zeros à esquerda fora do cod_pessoa do vínculo passa como inteiro', () => {
    expect(naoDispara('vinculo', { cod_unidade: '007' }, 'G9').valores.cod_unidade).toBe('7');
  });

  it('G12 dispara: sim/não fora de SIM e NÃO', () => {
    for (const valor of ['S', 'NAO', 'sim']) dispara('vinculo', { demitido: valor }, 'G12', 'demitido', 'rejeitada');
  });

  it('G12 não dispara: SIM e NÃO', () => {
    expect(naoDispara('vinculo', { readaptado: 'NÃO' }, 'G12').valores.readaptado).toBe(false);
    expect(naoDispara('vinculo', { readaptado: 'SIM' }, 'G12').valores.readaptado).toBe(true);
  });

  it('G13 dispara: texto maior que o tamanho da coluna', () => {
    dispara('pessoa', { nome: repetido(121) }, 'G13', 'nome', 'rejeitada');
    dispara('vinculo', { nivel: repetido(21) }, 'G13', 'nivel', 'rejeitada');
    dispara('vinculo', { referencia: repetido(21) }, 'G13', 'referencia', 'rejeitada');
    dispara('vinculo', { situacao_atual: repetido(31) }, 'G13', 'situacao_atual', 'rejeitada');
  });

  it('G13 não dispara: no limite, e nivel e referencia de 20 e situacao_atual de 30 entram sem corte', () => {
    naoDispara('pessoa', { nome: repetido(120) }, 'G13');
    const alteracoes = { nivel: repetido(20), referencia: repetido(20), situacao_atual: repetido(30) };
    expect(naoDispara('vinculo', alteracoes, 'G13').valores).toMatchObject(alteracoes);
  });

  it('N1 dispara: nascimento depois da data de corte', () => {
    dispara('pessoa', { data_nascimento: '2026-01-01' }, 'N1', 'data_nascimento', 'rejeitada');
  });

  it('N1 não dispara: nascimento na data de corte', () => {
    naoDispara('pessoa', { data_nascimento: '2025-12-31' }, 'N1');
  });

  it('N2 dispara: UF fora das 27, no campo da UF errada', () => {
    dispara('pessoa', { uf_nascimento: 'XX' }, 'N2', 'uf_nascimento', 'rejeitada');
    dispara('pessoa', { rg_uf: 'BR' }, 'N2', 'rg_uf', 'rejeitada');
    dispara('pessoa', { ctps_uf: 'ZZ' }, 'N2', 'ctps_uf', 'rejeitada');
    dispara('pessoa', { endereco_uf: 'EX' }, 'N2', 'endereco_uf', 'rejeitada');
  });

  it('N2 não dispara: UFs válidas nos quatro campos', () => {
    naoDispara('pessoa', { uf_nascimento: 'DF', rg_uf: 'TO', ctps_uf: 'AC', endereco_uf: 'RS' }, 'N2');
  });

  it('N3 dispara: CEP sem 8 dígitos só avisa e não é completado', () => {
    const ocorrencia = dispara('pessoa', { endereco_cep: '1001000' }, 'N3', 'endereco_cep', 'aviso');
    expect(ocorrencia.valorOriginal).toBe('1001000');
    expect(avaliar('pessoa', { endereco_cep: '1001000' }).valores.endereco_cep).toBe('1001000');
  });

  it('N3 não dispara: CEP com 8 dígitos', () => {
    naoDispara('pessoa', { endereco_cep: '70040010' }, 'N3');
  });

  it('N4 dispara: PIS/PASEP com dígito verificador inválido só avisa', () => {
    dispara('pessoa', { pis_pasep: PIS_DV_ERRADO }, 'N4', 'pis_pasep', 'aviso');
  });

  it('N4 não dispara: PIS/PASEP com dígito verificador válido', () => {
    naoDispara('pessoa', { pis_pasep: PIS_VALIDO }, 'N4');
  });

  it('N5 dispara: sexo fora de F e M', () => {
    dispara('pessoa', { sexo: 'X' }, 'N5', 'sexo', 'rejeitada');
  });

  it('N5 não dispara: sexo M', () => {
    naoDispara('pessoa', { sexo: 'M' }, 'N5');
  });

  it('N6 dispara: demissão antes da admissão', () => {
    dispara('vinculo', { demitido: 'SIM', data_demissao: '2010-03-14' }, 'N6', 'data_demissao', 'rejeitada');
  });

  it('N6 não dispara: demissão no dia da admissão', () => {
    naoDispara('vinculo', { demitido: 'SIM', data_demissao: '2010-03-15' }, 'N6');
  });

  it('N7 dispara: demitido = SIM sem data de demissão', () => {
    const ocorrencia = dispara('vinculo', { demitido: 'SIM', data_demissao: '' }, 'N7', 'data_demissao', 'rejeitada');
    expect(ocorrencia.valorOriginal).toBeNull();
  });

  it('N7 não dispara: demitido = SIM com data de demissão', () => {
    naoDispara('vinculo', { demitido: 'SIM', data_demissao: '2015-06-30' }, 'N7');
  });

  it('N8 dispara: demitido = NÃO com data de demissão só avisa', () => {
    dispara('vinculo', { demitido: 'NÃO', data_demissao: '2015-06-30' }, 'N8', 'data_demissao', 'aviso');
  });

  it('N8 não dispara: demitido = NÃO sem data de demissão', () => {
    naoDispara('vinculo', { demitido: 'NÃO', data_demissao: '' }, 'N8');
  });

  it('N9 dispara: demissão depois da data de corte só avisa', () => {
    dispara('vinculo', { demitido: 'SIM', data_demissao: '2026-01-10' }, 'N9', 'data_demissao', 'aviso');
  });

  it('N9 não dispara: demissão na data de corte', () => {
    naoDispara('vinculo', { demitido: 'SIM', data_demissao: '2025-12-31' }, 'N9');
  });

  it('N10 dispara: comissionado = SIM sem cargo em comissão', () => {
    const alteracoes = { comissionado: 'SIM', cod_cargo_comissionado: '' };
    dispara('vinculo', alteracoes, 'N10', 'cod_cargo_comissionado', 'rejeitada');
  });

  it('N10 não dispara: comissionado = SIM com cargo em comissão', () => {
    naoDispara('vinculo', { comissionado: 'SIM', cod_cargo_comissionado: '201' }, 'N10');
  });

  it('N11 dispara: letra_padrao do vínculo fora de A a J', () => {
    expect(dispara('vinculo', { letra_padrao: 'K' }, 'N11', 'letra_padrao', 'rejeitada').valorOriginal).toBe('K');
  });

  it('N11 não dispara: letra_padrao J no vínculo', () => {
    naoDispara('vinculo', { letra_padrao: 'J' }, 'N11');
  });

  it('N12 dispara: horas_semanais fora de 20, 30 e 40', () => {
    expect(dispara('vinculo', { horas_semanais: '35' }, 'N12', 'horas_semanais', 'rejeitada').valorOriginal).toBe('35');
  });

  it('N12 não dispara: 20 e 30 horas semanais', () => {
    naoDispara('vinculo', { horas_semanais: '20' }, 'N12');
    naoDispara('vinculo', { horas_semanais: '30' }, 'N12');
  });

  it('N13 dispara: salário negativo', () => {
    dispara('vinculo', { valor_salario: '-0.01' }, 'N13', 'valor_salario', 'rejeitada');
  });

  it('N13 não dispara: salário positivo', () => {
    naoDispara('vinculo', { valor_salario: '0.01' }, 'N13');
  });

  it('N14 dispara: salário zero só avisa', () => {
    dispara('vinculo', { valor_salario: '0.00' }, 'N14', 'valor_salario', 'aviso');
    dispara('vinculo', { valor_salario: '0' }, 'N14', 'valor_salario', 'aviso');
  });

  it('N14 não dispara: salário maior que zero', () => {
    naoDispara('vinculo', { valor_salario: '1500.75' }, 'N14');
  });
});
