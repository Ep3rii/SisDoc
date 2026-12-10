// Pull da API externa (spec 000-baseline, US6): contrato e configuração, cliente HTTP e serviço sem configuração.
// Banco, serviço e API externa são descartáveis e fictícios (127.0.0.1); nada toca a Produção.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { configuracaoSincronizacaoSchema, paginaApiPullSchema, type OcorrenciaCarga } from '@sisdoc/contratos';
import { describe, expect, it } from 'vitest';
import { carregarConfiguracao } from '../apps/api/dist/configuracao.js';
import { pacoteVazio } from '../apps/api/dist/importacao/pacote.js';
import { ClienteApiSincronizacao, ErroApiExterna } from '../apps/api/dist/sincronizacao/cliente-api.js';
import { adicionarItemAoPacote } from '../apps/api/dist/sincronizacao/mapeamento-sincronizacao.js';
import { periodoMinutos, proximoPull } from '../apps/api/dist/sincronizacao/sincronizacao.js';
import { iniciarApiSimulada, pessoaFicticia } from './apoio/api-simulada.js';
import { prepararAmbienteSincronizacao } from './apoio/ambiente-sincronizacao';
import { raizRepositorio, tokenFicticio } from './apoio/sincronizacao-simulada';

describe('Pull da API externa (simulada) na importação única', () => {
  const amb = prepararAmbienteSincronizacao();
  const { requisitar, sessao, situacao } = amb;

  it('valida o exemplo fictício do contrato, a configuração e a agenda (intervalo ou horários fixos)', async () => {
    const exemplo = paginaApiPullSchema.parse(
      JSON.parse(
        await readFile(path.join(raizRepositorio, 'referencias', 'api-simulada', 'pagina-exemplo.json'), 'utf8'),
      ),
    );
    const pacote = pacoteVazio();
    const lidas: OcorrenciaCarga[] = [];
    exemplo.itens.forEach((item, indice) => adicionarItemAoPacote(item, indice + 1, pacote, lidas));
    expect(pacote.pessoa).toHaveLength(2);
    expect(pacote.dependente).toHaveLength(2);
    expect(lidas.map((o) => [o.posicao, o.tipo])).toEqual([
      [3, 'rejeitada'],
      [4, 'removida'],
    ]);

    expect(configuracaoSincronizacaoSchema.safeParse({ url: 'ftp://127.0.0.1/a' }).success).toBe(false);
    expect(configuracaoSincronizacaoSchema.safeParse({ url: 'https://u:s@127.0.0.1/a' }).success).toBe(false);
    expect(configuracaoSincronizacaoSchema.safeParse({ url: 'https://127.0.0.1/a', origem: 'x' }).success).toBe(false);
    expect(
      configuracaoSincronizacaoSchema.safeParse({ url: 'https://127.0.0.1', intervaloMinutos: 10081 }).success,
    ).toBe(false);
    expect(configuracaoSincronizacaoSchema.safeParse({ url: 'https://127.0.0.1', horarios: ['6:00'] }).success).toBe(
      false,
    );
    expect(
      configuracaoSincronizacaoSchema.safeParse({ url: 'https://127.0.0.1', horarios: ['06:00', '06:00'] }).success,
    ).toBe(false);
    const padrao = configuracaoSincronizacaoSchema.parse({ url: 'https://127.0.0.1' });
    expect(padrao).toMatchObject({
      intervaloMinutos: 720,
      timeoutMs: 10000,
      limitePagina: 50,
      pausaDisjuntorMinutos: 15,
    });
    const agora = new Date(2026, 10, 25, 10, 30);
    expect(proximoPull(padrao, agora).getTime() - agora.getTime()).toBe(720 * 60000);
    expect(periodoMinutos(padrao)).toBe(720);
    const fixos = configuracaoSincronizacaoSchema.parse({ url: 'https://127.0.0.1', horarios: ['18:00', '06:00'] });
    expect(proximoPull(fixos, agora)).toEqual(new Date(2026, 10, 25, 18, 0));
    expect(proximoPull(fixos, new Date(2026, 10, 25, 18, 0))).toEqual(new Date(2026, 10, 26, 6, 0));
    expect(periodoMinutos(fixos)).toBe(720);
    expect(
      periodoMinutos(configuracaoSincronizacaoSchema.parse({ url: 'https://127.0.0.1', horarios: ['07:00', '12:00'] })),
    ).toBe(1140);

    const base = JSON.parse(await readFile(path.join(amb.raiz, 'config', 'aplicacao.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    const arquivo = path.join(amb.temporario, 'config-sincronizacao.json');
    const carregar = async (credencialArquivo: string) => {
      await writeFile(
        arquivo,
        JSON.stringify({ ...base, sincronizacao: { url: 'https://api.exemplo.invalid', credencialArquivo } }),
      );
      return carregarConfiguracao(arquivo);
    };
    await expect(carregar('token-api.txt')).rejects.toThrow('caminho absoluto');
    await expect(carregar(path.join(raizRepositorio, 'package.json'))).rejects.toThrow('fora do repositório');
    await expect(carregar(path.join(amb.temporario, 'inexistente.txt'))).rejects.toThrow('credencial');
    expect((await carregar(amb.arquivoToken)).sincronizacao).toMatchObject({ intervaloMinutos: 720, limitePagina: 50 });
  });

  it('cliente HTTP usa /v1/pessoas, pagina pelo cursor, respeita 429, repete falhas temporárias e sanitiza erros', async () => {
    const simulada = await iniciarApiSimulada({ token: tokenFicticio, itens: [pessoaFicticia(1)] });
    const registro: number[] = [];
    const cliente = (extra: Record<string, unknown> = {}, credencial = tokenFicticio) =>
      new ClienteApiSincronizacao(
        configuracaoSincronizacaoSchema.parse({
          url: simulada.url,
          credencialArquivo: amb.arquivoToken,
          timeoutMs: 200,
          esperaRepeticaoMs: 10,
          ...extra,
        }),
        {
          esperar: async (ms) => {
            registro.push(ms);
          },
          lerCredencial: async () => credencial,
        },
      );
    try {
      const pagina = await cliente().buscarPagina();
      expect(pagina).toMatchObject({ proximo_cursor: null, cursor_final: 's1' });
      expect(simulada.requisicoes.at(-1)).toMatchObject({ limite: 50, autorizado: true, alteradoDesde: null });

      simulada.filaFalhas.push({ tipo: 'status', status: 429, retryAfter: '2' });
      registro.length = 0;
      await cliente().buscarPagina();
      expect(registro).toEqual([2000]);
      simulada.filaFalhas.push({ tipo: 'status', status: 429, retryAfter: '120' });
      await expect(cliente().buscarPagina()).rejects.toThrow('pausa maior');

      const antes = simulada.requisicoes.length;
      registro.length = 0;
      simulada.filaFalhas.push(...Array.from({ length: 4 }, () => ({ tipo: 'status' as const, status: 500 })));
      const falha500 = await cliente()
        .buscarPagina()
        .catch((erro: unknown) => erro);
      expect(falha500).toBeInstanceOf(ErroApiExterna);
      expect((falha500 as Error).message).not.toContain('falha simulada');
      expect(simulada.requisicoes.length - antes).toBe(4);
      expect(registro).toEqual([10, 20, 40]);

      simulada.filaFalhas.push({ tipo: 'reset' }, { tipo: 'status', status: 503 });
      expect((await cliente().buscarPagina()).itens).toHaveLength(1);
      simulada.filaFalhas.push(...Array.from({ length: 4 }, () => ({ tipo: 'travar' as const })));
      await expect(cliente().buscarPagina()).rejects.toThrow('tempo limite');
      simulada.filaFalhas.push({ tipo: 'json_invalido' });
      await expect(cliente().buscarPagina()).rejects.toThrow('JSON válido');
      const recusada = await cliente({}, 'TokenErradoFicticio-999')
        .buscarPagina()
        .catch((erro: unknown) => erro);
      expect((recusada as Error).message).toContain('credencial');
      expect((recusada as Error).message).not.toContain('TokenErrado');
      await expect(cliente({}, 'curto').buscarPagina()).rejects.toThrow('token válido');

      simulada.definir(pessoaFicticia(2));
      simulada.definir(pessoaFicticia(3));
      const primeira = await cliente({ limitePagina: 2 }).buscarPagina();
      expect(primeira.itens).toHaveLength(2);
      expect(primeira.proximo_cursor).not.toBeNull();
      const segunda = await cliente({ limitePagina: 2 }).buscarPagina({ alteradoDesde: primeira.proximo_cursor });
      expect(segunda.itens).toHaveLength(1);
      expect(segunda).toMatchObject({ proximo_cursor: null, cursor_final: 's3' });
      expect(simulada.requisicoes.at(-1)?.alteradoDesde).toBe(primeira.proximo_cursor);
    } finally {
      await simulada.encerrar();
    }
  });

  it('sem configuração: situação informa, pull é recusado com mensagem clara; permissões por papel', async () => {
    for (const quem of ['analista', 'coordenador', 'admin']) {
      expect(await situacao(quem, amb.portaPadrao)).toMatchObject({
        configurada: false,
        avisoAtraso: false,
        proximoPrevistoEm: null,
      });
    }
    const recusado = await requisitar({
      metodo: 'POST',
      rota: 'admin/sincronizacoes',
      sessao: sessao('admin'),
      corpo: { tipo: 'incremental' },
      porta: amb.portaPadrao,
    });
    expect(recusado.status).toBe(409);
    expect(recusado.corpo).toContain('não está configurado');
    const analista = await requisitar({
      metodo: 'POST',
      rota: 'admin/sincronizacoes',
      sessao: sessao('analista'),
      corpo: { tipo: 'completa' },
    });
    expect(analista.status).toBe(403);
    const invalido = await requisitar({
      metodo: 'POST',
      rota: 'admin/sincronizacoes',
      sessao: sessao('admin'),
      corpo: { tipo: 'servidor' },
    });
    expect(invalido.status).toBe(400);
    expect((await requisitar({ metodo: 'GET', rota: 'admin/sincronizacoes', sessao: sessao('admin') })).status).toBe(
      404,
    );
  });
});
