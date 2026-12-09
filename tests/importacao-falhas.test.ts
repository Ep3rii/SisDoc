// Leitura do pacote da importação única, sem banco (spec 000-baseline, contracts/layout-carga.md):
// formatos aceitos, conversões e recusas que derrubam o pacote inteiro.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { escreverXlsx } from '../apps/api/dist/importacao/planilhas.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { gerarPacoteSintetico } from './apoio/modelo-sintetico';
import { csvDaTabela, zipDe, zipDoPacote } from './apoio/pacote-arquivos';

// O build da API é CommonJS; um único loader mantém a identidade das classes de erro.
const carregar = createRequire(import.meta.url);
const { lerPacote, ErroPacote } = carregar(
  '../apps/api/dist/importacao/pacote.js',
) as typeof import('../apps/api/dist/importacao/pacote.js');

describe('leitura do pacote de carga', () => {
  it('lê um ZIP com um CSV por tabela na ordem fixa de aplicação', () => {
    const pacote = gerarPacoteSintetico({ pessoas: 3 });
    const lido = lerPacote(zipDoPacote(pacote, ['historico_financeiro', 'pessoa', 'vinculo', 'matricula']));
    expect(lido.tabelas).toEqual(['pessoa', 'matricula', 'vinculo', 'historico_financeiro']);
    expect(lido.pacote.pessoa.map((r) => r.dado.cpf)).toEqual(pacote.pessoa.map((p) => p.cpf));
    expect(lido.pacote.pessoa[0].posicao).toBe(2);
    expect(lido.ocorrencias).toEqual([]);
  });

  it('lê um XLSX de uma tabela, converte série do Excel e mantém vazio como nulo', () => {
    const xlsx = escreverXlsx([
      ['cpf', 'nome', 'data_nascimento', 'nome_pai'],
      [cpfSintetico(5), 'PESSOA FICTICIA', '29221', ''],
    ]);
    const lido = lerPacote(xlsx, 'pessoa');
    expect(lido.pacote.pessoa[0].dado).toMatchObject({ data_nascimento: '1980-01-01', nome_pai: null, sexo: null });
  });

  it('converte valor numérico do XLSX e hora como fração de dia', () => {
    const pacote = gerarPacoteSintetico({ pessoas: 1, historicosPorVinculo: 1 });
    const financeiro = { ...pacote.historico_financeiro[0], valor: '1500.5' };
    const vinculo = { ...pacote.vinculo[0], horario_inicio: '0.333333333' };
    const lido = lerPacote(
      zipDe({
        'historico_financeiro.csv': csvDaTabela('historico_financeiro', [financeiro]),
        'vinculo.csv': csvDaTabela('vinculo', [vinculo]),
      }),
    );
    expect(lido.pacote.historico_financeiro[0].dado.valor).toBe('1500.50');
    expect(lido.pacote.vinculo[0].dado.horario_inicio).toBe('08:00');
  });

  it('rejeita linha inválida com o campo e o motivo, sem o valor recebido', () => {
    const pacote = gerarPacoteSintetico({ pessoas: 2 });
    const invalido = { ...pacote.pessoa[1], cpf: '11111111111', end_uf: 'maranhão' };
    const lido = lerPacote(zipDe({ 'pessoa.csv': csvDaTabela('pessoa', [pacote.pessoa[0], invalido]) }));
    expect(lido.pacote.pessoa).toHaveLength(1);
    expect(lido.ocorrencias).toHaveLength(1);
    expect(lido.ocorrencias[0]).toMatchObject({ tabela: 'pessoa', posicao: 3, tipo: 'rejeitada' });
    expect(lido.ocorrencias[0].motivo).not.toContain('11111111111');
    // Rótulo legível e frase em português, um problema por coluna (spec 001).
    expect(lido.ocorrencias[0].motivo).toBe(
      'CPF: informe um CPF com dígitos verificadores válidos. ' +
        'UF do endereço: informe a UF com duas letras maiúsculas.',
    );
    expect(lido.ocorrencias[0].motivo).not.toContain('maranhão');
  });

  it('recusa o pacote inteiro por coluna desconhecida, coluna repetida, tabela inexistente ou repetida', () => {
    const cpf = cpfSintetico(9);
    expect(() => lerPacote(Buffer.from(`cpf;nome;sistema_origem\n${cpf};A;X\n`), 'pessoa')).toThrow(ErroPacote);
    expect(() => lerPacote(Buffer.from(`cpf;nome;nome\n${cpf};A;B\n`), 'pessoa')).toThrow('Coluna repetida');
    expect(() => lerPacote(zipDe({ 'afastamento.csv': Buffer.from('a\n1\n') }))).toThrow('não corresponde');
    expect(() =>
      lerPacote(zipDe({ 'pessoa.csv': Buffer.from('cpf\n'), 'dados/pessoa.csv': Buffer.from('cpf\n') })),
    ).toThrow('mais de uma vez');
    expect(() => lerPacote(Buffer.from('cpf;nome\n'))).toThrow('Informe a tabela');
  });

  it('os modelos de referencias/modelos-importacao passam sem nenhuma ocorrência', () => {
    const pasta = path.join(process.cwd(), 'referencias', 'modelos-importacao');
    const csvs = Object.fromEntries(
      readdirSync(pasta)
        .filter((nome) => nome.endsWith('.csv'))
        .map((nome) => [nome, readFileSync(path.join(pasta, nome))]),
    );
    expect(Object.keys(csvs)).toHaveLength(6);
    const lido = lerPacote(zipDe(csvs));
    expect(lido.ocorrencias).toEqual([]);
    expect(lido.tabelas).toEqual([
      'pessoa',
      'matricula',
      'vinculo',
      'dependente',
      'historico_funcional',
      'historico_financeiro',
    ]);
    for (const nome of readdirSync(pasta).filter((arquivo) => arquivo.endsWith('.xlsx'))) {
      expect(lerPacote(readFileSync(path.join(pasta, nome)), nome.replace('.xlsx', '') as never).ocorrencias).toEqual(
        [],
      );
    }
  });

  it('não aceita mais XML nem arquivo vazio', () => {
    expect(() => lerPacote(Buffer.from('<?xml version="1.0"?><dados/>'), 'pessoa')).toThrow('XML');
    expect(() => lerPacote(Buffer.alloc(0), 'pessoa')).toThrow(ErroPacote);
  });
});
