// Volume da conferência da base (spec 003, T041; SC-004, SC-009): 1 milhão de lançamentos sintéticos, gerados em
// fluxo direto para o ZIP. A leitura e o preparo terminam com o processo filho abaixo de 768 MB e o progresso
// atualizado a cada 30 s ou menos. Só roda com SISDOC_TESTE_VOLUME=1 (fluxo .github/workflows/volume.yml).
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import {
  arquivosBase18,
  escreverZipSintetico,
  pastaTemporariaZip,
  type PastaTemporaria,
} from './apoio/base18-sintetica';

const carregar = createRequire(import.meta.url);
const { OrquestradorImportacao } = carregar(
  '../apps/api/dist/importacao/base/execucao/orquestrador-importacao.js',
) as typeof import('../apps/api/dist/importacao/base/execucao/orquestrador-importacao.js');

const LANCAMENTOS = 1_000_000;
const TETO_RSS_MB = 768;
const INTERVALO_MAXIMO_PROGRESSO_MS = 30_000;

describe.skipIf(process.env.SISDOC_TESTE_VOLUME !== '1')('Volume da conferência da base', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'impvol' });
  let pasta: PastaTemporaria;
  let pacote = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    const arquivos = arquivosBase18({ servidores: 500, anos: [2024], lancamentosPorAno: LANCAMENTOS });
    pacote = await escreverZipSintetico(pasta.caminho('base.zip'), arquivos, { metodo: 8 });
  }, 1_200_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  it('confere 1 milhão de lançamentos com memória e progresso dentro das metas', async () => {
    const resposta = await amb.enviarPacote(pacote, { dataCorte: '2025-12-31' });
    expect(resposta.status, resposta.corpo).toBe(202);
    const id = String(resposta.json?.id);
    let ultimaMudanca = Date.now();
    let ultimoValor = '';
    let maiorIntervalo = 0;
    for (;;) {
      const detalhe = await amb.detalhe(id);
      const valor = detalhe.progresso.map((item) => `${item.planilha}:${item.linhasFeitas}`).join('|');
      if (valor !== ultimoValor) {
        maiorIntervalo = Math.max(maiorIntervalo, Date.now() - ultimaMudanca);
        ultimaMudanca = Date.now();
        ultimoValor = valor;
      }
      if (detalhe.situacao !== 'conferindo') {
        expect(detalhe.situacao, detalhe.motivoRecusa ?? '').toBe('conferida');
        break;
      }
      await new Promise((resolver) => setTimeout(resolver, 2000));
    }
    expect(maiorIntervalo).toBeLessThanOrEqual(INTERVALO_MAXIMO_PROGRESSO_MS);
    const memoria = amb.servico().aplicacao().get(OrquestradorImportacao).memoria(id);
    expect(memoria?.picoRssMb).toBeLessThan(TETO_RSS_MB);
  }, 3_600_000);
});
