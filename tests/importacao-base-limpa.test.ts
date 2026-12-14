// Base sintética limpa na conferência (spec 003, fatia 3; Teste independente da US2): as 18 planilhas fictícias,
// com valores coerentes, passam pelas etapas (a), (b), (c) e (f) sem nenhuma ocorrência, rejeição ou cascata,
// e todas as linhas ficam `formato_ok`. É a base dos testes de cada regra. Banco descartável e dados fictícios.
import { PLANILHAS_BASE } from '@sisdoc/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import {
  arquivosBase18,
  escreverZipSintetico,
  pastaTemporariaZip,
  type PastaTemporaria,
} from './apoio/base18-sintetica';

describe('Base sintética limpa na conferência', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'implimpa' });
  let pasta: PastaTemporaria;
  let cargaId = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    const pacote = await escreverZipSintetico(pasta.caminho('base.zip'), arquivosBase18({ servidores: 40 }), {
      metodo: 8,
    });
    const resposta = await amb.enviarPacote(pacote, { dataCorte: '2025-06-30' });
    cargaId = String(resposta.json?.id);
    await amb.esperarSituacao(cargaId, ['conferida', 'recusada', 'descartada'], 300_000);
  }, 400_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  it('conclui a conferência sem nenhuma ocorrência e sem cascata', async () => {
    expect((await amb.detalhe(cargaId)).situacao).toBe('conferida');
    const banco = amb.servico().banco;
    const ocorrencias = await banco.query(
      `SELECT tabela, regra, campo, count(*)::int AS total FROM importacao.carga_ocorrencia
        WHERE carga_id = $1 GROUP BY tabela, regra, campo ORDER BY tabela, regra`,
      [cargaId],
    );
    expect(ocorrencias.rows).toEqual([]);
    const cascata = await banco.query(
      'SELECT count(*)::int AS total FROM importacao.carga_cascata WHERE carga_id = $1',
      [cargaId],
    );
    expect(cascata.rows[0].total).toBe(0);
  });

  it('deixa todas as linhas `formato_ok`, com a chave preenchida, e as contagens zeradas', async () => {
    const banco = amb.servico().banco;
    for (const { nome } of PLANILHAS_BASE) {
      const estados = await banco.query(
        `SELECT estado, count(*)::int AS total, count(chave_bruta)::int AS com_chave FROM preparo.${nome} GROUP BY estado`,
      );
      expect(
        estados.rows.map((linha) => linha.estado),
        nome,
      ).toEqual(['formato_ok']);
      expect(estados.rows[0].com_chave, nome).toBe(estados.rows[0].total);
    }
    const contagens = await banco.query(
      `SELECT planilha, lidas::int, normalizadas::int, rejeitadas_diretas::int, rejeitadas_cascata::int, com_aviso::int
         FROM importacao.carga_contagem WHERE carga_id = $1`,
      [cargaId],
    );
    expect(contagens.rows).toHaveLength(PLANILHAS_BASE.length);
    for (const linha of contagens.rows) {
      expect(linha.lidas, linha.planilha).toBeGreaterThan(0);
      expect([linha.normalizadas, linha.rejeitadas_diretas, linha.rejeitadas_cascata, linha.com_aviso]).toEqual([
        0, 0, 0, 0,
      ]);
    }
  });

  it('grava a versão de cada correspondência usada e passa por todas as etapas', async () => {
    const banco = amb.servico().banco;
    const carga = await banco.query('SELECT versoes_correspondencia FROM importacao.carga WHERE id = $1', [cargaId]);
    const versoes = carga.rows[0].versoes_correspondencia as Record<string, number | null>;
    expect(Object.keys(versoes).sort()).toEqual(['afastamento', 'cod_vinculo', 'ferias_status', 'tipo_mudanca']);
    for (const versao of Object.values(versoes)) expect(versao).toEqual(expect.any(Number));
    const fases = await banco.query(
      'SELECT DISTINCT fase FROM importacao.carga_progresso WHERE carga_id = $1 ORDER BY fase',
      [cargaId],
    );
    expect(fases.rows.map((linha) => linha.fase)).toEqual(['area', 'chaves', 'integridade', 'lendo']);
  });
});
