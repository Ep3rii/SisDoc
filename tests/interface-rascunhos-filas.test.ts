// Interface de rascunhos com API sintética: rascunho antigo, nome da DOF por extenso e selos e filtros das filas.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { solicitarCalculoDofSchema } from '@sisdoc/contratos';
import { motivoDe } from './apoio/acessibilidade.js';
import { abrirRascunho, menu, selecionarAba } from './apoio/rascunhos-navegacao.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import {
  coordenadorId,
  documentoId,
  emissaoOrigemId,
  matricula,
  pessoaId,
  responder,
  resultadoSintetico,
  semearRascunho,
  type Simulacao,
  usuarioId,
  vinculoId,
} from './apoio/rascunhos-dados.js';
import { prepararRascunhos } from './apoio/rascunhos-simulacao.js';

describe('interface de rascunhos com API sintética', () => {
  const previa = usarPreviaWeb();
  const tela = prepararRascunhos(previa);
  let endereco: string;
  let pagina: Page;
  let estado: Simulacao;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, estado } = tela));

  // Fatia 10 (T154; US2 cena 5; FR-014): rascunho criado na versão anterior abre no assistente sem perda.
  it('abre sem perda um rascunho antigo com ano civil, acumulado anterior, ajustes do cadastro, textos e processo', async () => {
    const calculo = solicitarCalculoDofSchema.parse({
      pessoaId,
      vinculoId,
      inicio: '1990-01-01',
      fim: '1992-12-31',
      confirmacaoDados: true,
      acumuladoAnterior: { ts: 12, pf: 3, origem: 'DOF/2018/4' },
      ajustesCadastro: { nome: 'Nome ajustado antigo' },
      anos: [1990, 1991, 1992].map((ano, indice) => ({
        ano,
        abrangencia: 'ano_civil',
        faltas: indice + 1,
        ts: 2,
        pf: 0,
        ip: 0,
        outros: 0,
        pb: 0,
        pv: 0,
        licencaPremio: indice,
      })),
    });
    const bloco = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      codigo: 'complementares' as const,
      ativo: false,
      texto: 'Texto antigo preservado',
    };
    semearRascunho(estado, usuarioId, {
      entrada: calculo,
      resultado: resultadoSintetico(calculo, '1980-01-01'),
      blocos: [bloco],
      processo: '4321/8765',
    });
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    expect(await pagina.getByLabel('Início do período').inputValue()).toBe('1990-01-01');
    expect(await pagina.getByLabel('Fim do período').inputValue()).toBe('1992-12-31');
    expect(await pagina.getByLabel('T/S acumulado antes do período').inputValue()).toBe('12');
    expect(await pagina.getByLabel('P/F acumulado antes do período').inputValue()).toBe('3');
    expect(await pagina.getByLabel('Origem do acumulado anterior').inputValue()).toBe('DOF/2018/4');
    expect(await pagina.getByLabel('Faltas em 1992').inputValue()).toBe('3');
    expect(await pagina.getByLabel('Licença-prêmio em 1991').inputValue()).toBe('1');
    expect(await pagina.getByText('lançamento anual integral', { exact: false }).count()).toBe(3);
    await pagina.getByRole('heading', { name: 'DOF — Nome ajustado antigo' }).waitFor();
    await selecionarAba(pagina, 'Texto e processo');
    expect(await pagina.getByLabel('Número do processo').inputValue()).toBe('4321/8765');
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('Texto antigo preservado');
    expect(await pagina.getByRole('checkbox', { name: 'Ativar bloco 1' }).isChecked()).toBe(false);
    // Nada mudou: sem "não salvo", sem motivo e sem gravação; os totais saem do mesmo pedido salvo.
    expect(await pagina.getByText('Tudo salvo', { exact: true }).isVisible()).toBe(true);
    expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
    expect(await pagina.locator('.barra-totais dd').first().textContent()).toBe(
      estado.rascunho?.resultado.totais.diasBrutos.toLocaleString('pt-BR'),
    );
    // Uma alteração só nos textos não reenvia o cálculo: o pedido antigo continua idêntico.
    await pagina.getByLabel('Texto do bloco 1').fill('Texto antigo revisado');
    await pagina.getByLabel('Motivo da alteração').fill('Revisão do texto');
    await pagina.keyboard.press('Control+S');
    await pagina.getByText('Rascunho salvo na revisão 3.', { exact: false }).waitFor();
    expect(Object.keys(estado.gravacoes[0]).sort()).toEqual(['blocos', 'motivo', 'revisao']);
    expect(estado.rascunho?.entrada).toEqual(calculo);
  });

  // Fatia 4 (T078a; D7, FR-033): o nome por extenso da DOF vem de uma constante única, igual ao do modelo aprovado.
  it('nomeia a DOF por extenso com "Declaração de Ocorrências Funcionais" vindo de uma constante única', async () => {
    const raiz = path.join(process.cwd(), 'apps', 'web', 'src');
    const ler = (arquivo: string) => readFileSync(path.join(raiz, arquivo), 'utf8');
    const listar = (pasta: string): string[] =>
      readdirSync(path.join(raiz, pasta), { withFileTypes: true }).flatMap((item) =>
        item.isDirectory()
          ? listar(path.join(pasta, item.name))
          : /\.tsx?$/.test(item.name)
            ? [path.join(pasta, item.name)]
            : [],
      );
    const glossario = ler('compartilhado/glossario.ts');
    expect(glossario).toContain("export const NOME_DOF = 'Declaração de Ocorrências Funcionais';");
    const comLiteral = listar('')
      .filter((arquivo) => ler(arquivo).includes('Declaração de Ocorrências Funcionais'))
      .map((arquivo) => arquivo.replaceAll('\\', '/'));
    expect(comLiteral).toEqual(['compartilhado/glossario.ts']);
    expect(listar('').filter((arquivo) => /Ocupação Funcional|ocorrências funcionais/.test(ler(arquivo)))).toEqual([]);
    for (const arquivo of [
      'dof/assistente-dof.tsx',
      'documentos/lista-documentos.tsx',
      'revisao/painel-decisao.tsx',
      'cadastro/documentos-servidor.tsx',
    ]) {
      expect(ler(arquivo), arquivo).toContain('NOME_DOF');
    }
    estado.papel = 'analista';
    semearRascunho(estado, usuarioId);
    await pagina.route(
      (url) => url.pathname === `/api/v1/servidores/${pessoaId}/documentos`,
      (rota) =>
        responder(rota, 200, {
          itens: [
            {
              id: documentoId,
              vinculoId,
              matricula,
              numeroVinculo: 1,
              tipo: 'DOF',
              situacao: 'emitido',
              atualizadoEm: '2026-01-02T12:00:00.000Z',
              numero: 'DOF/2026/7',
              emissaoId: emissaoOrigemId,
              abrivel: true,
              falhaPdf: null,
            },
          ],
          proximoCursor: null,
        }),
    );
    await pagina.goto(endereco);
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();
    expect(await pagina.locator('.subtitulo-lista').innerText()).toBe('Declaração de Ocorrências Funcionais');
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByRole('tablist', { name: 'Etapas da DOF', exact: true }).waitFor();
    expect(await pagina.locator('.editor-dof .identificador-documento').first().textContent()).toBe(
      'DOF · Declaração de Ocorrências Funcionais',
    );
    await pagina.getByRole('button', { name: 'Início', exact: true }).click();
    await pagina.getByLabel('Termo de busca').fill('Pessoa');
    await pagina.locator('.cabecalho').getByRole('button', { name: 'Buscar', exact: true }).click();
    await pagina.getByRole('button', { name: /^Abrir ficha de / }).click();
    await pagina.getByRole('tab', { name: 'Documentos', exact: true }).click();
    const linha = pagina.getByRole('row').filter({ hasText: 'DOF/2026/7' });
    await linha.waitFor();
    expect(await linha.innerText()).toContain('DOF — Declaração de Ocorrências Funcionais');
    expect(await linha.innerText()).toContain('Emitida');
  });

  // Fatia 5 (T097; US3 cena 4; FR-017; contracts/listas-documentos.md §1-§2).
  it('mostra "Devolvida por · em" e "Encaminhada a · desde", o selo dos inelegíveis sem sumir da seleção e o filtro nas filas', async () => {
    estado.papel = 'analista';
    estado.extras = 2;
    semearRascunho(estado, usuarioId);
    estado.devolucao = {
      coordenadorNome: 'Coordenador Revisor Ficticio',
      devolvidoEm: '2026-01-05T15:00:00.000Z',
      motivo: 'Motivo fictício que a lista não mostra.',
    };
    await pagina.goto(`${endereco}#/dofs/devolvidas`);
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
    expect(await pagina.locator('thead th').allTextContents()).toEqual([
      'Servidor',
      'Matrícula',
      'Autor',
      'Devolvida por · em',
      'Atualizado ↓',
    ]);
    const linha = pagina.locator('tbody tr').filter({ hasText: 'Pessoa Ficticia' });
    expect(await linha.innerText()).toContain('Coordenador Revisor Ficticio · 05/01/2026');
    expect(await pagina.locator('main').innerText()).not.toContain('Motivo fictício que a lista não mostra.');

    // Encaminhadas: a quem e desde quando.
    estado.devolucao = null;
    if (!estado.rascunho) throw new Error('Rascunho sintético ausente.');
    estado.rascunho = {
      ...estado.rascunho,
      encaminhamento: {
        destinatarioId: coordenadorId,
        destinatarioNome: 'Coordenador Ficticio',
        destinatarioDisponivel: true,
        encaminhadoEm: '2026-01-04T13:00:00.000Z',
      },
    };
    await pagina.getByRole('button', { name: /^Encaminhadas/ }).click();
    await expect
      .poll(() => pagina.locator('thead th').allTextContents())
      .toEqual(['Servidor', 'Matrícula', 'Autor', 'Encaminhada a · desde', 'Atualizado ↓']);
    expect(await linha.innerText()).toContain('Coordenador Ficticio · 04/01/2026');

    // Filtro nas filas: só os itens carregados; a contagem da aba não muda.
    await pagina.getByRole('button', { name: /^Rascunhos/ }).click();
    await expect.poll(() => pagina.locator('tbody tr').count()).toBe(2);
    expect(await pagina.locator('thead th').allTextContents()).toEqual([
      'Servidor',
      'Matrícula',
      'Autor',
      'Atualizado ↓',
    ]);
    await pagina.getByLabel('Filtrar lista carregada').fill('fictícia 02');
    await expect.poll(() => pagina.locator('tbody tr').count()).toBe(1);
    expect(await pagina.locator('tbody tr').first().innerText()).toContain('Pessoa fictícia 02');
    expect(await pagina.getByRole('button', { name: /^Rascunhos 2/ }).count()).toBe(1);
    await pagina.getByRole('button', { name: 'Limpar filtro', exact: true }).click();
    await expect.poll(() => pagina.locator('tbody tr').count()).toBe(2);

    // Conferidas: a fonte mudou depois da conferência. O selo aparece na linha e o item continua na seleção da
    // fila (fatia 11: na própria tabela), bloqueado, com o motivo ao lado (FR-017, FR-032).
    estado.rascunho = { ...estado.rascunho, encaminhamento: null };
    estado.conferido = {
      conferidoEm: '2026-01-06T12:00:00.000Z',
      conferidoPorNome: 'Operador Ficticio',
      revisaoFonte: estado.revisaoFonte,
    };
    estado.revisaoFonte += 1;
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await linha.waitFor();
    await expect.poll(() => linha.innerText()).toContain('Dados mudaram: devolver');
    const marcador = pagina.getByRole('checkbox', { name: 'Selecionar DOF de Pessoa Ficticia', exact: true });
    await marcador.waitFor();
    expect(await marcador.isDisabled()).toBe(true);
    expect(await motivoDe(marcador)).toBe('Dados mudaram: devolver');

    // Modelo sem aprovação: o selo aparece antes de abrir o documento, e a DOF conferida já abre com a emissão bloqueada.
    estado.revisaoFonte -= 1;
    estado.modeloSemAprovacao = true;
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => linha.innerText()).toContain('Emissão indisponível: modelo aguardando aprovação');
    expect(await marcador.isDisabled()).toBe(true);
    expect(await motivoDe(marcador)).toBe('Emissão indisponível: modelo aguardando aprovação');
    expect(
      await pagina.getByRole('button', { name: 'Revisar e emitir selecionadas (0)', exact: true }).isDisabled(),
    ).toBe(true);
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina
      .locator('.aviso-situacao')
      .filter({ hasText: 'Emissão indisponível: modelo aguardando aprovação' })
      .waitFor();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    expect(await pagina.getByRole('button', { name: 'Emitir DOF', exact: true }).isDisabled()).toBe(true);
    expect(estado.emissoes).toEqual([]);
  });
});
