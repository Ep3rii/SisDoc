// Cascata da importação da base de 18 tabelas a partir da pessoa e do vínculo (spec 003, fatia 3, T060; R9):
// o vínculo com matrícula repetida (K6) aparece uma vez como causa em `carga_cascata`, por planilha e arquivo,
// com o total e o vetor de linhas, e cada filha aponta essa causa; pessoa → vínculo → avaliação → fator aponta
// a ocorrência da pessoa; a linha sem relação com a causa não entra. Uma conferência só; banco descartável e
// dados fictícios.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import {
  cascataGravada,
  causasDaCascata,
  conferirPlanilhas,
  dependentesDoVinculo,
  injetar,
  linhaDoPreparo,
  matriculaDe,
  ocorrenciaNaLinha,
  ocorrenciasDaRegra,
  rejeicoesProprias,
  resumoEsperado,
  type Dependente,
  type Injecao,
  type LinhaCascata,
} from './apoio/base18-injecao';
import { pastaTemporariaZip, planilhasBase18, type PastaTemporaria } from './apoio/base18-sintetica';
import { servidorSintetico } from './apoio/base18-valores';

const m = matriculaDe;

/**
 * K6 no servidor 21 (o único, com o 1, que tem linha na comissão): a cópia muda `numvinc` e `id_funcionario`
 * para não cair na K21 nem na K24. Pessoa do servidor 8 com sexo fora de F e M (N5), rejeitada na etapa (a).
 */
const INJECOES: readonly Injecao[] = [
  { arquivo: 'vinculo.csv', onde: { matricula: m(21) }, copia: { numvinc: '2', id_funcionario: '999021' } },
  { arquivo: 'pessoa.csv', onde: { cod_pessoa: servidorSintetico(8).codPessoa }, trocar: { sexo: 'X' } },
];

describe('Cascata da pessoa e do vínculo na base de 18 tabelas', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'impcas' });
  let pasta: PastaTemporaria;
  let carga = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    const planilhas = injetar(planilhasBase18({ servidores: 30 }), INJECOES);
    carga = await conferirPlanilhas(amb, pasta.caminho('cascata.zip'), planilhas);
  }, 600_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  const banco = () => amb.servico().banco;

  /** Todas as linhas levadas pela cascata da carga, como `<planilha>|<arquivo>|<linha>`. */
  async function todasAsLevadas(): Promise<Set<string>> {
    const levadas = new Set<string>();
    for (const causa of await causasDaCascata(banco(), carga)) {
      const resumo = await cascataGravada(banco(), carga, causa);
      for (const [grupo, { linhas }] of Object.entries(resumo))
        linhas.forEach((linha) => levadas.add(`${grupo}|${linha}`));
    }
    return levadas;
  }

  function apontam(dependentes: readonly Dependente[], causa: string | null | undefined): void {
    expect(dependentes.length).toBeGreaterThan(0);
    for (const dependente of dependentes)
      expect(dependente, `${dependente.planilha} linha ${dependente.linha}`).toMatchObject({
        estado: 'rejeitada',
        causa,
      });
  }

  it('vínculo com matrícula repetida aparece uma vez como causa e cada filha aponta essa causa', async () => {
    const k6 = await ocorrenciasDaRegra(banco(), carga, 'K6');
    expect(k6).toHaveLength(2);
    const dependentes = await dependentesDoVinculo(banco(), m(21));
    const causas = [...new Set(dependentes.map((dependente) => dependente.causa))];
    expect(causas).toHaveLength(1);
    expect(k6.map((ocorrencia) => ocorrencia.id)).toContain(causas[0]);
    apontam(dependentes, causas[0]);

    const comCascata = (await causasDaCascata(banco(), carga)).filter((causa) => k6.some((item) => item.id === causa));
    expect(comCascata).toEqual(causas);
    const gravada = await cascataGravada(banco(), carga, causas[0] ?? '');
    expect(gravada).toEqual(resumoEsperado(dependentes));
    expect(Object.keys(gravada)).toEqual(
      expect.arrayContaining([
        'lancamento_financeiro|lancamento_financeiro_2023.csv',
        'lancamento_financeiro|lancamento_financeiro_2024.csv',
        'comissao_desenvolvimento|comissao_desenvolvimento.csv',
        'avaliacao_fator|avaliacao_fator.csv',
      ]),
    );
    expect(await rejeicoesProprias(banco(), carga, dependentes)).toBe(0);
  });

  it('pessoa → vínculo → avaliação → fator aponta a ocorrência da pessoa, não a intermediária', async () => {
    const pessoa = await linhaDoPreparo(banco(), 'pessoa', { cod_pessoa: servidorSintetico(8).codPessoa });
    const causa = ocorrenciaNaLinha(await ocorrenciasDaRegra(banco(), carga, 'N5'), 'pessoa', pessoa.linha)?.id;
    expect(causa).toBeDefined();
    expect(pessoa).toMatchObject({ estado: 'rejeitada', causa });

    const vinculo = await linhaDoPreparo(banco(), 'vinculo', { matricula: m(8) });
    expect(vinculo).toMatchObject({ estado: 'rejeitada', causa });
    const dependentes = await dependentesDoVinculo(banco(), m(8));
    expect(dependentes.filter((dependente) => dependente.planilha === 'avaliacao_fator')).toHaveLength(10);
    apontam(dependentes, causa);

    const levadas: LinhaCascata[] = [
      { planilha: 'vinculo', arquivo: 'vinculo.csv', linha: vinculo.linha },
      ...dependentes,
    ];
    expect(await cascataGravada(banco(), carga, causa ?? '')).toEqual(resumoEsperado(levadas));
    expect(await rejeicoesProprias(banco(), carga, levadas)).toBe(0);
  });

  it('linha sem relação com a causa não entra na cascata', async () => {
    const levadas = await todasAsLevadas();
    expect(levadas.size).toBeGreaterThan(0);
    for (const indice of [7, 9, 20]) {
      const vinculo = await linhaDoPreparo(banco(), 'vinculo', { matricula: m(indice) });
      expect(vinculo).toMatchObject({ estado: 'formato_ok', causa: null });
      const dependentes = await dependentesDoVinculo(banco(), m(indice));
      expect(dependentes.filter((item) => item.estado !== 'formato_ok')).toEqual([]);
      expect(dependentes.filter((item) => levadas.has(`${item.planilha}|${item.arquivo}|${item.linha}`))).toEqual([]);
    }
    const pessoaDoK6 = await linhaDoPreparo(banco(), 'pessoa', { cod_pessoa: servidorSintetico(21).codPessoa });
    expect(pessoaDoK6).toMatchObject({ estado: 'formato_ok', causa: null });
  });
});
