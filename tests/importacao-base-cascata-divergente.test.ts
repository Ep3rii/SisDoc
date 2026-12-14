// Cascata da linha divergente na importação da base de 18 tabelas (spec 003, fatia 3, T060; FR-035; R9): depois
// de uma conferência limpa, um vínculo marcado `divergente` no preparo, com uma ocorrência de teste como causa,
// leva as filhas do mesmo jeito que a linha rejeitada ao chamar `propagarCascata` e `gravarCascata` direto (a
// divergência de verdade só aparece na fatia 5). Banco descartável e dados fictícios.
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import {
  cascataGravada,
  causasDaCascata,
  conferirPlanilhas,
  dependentesDoVinculo,
  linhaDoPreparo,
  matriculaDe,
  rejeicoesProprias,
  resumoEsperado,
} from './apoio/base18-injecao';
import { pastaTemporariaZip, planilhasBase18, type PastaTemporaria } from './apoio/base18-sintetica';

const carregar = createRequire(import.meta.url);
const cascata = carregar(
  '../apps/api/dist/importacao/base/regras/cascata.js',
) as typeof import('../apps/api/dist/importacao/base/regras/cascata.js');

const m = matriculaDe;
/** Regra fictícia da divergência de teste (até 6 caracteres, como exige `carga_ocorrencia`). */
const REGRA_TESTE = 'TDIV';

describe('Cascata da linha divergente na base de 18 tabelas', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'impdiv' });
  let pasta: PastaTemporaria;
  let carga = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    carga = await conferirPlanilhas(amb, pasta.caminho('limpo.zip'), planilhasBase18({ servidores: 30 }));
  }, 600_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  const banco = () => amb.servico().banco;

  /** Marca o vínculo como divergente, com uma ocorrência de teste como causa; devolve o id da ocorrência. */
  async function marcarDivergente(matricula: string): Promise<string> {
    const vinculo = await linhaDoPreparo(banco(), 'vinculo', { matricula });
    const ocorrencia = await banco().query<{ id: string }>(
      `INSERT INTO importacao.carga_ocorrencia (carga_id, tabela, posicao, tipo, arquivo, regra, campo)
       VALUES ($1, 'vinculo', $2, 'divergente', 'vinculo.csv', $3, 'matricula') RETURNING id::text`,
      [carga, vinculo.linha, REGRA_TESTE],
    );
    const causa = ocorrencia.rows[0].id;
    await banco().query(`UPDATE preparo.vinculo SET estado = 'divergente', causa_ocorrencia_id = $1 WHERE linha = $2`, [
      causa,
      vinculo.linha,
    ]);
    return causa;
  }

  it('a base limpa não tem cascata', async () => {
    expect(await causasDaCascata(banco(), carga)).toEqual([]);
    const dependentes = await dependentesDoVinculo(banco(), m(1));
    expect(dependentes.filter((item) => item.estado !== 'formato_ok')).toEqual([]);
  });

  it('linha divergente leva as filhas, que apontam a ocorrência da divergência', async () => {
    const causa = await marcarDivergente(m(1));
    await cascata.propagarCascata(banco());
    await cascata.gravarCascata(banco(), carga);

    const vinculo = await linhaDoPreparo(banco(), 'vinculo', { matricula: m(1) });
    expect(vinculo).toMatchObject({ estado: 'divergente', causa });
    const dependentes = await dependentesDoVinculo(banco(), m(1));
    expect(dependentes.map((item) => item.planilha)).toEqual(
      expect.arrayContaining(['comissao_desenvolvimento', 'avaliacao_fator', 'lancamento_financeiro']),
    );
    for (const dependente of dependentes)
      expect(dependente, `${dependente.planilha} linha ${dependente.linha}`).toMatchObject({
        estado: 'rejeitada',
        causa,
      });

    expect(await causasDaCascata(banco(), carga)).toEqual([causa]);
    expect(await cascataGravada(banco(), carga, causa)).toEqual(resumoEsperado(dependentes));
    expect(await rejeicoesProprias(banco(), carga, dependentes)).toBe(0);
  });

  it('linha sem relação com a divergência não entra na cascata', async () => {
    const vizinho = await linhaDoPreparo(banco(), 'vinculo', { matricula: m(2) });
    expect(vizinho).toMatchObject({ estado: 'formato_ok', causa: null });
    const dependentes = await dependentesDoVinculo(banco(), m(2));
    expect(dependentes.length).toBeGreaterThan(0);
    expect(dependentes.filter((item) => item.estado !== 'formato_ok')).toEqual([]);
  });
});
