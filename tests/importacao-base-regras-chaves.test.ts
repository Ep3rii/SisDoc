// Regras de chaves e duplicidade da importação da base de 18 tabelas, etapa (b) (spec 003, fatia 3, T058):
// G4, K4 a K7, K17, K19 a K21, K24 e K25, um caso que dispara e um vizinho limpo que não dispara, numa
// conferência só, com os casos injetados em servidores diferentes. Banco descartável e dados fictícios.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import {
  conferirPlanilhas,
  injetar,
  linhaDoPreparo,
  linhasDoPreparo,
  matriculaDe,
  ocorrenciaNaLinha,
  ocorrenciasDaRegra,
  posicoes,
  type Injecao,
  type LinhaPreparo,
} from './apoio/base18-injecao';
import { pastaTemporariaZip, planilhasBase18, type PastaTemporaria } from './apoio/base18-sintetica';
import { servidorSintetico } from './apoio/base18-valores';
import { cpfSintetico } from './apoio/dados-sinteticos';

const servidor = servidorSintetico;
const m = matriculaDe;

/**
 * Cada caso num servidor próprio. Nas cópias de pessoa e vínculo, as outras chaves mudam para que só a regra
 * do caso dispare (ex.: na K6, `numvinc` e `id_funcionario` novos, para não cair na K21 nem na K24).
 */
const INJECOES: readonly Injecao[] = [
  { arquivo: 'historico_cargo.csv', onde: { matricula: m(2) }, copia: {} },
  { arquivo: 'pessoa.csv', onde: { cod_pessoa: servidor(5).codPessoa }, copia: { cpf: cpfSintetico(9005) } },
  { arquivo: 'pessoa.csv', onde: { cod_pessoa: servidor(8).codPessoa }, copia: { cod_pessoa: '599008' } },
  { arquivo: 'vinculo.csv', onde: { matricula: m(11) }, copia: { numvinc: '2', id_funcionario: '999011' } },
  {
    arquivo: 'pessoa.csv',
    onde: { cod_pessoa: servidor(14).codPessoa },
    copia: { cod_pessoa: '599014', cpf: cpfSintetico(9014) },
  },
  {
    arquivo: 'vinculo.csv',
    onde: { matricula: m(14) },
    copia: {
      matricula: '12345',
      id_funcionario: '999014',
      numfunc: '19014',
      cod_pessoa: '599014',
      cpf: cpfSintetico(9014),
    },
  },
  { arquivo: 'historico_cargo.csv', onde: { matricula: m(17) }, copia: { observacao: 'LINHA ALTERADA' } },
  {
    arquivo: 'afastamento_licenca.csv',
    onde: { matricula: m(20) },
    trocar: { ato_numero: '', ato_data: '', conta_efetivo_exercicio: 'SIM' },
    copia: { ato_numero: '', ato_data: '', conta_efetivo_exercicio: 'NÃO' },
  },
  { arquivo: 'vinculo.csv', onde: { matricula: m(23) }, trocar: { numfunc: '' } },
  { arquivo: 'vinculo.csv', onde: { matricula: m(26) }, trocar: { numfunc: servidor(27).numfunc, numvinc: '2' } },
  {
    arquivo: 'vinculo.csv',
    onde: { matricula: m(29) },
    copia: { matricula: '1000929', id_funcionario: '999029', numfunc: '19029' },
  },
  { arquivo: 'vinculo.csv', onde: { matricula: m(3) }, copia: { matricula: '1000903', id_funcionario: '999003' } },
  { arquivo: 'vinculo.csv', onde: { matricula: m(6) }, copia: { matricula: '1000906', numvinc: '2' } },
  { arquivo: 'documento_digitalizado.csv', onde: { matricula: m(9) }, copia: { id_documento: '799009' } },
];

