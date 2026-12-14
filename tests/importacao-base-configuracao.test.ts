// Bloco `importacao` de aplicacao.json (spec 003, T032; contracts/configuracao.md, seção 1). Configuração e
// instalação descartáveis, numa pasta temporária; nada toca a Produção.
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { configuracaoImportacaoSchema, configuracaoSchema } from '@sisdoc/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { carregarConfiguracao } from '../apps/api/dist/configuracao.js';
import { diretorioTemporarioAscii } from './apoio/instalacao-descartavel';
import { iniciarServicoDescartavel, type ServicoDescartavel } from './apoio/servico-descartavel';

const base = {
  porta: 3443,
  banco: { host: '127.0.0.1', porta: 5432, nome: 'nao_conectar', usuario: 'ficticio', senha: 'ficticia' },
  proxy: { origemPublica: 'https://localhost' },
  chaves: { cifra: randomBytes(32).toString('base64'), hmac: randomBytes(32).toString('base64') },
};

describe('Configuração da importação da base (bloco importacao)', () => {
  let temporario = '';

  beforeAll(async () => {
    temporario = await mkdtemp(path.join(diretorioTemporarioAscii(), 'sisdoc-impcfg-'));
  });

  afterAll(async () => {
    if (path.basename(temporario).startsWith('sisdoc-impcfg-')) await rm(temporario, { recursive: true, force: true });
  });

  async function carregar(importacao: unknown) {
    const arquivo = path.join(temporario, `aplicacao-${randomBytes(4).toString('hex')}.json`);
    const pdf = path.join(temporario, 'pdf');
    await writeFile(arquivo, JSON.stringify({ ...base, pdf: { diretorio: pdf }, importacao }), 'utf8');
    return carregarConfiguracao(arquivo);
  }

  it('aceita os padrões do contrato e recusa as faixas e os campos fora dele', () => {
    const padrao = configuracaoImportacaoSchema.parse({ diretorioPacotes: '/var/lib/sisdoc/pacotes' });
    expect(padrao).toEqual({
      diretorioPacotes: '/var/lib/sisdoc/pacotes',
      base18Liberada: false,
      ambiente: 'producao',
      memoriaProcessoMb: 512,
      pausaEntreLotesMs: 0,
      retencaoDescartadasDias: 30,
    });
    const aceita = (bloco: Record<string, unknown>) =>
      configuracaoImportacaoSchema.safeParse({ diretorioPacotes: '/p', ...bloco }).success;
    for (const [campo, abaixo, minimo, maximo, acima] of [
      ['memoriaProcessoMb', 255, 256, 2048, 2049],
      ['pausaEntreLotesMs', -1, 0, 5000, 5001],
      ['retencaoDescartadasDias', 29, 30, 365, 366],
    ] as const) {
      expect(aceita({ [campo]: abaixo }), `${campo} ${abaixo}`).toBe(false);
      expect(aceita({ [campo]: minimo }), `${campo} ${minimo}`).toBe(true);
      expect(aceita({ [campo]: maximo }), `${campo} ${maximo}`).toBe(true);
      expect(aceita({ [campo]: acima }), `${campo} ${acima}`).toBe(false);
    }
    expect(aceita({ ambiente: 'teste' })).toBe(true);
    expect(aceita({ ambiente: 'homologacao' })).toBe(false);
    expect(aceita({ desconhecido: true })).toBe(false);
    expect(configuracaoImportacaoSchema.safeParse({}).success).toBe(false);
    expect(configuracaoSchema.safeParse(base).success).toBe(true);
  });

  it('exige diretório de pacotes absoluto, fora do repositório e fora do diretório de PDF', async () => {
    const fora = path.join(temporario, 'pacotes');
    await expect(carregar({ diretorioPacotes: fora })).resolves.toMatchObject({
      importacao: { diretorioPacotes: fora, base18Liberada: false },
    });
    await expect(carregar({ diretorioPacotes: 'pacotes' })).rejects.toThrow('diretório de pacotes');
    await expect(carregar({ diretorioPacotes: path.join(process.cwd(), 'pacotes') })).rejects.toThrow(
      'diretório de pacotes',
    );
    await expect(carregar({ diretorioPacotes: path.join(temporario, 'pdf', 'pacotes') })).rejects.toThrow(
      'diretório de pacotes',
    );
    await expect(carregar({ diretorioPacotes: fora, memoriaProcessoMb: 4096 })).rejects.toThrow(
      'incompleta ou inválida',
    );
  });

  describe('sem o bloco', () => {
    let servico: ServicoDescartavel;

    beforeAll(async () => {
      servico = await iniciarServicoDescartavel('impsemcfg');
    }, 300_000);

    afterAll(async () => {
      await servico?.encerrar();
    }, 120_000);

    it('o serviço sobe e a importação aparece como não configurada', async () => {
      expect(servico.config.importacao).toBeUndefined();
      const admin = await servico.criarUsuario('admin', 'admin');
      const lista = await servico.requisitar({ metodo: 'GET', rota: 'admin/importacoes', sessao: admin.sessao });
      expect(lista.status, lista.corpo).toBe(200);
      expect(JSON.parse(lista.corpo)).toEqual({ itens: [], proximoCursor: null });
      const envio = await servico.requisitar({
        metodo: 'POST',
        rota: 'admin/importacoes?dataCorte=2025-12-31',
        sessao: admin.sessao,
      });
      expect(envio.status, envio.corpo).toBe(403);
      expect(JSON.parse(envio.corpo)).toMatchObject({ motivo: 'nao_configurada' });
    });
  });
});
