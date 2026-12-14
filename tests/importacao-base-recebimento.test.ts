// Recebimento do pacote da base de 18 tabelas (spec 003, T036; contracts/importacoes-api.md, seções 1 a 3):
// corpo em fluxo para o disco, carga registrada com as versões, pacote apagado, perfis, limites e consultas.
// Base sintética gerada pelo teste; banco e instalação descartáveis.
import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Readable } from 'node:stream';
import { paginaImportacoesSchema, type Configuracao } from '@sisdoc/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prepararAmbienteImportacaoBase } from './apoio/ambiente-importacao-base';
import { origemTeste } from './apoio/ambiente-servico';
import { comNomeForaDaLista } from './apoio/base18-casos';
import {
  arquivosBase18,
  escreverZipSintetico,
  pastaTemporariaZip,
  type PastaTemporaria,
} from './apoio/base18-sintetica';

const carregar = createRequire(import.meta.url);
const { receberPacote } = carregar(
  '../apps/api/dist/importacao/base/recebimento/corpo-fluxo.js',
) as typeof import('../apps/api/dist/importacao/base/recebimento/corpo-fluxo.js');
const { ImportacoesService } = carregar(
  '../apps/api/dist/importacao/base/importacoes.service.js',
) as typeof import('../apps/api/dist/importacao/base/importacoes.service.js');

const DATA_CORTE = '2025-12-31';