describe('Regras de chaves e duplicidade da base de 18 tabelas', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'impchv' });
  let pasta: PastaTemporaria;
  let carga = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    const planilhas = injetar(planilhasBase18({ servidores: 30 }), INJECOES);
    carga = await conferirPlanilhas(amb, pasta.caminho('chaves.zip'), planilhas);
  }, 600_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  const banco = () => amb.servico().banco;

  /** As linhas são exatamente as da regra na planilha, rejeitadas, cada uma apontando a própria ocorrência. */
  async function rejeitadasPor(regra: string, tabela: string, linhas: readonly LinhaPreparo[]): Promise<void> {
    const ocorrencias = await ocorrenciasDaRegra(banco(), carga, regra);
    expect(posicoes(ocorrencias, tabela)).toEqual(linhas.map((item) => item.linha).sort((a, b) => a - b));
    for (const linha of linhas) {
      const propria = ocorrenciaNaLinha(ocorrencias, tabela, linha.linha);
      expect(propria?.tipo, `${tabela} linha ${linha.linha}`).toBe('rejeitada');
      expect(linha).toMatchObject({ estado: 'rejeitada', causa: propria?.id });
    }
  }

  /** O vizinho limpo entra (`formato_ok`) e não tem ocorrência da regra. */
  async function semOcorrencia(regra: string, tabela: string, onde: Record<string, string>): Promise<void> {
    const linhas = await linhasDoPreparo(banco(), tabela, onde);
    expect(linhas.length).toBeGreaterThan(0);
    const ocorrencias = await ocorrenciasDaRegra(banco(), carga, regra);
    for (const linha of linhas) {
      expect(linha.estado).toBe('formato_ok');
      expect(ocorrenciaNaLinha(ocorrencias, tabela, linha.linha)).toBeUndefined();
    }
  }

  async function vinculos(...matriculas: string[]): Promise<LinhaPreparo[]> {
    const linhas: LinhaPreparo[] = [];
    for (const matricula of matriculas) linhas.push(...(await linhasDoPreparo(banco(), 'vinculo', { matricula })));
    return linhas;
  }

  it('G4 dispara: a cópia exata é rejeitada e a primeira linha entra', async () => {
    const [primeira, copia, segunda] = await linhasDoPreparo(banco(), 'historico_cargo', { matricula: m(2) });
    expect(copia.linha).toBe(primeira.linha + 1);
    await rejeitadasPor('G4', 'historico_cargo', [copia]);
    expect(primeira).toMatchObject({ estado: 'formato_ok', causa: null });
    expect(segunda.estado).toBe('formato_ok');
    const k17 = await ocorrenciasDaRegra(banco(), carga, 'K17');
    expect(ocorrenciaNaLinha(k17, 'historico_cargo', primeira.linha)).toBeUndefined();
  });

  it('G4 não dispara', async () => {
    await semOcorrencia('G4', 'historico_cargo', { matricula: m(4) });
  });

  it('K4 dispara: mesmo cod_pessoa com outro CPF rejeita as duas linhas', async () => {
    const linhas = await linhasDoPreparo(banco(), 'pessoa', { cod_pessoa: servidor(5).codPessoa });
    expect(linhas).toHaveLength(2);
    await rejeitadasPor('K4', 'pessoa', linhas);
    const [ocorrencia] = await ocorrenciasDaRegra(banco(), carga, 'K4');
    expect(ocorrencia.campo).toBe('cod_pessoa');
  });

  it('K4 não dispara', async () => {
    await semOcorrencia('K4', 'pessoa', { cod_pessoa: servidor(4).codPessoa });
  });

  it('K5 dispara: mesmo CPF com outro cod_pessoa rejeita as duas linhas, sem o CPF em claro', async () => {
    const original = await linhaDoPreparo(banco(), 'pessoa', { cod_pessoa: servidor(8).codPessoa });
    const copia = await linhaDoPreparo(banco(), 'pessoa', { cod_pessoa: '599008' });
    await rejeitadasPor('K5', 'pessoa', [original, copia]);
    for (const ocorrencia of await ocorrenciasDaRegra(banco(), carga, 'K5'))
      expect(ocorrencia).toMatchObject({ campo: 'cpf', valor_original: null });
  });

  it('K5 não dispara', async () => {
    await semOcorrencia('K5', 'pessoa', { cod_pessoa: servidor(7).codPessoa });
  });

  it('K6 dispara: matrícula do SIARH repetida rejeita os dois vínculos', async () => {
    const linhas = await vinculos(m(11));
    expect(linhas).toHaveLength(2);
    await rejeitadasPor('K6', 'vinculo', linhas);
  });

  it('K6 não dispara', async () => {
    await semOcorrencia('K6', 'vinculo', { matricula: m(12) });
  });

  it('K7 dispara: matrícula fora de 7 dígitos é aviso e o vínculo entra', async () => {
    const linha = await linhaDoPreparo(banco(), 'vinculo', { matricula: '12345' });
    expect(linha.estado).toBe('formato_ok');
    const k7 = await ocorrenciasDaRegra(banco(), carga, 'K7');
    expect(posicoes(k7, 'vinculo')).toEqual([linha.linha]);
    expect(k7[0]).toMatchObject({ tipo: 'aviso', campo: 'matricula', valor_original: '12345' });
  });

  it('K7 não dispara', async () => {
    await semOcorrencia('K7', 'vinculo', { matricula: m(14) });
  });

  it('K17 dispara: chave repetida em linhas diferentes rejeita as duas', async () => {
    const [primeira, copia, segunda] = await linhasDoPreparo(banco(), 'historico_cargo', { matricula: m(17) });
    await rejeitadasPor('K17', 'historico_cargo', [primeira, copia]);
    expect(segunda.estado).toBe('formato_ok');
  });

  it('K17 dispara: na chave composta, o componente vazio conta como valor', async () => {
    const linhas = await linhasDoPreparo(banco(), 'afastamento_licenca', { matricula: m(20) });
    expect(linhas).toHaveLength(2);
    await rejeitadasPor('K17', 'afastamento_licenca', linhas);
  });

  it('K17 não dispara', async () => {
    await semOcorrencia('K17', 'historico_cargo', { matricula: m(18) });
    await semOcorrencia('K17', 'afastamento_licenca', { matricula: m(19) });
  });

  it('K19 dispara: numfunc vazio rejeita o vínculo', async () => {
    await rejeitadasPor('K19', 'vinculo', await vinculos(m(23)));
    const [ocorrencia] = await ocorrenciasDaRegra(banco(), carga, 'K19');
    expect(ocorrencia.campo).toContain('numfunc');
  });

  it('K19 não dispara', async () => {
    await semOcorrencia('K19', 'vinculo', { matricula: m(24) });
  });

  it('K20 dispara: numfunc com dois CPFs e CPF com dois numfunc rejeitam as linhas envolvidas', async () => {
    await rejeitadasPor('K20', 'vinculo', await vinculos(m(26), m(27), m(29), '1000929'));
  });

  it('K20 não dispara', async () => {
    await semOcorrencia('K20', 'vinculo', { matricula: m(28) });
  });

  it('K21 dispara: numfunc + numvinc repetido rejeita as duas linhas', async () => {
    await rejeitadasPor('K21', 'vinculo', await vinculos(m(3), '1000903'));
  });

  it('K21 não dispara', async () => {
    await semOcorrencia('K21', 'vinculo', { matricula: m(25) });
  });

  it('K24 dispara: id_funcionario repetido rejeita as duas linhas', async () => {
    await rejeitadasPor('K24', 'vinculo', await vinculos(m(6), '1000906'));
  });

  it('K24 não dispara', async () => {
    await semOcorrencia('K24', 'vinculo', { matricula: m(10) });
  });

  it('K25 dispara: matrícula + página repetida rejeita os dois documentos', async () => {
    const linhas = await linhasDoPreparo(banco(), 'documento_digitalizado', { matricula: m(9) });
    expect(linhas).toHaveLength(2);
    await rejeitadasPor('K25', 'documento_digitalizado', linhas);
  });

  it('K25 não dispara', async () => {
    await semOcorrencia('K25', 'documento_digitalizado', { matricula: m(10) });
  });
});
