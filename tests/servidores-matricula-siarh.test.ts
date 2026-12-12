// Spec 003, fatia 1 (T010; FR-010; data-model.md, seção 6): a matrícula do SIARH é guardada por vínculo, buscável e
// mostrada como "matrícula 2" na ficha; sem ela, continua valendo a matrícula 2 da matrícula, como hoje.
// Instalação descartável com pessoas, CPFs e matrículas fictícios.
import type { DetalheServidor, PaginaBuscaServidores } from '@sisdoc/contratos';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cpfSintetico } from './apoio/dados-sinteticos';
import { inserirFonteSintetica, type FonteSintetica } from './apoio/fonte-sintetica';
import { iniciarServicoDescartavel, type ServicoDescartavel, type SessaoTeste } from './apoio/servico-descartavel';

describe('matrícula do SIARH por vínculo na busca e na ficha (spec 003, fatia 1)', () => {
  let servico: ServicoDescartavel;
  let sessao: SessaoTeste;
  let primeiro: FonteSintetica;
  let segundo: FonteSintetica;
  let antiga: FonteSintetica;

  beforeAll(async () => {
    servico = await iniciarServicoDescartavel('matricula-siarh');
    sessao = (await servico.criarUsuario('analista', 'analista')).sessao;
    const { banco, protetor } = servico;
    primeiro = await inserirFonteSintetica(banco, protetor, {
      nome: 'Pessoa Dois Vínculos',
      cpf: cpfSintetico(31),
      matricula: '9001',
    });
    segundo = await inserirFonteSintetica(banco, protetor, {
      nome: 'Pessoa Dois Vínculos',
      cpf: cpfSintetico(31),
      matricula: '9001',
      numeroVinculo: 2,
      pessoaId: primeiro.pessoaId,
    });
    antiga = await inserirFonteSintetica(banco, protetor, {
      nome: 'Pessoa Matrícula Antiga',
      cpf: cpfSintetico(32),
      matricula: '9002',
    });
    await banco.query("UPDATE nucleo.vinculo SET matricula_siarh = '7000001' WHERE id = $1", [primeiro.vinculoId]);
    await banco.query("UPDATE nucleo.vinculo SET matricula_siarh = '7000002' WHERE id = $1", [segundo.vinculoId]);
    await banco.query("UPDATE nucleo.matricula SET matricula_2 = 'M2-FICTICIA' WHERE matricula = '9002'");
  }, 180_000);

  afterAll(async () => {
    await servico?.encerrar();
  });

  async function buscar(termo: string, tipo?: string): Promise<PaginaBuscaServidores> {
    const rota = `servidores?q=${encodeURIComponent(termo)}${tipo ? `&tipo=${tipo}` : ''}`;
    const resposta = await servico.requisitar({ metodo: 'GET', rota, sessao });
    expect(resposta.status, resposta.corpo).toBe(200);
    return JSON.parse(resposta.corpo) as PaginaBuscaServidores;
  }

  async function detalhe(pessoaId: string): Promise<DetalheServidor> {
    const resposta = await servico.requisitar({ metodo: 'GET', rota: `servidores/${pessoaId}/ficha`, sessao });
    expect(resposta.status, resposta.corpo).toBe(200);
    return JSON.parse(resposta.corpo) as DetalheServidor;
  }

  it('a busca pela matrícula do SIARH acha o vínculo dela e não o outro vínculo da mesma pessoa', async () => {
    for (const tipo of [undefined, 'matricula']) {
      expect((await buscar('7000001', tipo)).itens.map((item) => item.vinculoId)).toEqual([primeiro.vinculoId]);
      expect((await buscar('7000002', tipo)).itens.map((item) => item.vinculoId)).toEqual([segundo.vinculoId]);
    }
  });

  it('a ficha mostra a matrícula do SIARH dos vínculos como matrícula 2', async () => {
    const ficha = await detalhe(primeiro.pessoaId);
    expect(ficha.matriculas.map((item) => [item.matricula, item.matricula2])).toEqual([['9001', '7000001 / 7000002']]);
    await servico.banco.query('UPDATE nucleo.vinculo SET matricula_siarh = NULL WHERE id = $1', [segundo.vinculoId]);
    expect((await detalhe(primeiro.pessoaId)).matriculas[0].matricula2).toBe('7000001');
    await servico.banco.query("UPDATE nucleo.vinculo SET matricula_siarh = '7000002' WHERE id = $1", [
      segundo.vinculoId,
    ]);
  });

  it('sem matrícula do SIARH, continua valendo a matrícula 2 da matrícula, na busca e na ficha', async () => {
    expect((await buscar('M2-FICTICIA')).itens.map((item) => item.vinculoId)).toEqual([antiga.vinculoId]);
    expect((await detalhe(antiga.pessoaId)).matriculas[0].matricula2).toBe('M2-FICTICIA');
  });

  it('termo que não é matrícula de ninguém não traz resultado', async () => {
    expect((await buscar('7999999')).itens).toEqual([]);
    expect((await buscar('7999999', 'matricula')).itens).toEqual([]);
  });
});
