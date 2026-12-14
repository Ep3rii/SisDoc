// Memória do processo da importação (spec 003, T039; SC-004, parte de memória): uma conferência com 200 mil
// lançamentos sintéticos, gerados em fluxo, fica abaixo do teto fixado aqui, medido pelas amostras que o
// processo filho envia. Banco e instalação descartáveis.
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

/** Teto do processo filho: bem abaixo dos 512 MB de `--max-old-space-size` padrão. */
const TETO_RSS_MB = 400;
const TETO_HEAP_MB = 160;

describe('Memória do processo da importação', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'impmem' });
  let pasta: PastaTemporaria;
  let pacote = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    const arquivos = arquivosBase18({ servidores: 200, anos: [2024], lancamentosPorAno: 200_000 });
    pacote = await escreverZipSintetico(pasta.caminho('base.zip'), arquivos, { metodo: 8 });
  }, 120_000);

  afterAll(async () => {
    await pasta?.remover();
  });

  it('confere 200 mil lançamentos com o processo filho abaixo do teto de memória', async () => {
    const resposta = await amb.enviarPacote(pacote, { dataCorte: '2025-12-31' });
    expect(resposta.status, resposta.corpo).toBe(202);
    const id = String(resposta.json?.id);
    const carga = await amb.esperarSituacao(id, ['conferida', 'recusada', 'descartada'], 600_000);
    expect(carga.situacao, carga.motivoRecusa ?? '').toBe('conferida');
    expect(carga.contagens.find((item) => item.planilha === 'lancamento_financeiro')?.lidas).toBe(200_000);
    const memoria = amb.servico().aplicacao().get(OrquestradorImportacao).memoria(id);
    expect(memoria?.amostras).toBeGreaterThan(0);
    expect(memoria?.picoRssMb).toBeLessThan(TETO_RSS_MB);
    expect(memoria?.picoHeapMb).toBeLessThan(TETO_HEAP_MB);
  }, 700_000);
});
