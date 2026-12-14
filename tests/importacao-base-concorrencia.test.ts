// Uma importação por vez, cancelamento, descarte e recuperação ao subir (spec 003, T037; FR-044, FR-046, R1,
// R14). A conferência fica lenta de propósito (pausa entre lotes) para o teste agir no meio dela. Base sintética,
// banco e instalação descartáveis.
import { readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { NOMES_PLANILHAS } from '@sisdoc/contratos';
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

const DATA_CORTE = '2025-12-31';

describe('Uma importação por vez, cancelamento e recuperação', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'impcon', importacao: { pausaEntreLotesMs: 1500 } });
  let pasta: PastaTemporaria;
  let pacote = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    pacote = await escreverZipSintetico(pasta.caminho('base.zip'), arquivosBase18({ servidores: 10 }), { metodo: 8 });
  });

  afterAll(async () => {
    await pasta?.remover();
  });

  async function enviar(): Promise<string> {
    const resposta = await amb.enviarPacote(pacote, { dataCorte: DATA_CORTE });
    expect(resposta.status, resposta.corpo).toBe(202);
    return String(resposta.json?.id);
  }

  async function preparoVazio(): Promise<void> {
    for (const nome of NOMES_PLANILHAS) {
      const contagem = await amb.servico().banco.query(`SELECT count(*)::int AS total FROM preparo.${nome}`);
      expect(contagem.rows[0].total, `preparo.${nome}`).toBe(0);
    }
  }

  function acao(id: string, nome: 'cancelar' | 'descartar') {
    return amb.servico().requisitar({ metodo: 'POST', rota: `admin/importacoes/${id}/${nome}`, sessao: amb.sessao() });
  }

  it('recusa o segundo envio com a carga ativa (409) e aceita depois; a situação avança com a tela fechada', async () => {
    const id = await enviar();
    const segundo = await amb.enviarPacote(pacote, { dataCorte: DATA_CORTE });
    expect(segundo.status, segundo.corpo).toBe(409);
    expect(segundo.json).toMatchObject({ id, situacao: 'conferindo', fase: expect.any(String) });
    const inicio = await amb.detalhe(id);
    await new Promise((resolver) => setTimeout(resolver, 4000));
    const depois = await amb.detalhe(id);
    const feitas = (detalhe: typeof inicio) => detalhe.progresso.reduce((soma, item) => soma + item.linhasFeitas, 0);
    expect(feitas(depois)).toBeGreaterThan(feitas(inicio));
    expect((await amb.esperarSituacao(id, ['conferida'], 120_000)).situacao).toBe('conferida');

    const seguinte = await enviar();
    const anterior = await amb.detalhe(id);
    expect(anterior).toMatchObject({ situacao: 'descartada', motivoDescarte: 'substituida' });
    await amb.esperarSituacao(seguinte, ['conferida'], 120_000);
  });

  it('descartar só vale para a conferida e esvazia o preparo', async () => {
    const lista = await amb.servico().banco.query("SELECT id FROM importacao.carga WHERE situacao = 'conferida'");
    const id = lista.rows[0].id as string;
    expect((await acao(id, 'descartar')).status).toBe(200);
    expect(await amb.detalhe(id)).toMatchObject({ situacao: 'descartada', motivoDescarte: 'cancelada' });
    await preparoVazio();
    const deNovo = await acao(id, 'descartar');
    expect(deNovo.status).toBe(409);
    expect(JSON.parse(deNovo.corpo)).toMatchObject({ id, situacao: 'descartada' });
    const auditoria = await amb
      .servico()
      .banco.query("SELECT count(*)::int AS total FROM seguranca.auditoria WHERE acao = 'importacao_descartada'");
    expect(auditoria.rows[0].total).toBe(1);
  });

  it('cancelar a conferência a descarta em até 1 minuto, apaga o pacote e esvazia o preparo', async () => {
    const id = await enviar();
    await new Promise((resolver) => setTimeout(resolver, 2000));
    const inicio = Date.now();
    const pedido = await acao(id, 'cancelar');
    expect(pedido.status, pedido.corpo).toBe(202);
    expect(JSON.parse(pedido.corpo)).toEqual({ id, situacao: 'conferindo' });
    const carga = await amb.esperarSituacao(id, ['descartada', 'conferida'], 60_000);
    expect(Date.now() - inicio).toBeLessThan(60_000);
    expect(carga).toMatchObject({
      situacao: 'descartada',
      motivoDescarte: 'cancelada',
      canceladoPor: 'Operador sintético admin',
    });
    expect(carga.canceladoEm).not.toBeNull();
    await preparoVazio();
    expect(await readdir(amb.diretorioPacotes())).toEqual([]);
    expect((await acao(id, 'cancelar')).status).toBe(409);
  });

  it('processo filho encerrado à força deixa a carga descartada como parada do serviço', async () => {
    const id = await enviar();
    const orquestrador = amb.servico().aplicacao().get(OrquestradorImportacao);
    await new Promise((resolver) => setTimeout(resolver, 1500));
    expect(orquestrador.processo(id)?.kill('SIGKILL')).toBe(true);
    const carga = await amb.esperarSituacao(id, ['descartada'], 30_000);
    expect(carga.motivoDescarte).toBe('parada_do_servico');
    await preparoVazio();
    expect(await readdir(amb.diretorioPacotes())).toEqual([]);
  });

  it('ao subir: conferindo sem pulso vira descartada; gravando sem pulso há 2 minutos vira interrompida', async () => {
    const banco = amb.servico().banco;
    const admin = amb.usuarioId('admin');
    const inserir = (situacao: string, pulso: string | null) =>
      banco.query<{ id: string }>(
        `INSERT INTO importacao.carga (canal, modo, formato, usuario_id, situacao, data_corte, pulso_em)
         VALUES ('arquivo', 'completa', 'base18', $1, $2, $3, $4::timestamptz) RETURNING id`,
        [admin, situacao, DATA_CORTE, pulso],
      );
    const situacao = async (id: string) =>
      (
        await banco.query('SELECT situacao, motivo_descarte, motivo_interrupcao FROM importacao.carga WHERE id = $1', [
          id,
        ])
      ).rows[0];

    const conferindo = (await inserir('conferindo', null)).rows[0].id;
    await amb.servico().reiniciar();
    expect(await situacao(conferindo)).toMatchObject({ situacao: 'descartada', motivo_descarte: 'parada_do_servico' });

    const antiga = (await inserir('gravando', new Date(Date.now() - 3 * 60_000).toISOString())).rows[0].id;
    await amb.servico().reiniciar();
    expect(await situacao(antiga)).toMatchObject({ situacao: 'interrompida', motivo_interrupcao: 'parada_do_servico' });

    const viva = (await inserir('gravando', new Date().toISOString())).rows[0].id;
    await amb.servico().reiniciar();
    expect((await situacao(viva)).situacao).toBe('gravando');
    await banco.query("UPDATE importacao.carga SET situacao = 'interrompida' WHERE id = $1", [viva]);
  });
});