describe('Recebimento do pacote da base de 18 tabelas', () => {
  const amb = prepararAmbienteImportacaoBase({ prefixo: 'imprec', correspondencias: false });
  let pasta: PastaTemporaria;
  let pacote = '';

  beforeAll(async () => {
    pasta = await pastaTemporariaZip();
    pacote = await escreverZipSintetico(pasta.caminho('base.zip'), arquivosBase18({ servidores: 20 }), { metodo: 8 });
  });

  afterAll(async () => {
    await pasta?.remover();
  });

  it('responde 202, confere em segundo plano, lista os arquivos e apaga o pacote', async () => {
    const resposta = await amb.enviarPacote(pacote, { dataCorte: DATA_CORTE });
    expect(resposta.status, resposta.corpo).toBe(202);
    expect(resposta.json).toEqual({ id: expect.any(String), situacao: 'conferindo' });
    const id = String(resposta.json?.id);
    const carga = await amb.esperarSituacao(id, ['conferida', 'recusada', 'descartada']);
    expect(carga.situacao, carga.motivoRecusa ?? '').toBe('conferida');
    const nomes = arquivosBase18({ servidores: 20 }).map((arquivo) => arquivo.nome);
    expect(carga.arquivos.map((arquivo) => arquivo.nome).sort()).toEqual([...nomes].sort());
    const pessoa = carga.arquivos.find((arquivo) => arquivo.nome === 'pessoa.csv');
    expect(pessoa).toMatchObject({ planilha: 'pessoa', ano: null, linhas: 20 });
    expect(carga.arquivos.find((arquivo) => arquivo.nome === 'lancamento_financeiro_2024.csv')).toMatchObject({
      planilha: 'lancamento_financeiro',
      ano: 2024,
    });
    const banco = amb.servico().banco;
    const noPreparo = await banco.query('SELECT count(*)::int AS total FROM preparo.pessoa');
    expect(noPreparo.rows[0].total).toBe(20);
    expect(await readdir(amb.diretorioPacotes())).toEqual([]);
    expect(carga.contagens.find((item) => item.planilha === 'pessoa')?.lidas).toBe(20);
    expect(carga.progresso.find((item) => item.planilha === 'pessoa')).toMatchObject({ linhasFeitas: 20 });
  });

  it('registra canal, modo, formato, responsável, data de corte, resumo e versões; versão gravada uma vez', async () => {
    const banco = amb.servico().banco;
    const antes = await banco.query('SELECT tipo, versao, registrada_em FROM importacao.versao_artefato ORDER BY tipo');
    expect(antes.rows.map((linha) => [linha.tipo, linha.versao])).toEqual([
      ['catalogo', 1],
      ['depara', 1],
    ]);
    const resposta = await amb.enviarPacote(pacote, { dataCorte: DATA_CORTE });
    const id = String(resposta.json?.id);
    await amb.esperarSituacao(id, ['conferida']);
    const depois = await banco.query(
      'SELECT tipo, versao, registrada_em FROM importacao.versao_artefato ORDER BY tipo',
    );
    expect(depois.rows).toEqual(antes.rows);
    const carga = await banco.query(
      `SELECT canal, modo, formato, usuario_id, to_char(data_corte, 'YYYY-MM-DD') AS data_corte, manifesto,
              hash_pacote, versao_depara, versao_catalogo, versoes_correspondencia
         FROM importacao.carga WHERE id = $1`,
      [id],
    );
    const resumo = createHash('sha256')
      .update(await readFile(pacote))
      .digest('hex');
    expect(carga.rows[0]).toEqual({
      canal: 'arquivo',
      modo: 'completa',
      formato: 'base18',
      usuario_id: amb.usuarioId('admin'),
      data_corte: DATA_CORTE,
      manifesto: false,
      hash_pacote: resumo,
      versao_depara: 1,
      versao_catalogo: 1,
      versoes_correspondencia: { afastamento: null, ferias_status: null, cod_vinculo: null, tipo_mudanca: null },
    });
    const auditoria = await banco.query(
      `SELECT detalhes FROM seguranca.auditoria WHERE acao = 'importacao_enviada' AND entidade_id = $1`,
      [id],
    );
    expect(auditoria.rows[0].detalhes).toEqual({ bytes: expect.any(Number), sha256: resumo, manifesto: false });
    expect(JSON.stringify(auditoria.rows[0].detalhes)).not.toContain('base.zip');
    const anterior = await banco.query(
      "SELECT motivo_descarte FROM importacao.carga WHERE situacao = 'descartada' ORDER BY iniciada_em LIMIT 1",
    );
    expect(anterior.rows[0].motivo_descarte).toBe('substituida');
  });

  it('apaga o pacote na recusa e, ao subir a API, o arquivo que não é de conferência em andamento', async () => {
    const recusado = await escreverZipSintetico(
      pasta.caminho('p1.zip'),
      comNomeForaDaLista(arquivosBase18({ servidores: 5 })),
      { metodo: 8 },
    );
    const resposta = await amb.enviarPacote(recusado, { dataCorte: DATA_CORTE });
    expect(resposta.status, resposta.corpo).toBe(422);
    expect(await readdir(amb.diretorioPacotes())).toEqual([]);
    await writeFile(path.join(amb.diretorioPacotes(), `${randomUUID()}.zip`), 'resto ficticio');
    await writeFile(path.join(amb.diretorioPacotes(), 'outro.tmp'), 'resto ficticio');
    await amb.servico().reiniciar();
    expect(await readdir(amb.diretorioPacotes())).toEqual([]);
  });

  it('recusa sem o tipo (415), acima do limite (413) e com o corpo cortado no primeiro byte acima', async () => {
    const semTipo = await amb.enviarPacote(pacote, { dataCorte: DATA_CORTE, tipoConteudo: 'application/zip' });
    expect(semTipo.status, semTipo.corpo).toBe(415);
    const grande = await new Promise<number | undefined>((resolve, reject) => {
      const sessao = amb.sessao();
      const pedido = http.request(
        {
          host: '127.0.0.1',
          port: amb.servico().portaHttp,
          path: `/api/v1/admin/importacoes?dataCorte=${DATA_CORTE}`,
          method: 'POST',
          agent: false,
          headers: {
            Origin: origemTeste,
            Cookie: sessao.cookie,
            'X-CSRF-Token': sessao.csrf,
            'Content-Type': 'application/octet-stream',
            'Content-Length': 3 * 1024 ** 3 + 1,
          },
        },
        (resposta) => {
          resposta.resume();
          resolve(resposta.statusCode);
          pedido.destroy();
        },
      );
      pedido.once('error', reject);
      pedido.flushHeaders();
    });
    expect(grande).toBe(413);
    const pasta2 = await pastaTemporariaZip();
    try {
      const fluxo = Readable.from([Buffer.alloc(600), Buffer.alloc(600)]);
      await expect(receberPacote(fluxo, pasta2.pasta, randomUUID(), 1000)).rejects.toMatchObject({ status: 413 });
      expect(await readdir(pasta2.pasta)).toEqual([]);
    } finally {
      await pasta2.remover();
    }
  });

  it('responde 403 sem a liberação e sem a configuração, e aos perfis que não são administrador', async () => {
    const configuracao = amb.servico().config;
    for (const [importacao, motivo] of [
      [{ ...configuracao.importacao, base18Liberada: false }, 'nao_liberada'],
      [undefined, 'nao_configurada'],
    ] as const) {
      const servico = new ImportacoesService(
        amb.servico().pool,
        { ...configuracao, importacao } as Configuracao,
        {} as never,
      );
      await expect(servico.enviar({} as never, {} as never, DATA_CORTE)).rejects.toMatchObject({
        status: 403,
        dados: { motivo },
      });
    }
    for (const papel of ['analista', 'coordenador'] as const) {
      const resposta = await amb.enviarPacote(pacote, { dataCorte: DATA_CORTE, usuario: papel });
      expect(resposta.status, `${papel}: ${resposta.corpo}`).toBe(403);
      const lista = await amb
        .servico()
        .requisitar({ metodo: 'GET', rota: 'admin/importacoes', sessao: amb.sessao(papel) });
      expect(lista.status).toBe(403);
    }
  });

  it('lista e detalha pelos schemas do contrato; 404 para id inexistente e 400 para id que não é UUID', async () => {
    const servico = amb.servico();
    const lista = await servico.requisitar({ metodo: 'GET', rota: 'admin/importacoes?limite=2', sessao: amb.sessao() });
    expect(lista.status, lista.corpo).toBe(200);
    const pagina = paginaImportacoesSchema.parse(JSON.parse(lista.corpo));
    expect(pagina.itens).toHaveLength(2);
    expect(pagina.proximoCursor).not.toBeNull();
    const seguinte = await servico.requisitar({
      metodo: 'GET',
      rota: `admin/importacoes?limite=50&cursor=${encodeURIComponent(String(pagina.proximoCursor))}`,
      sessao: amb.sessao(),
    });
    expect(paginaImportacoesSchema.parse(JSON.parse(seguinte.corpo)).itens.length).toBeGreaterThan(0);
    const detalhe = await amb.detalhe(pagina.itens[0].id);
    expect(detalhe.modo).toBe('completa');
    const inexistente = await servico.requisitar({
      metodo: 'GET',
      rota: `admin/importacoes/${randomUUID()}`,
      sessao: amb.sessao(),
    });
    expect(inexistente.status).toBe(404);
    const invalido = await servico.requisitar({ metodo: 'GET', rota: 'admin/importacoes/abc', sessao: amb.sessao() });
    expect(invalido.status).toBe(400);
    const auditoria = await servico.banco.query(
      "SELECT count(*)::int AS total FROM seguranca.auditoria WHERE acao = 'importacoes_consultadas'",
    );
    expect(auditoria.rows[0].total).toBeGreaterThan(0);
  });
});
