// Busca de servidor pela tela (spec 001): resultados agrupados por pessoa e troca de vínculo sem releitura
// do que está oculto. Dados exclusivamente sintéticos.
import { mascararCpf } from '@sisdoc/contratos';
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  buscarServidor,
  mascaras,
  pessoas,
  prepararBuscaServidor,
  type SimulacaoBusca,
} from './apoio/busca-servidor-simulada.js';
import { consultaReferenciaValida } from './apoio/consulta-referencia';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { usarPreviaWeb } from './apoio/previa-web.js';

describe('busca de servidor por CPF, matrícula e nome com API fictícia', () => {
  const previa = usarPreviaWeb();
  const tela = prepararBuscaServidor(previa);
  let endereco: string;
  let pagina: Page;
  let sim: SimulacaoBusca;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, sim } = tela));
  const buscar = (campo: ReturnType<Page['getByRole']>, termo: string) => buscarServidor(pagina, campo, termo);

  // Fatia 7 (T120; FR-006): resultados agrupados por pessoa, com o CPF mascarado e os vínculos como etiquetas.
  it('agrupa os resultados por pessoa, com o CPF mascarado e os vínculos como etiquetas que abrem a ficha no vínculo', async () => {
    const segundoVinculo = 'cccccccc-0000-4000-8000-000000000002';
    await pagina.route(
      (url) => url.pathname === '/api/v1/servidores',
      (rota) => {
        sim.buscas.push(new URL(rota.request().url()).searchParams);
        const base = { orgao: 'Órgão fictício', situacao: 'ATIVO', cargo: 'Cargo fictício' };
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            itens: [
              {
                ...base,
                pessoaId: pessoas[0],
                vinculoId: pessoas[0],
                nome: 'Pessoa fictícia 1',
                cpfMascarado: mascaras[0],
                matricula: '15-1',
                numeroVinculo: 1,
              },
              {
                ...base,
                pessoaId: pessoas[0],
                vinculoId: segundoVinculo,
                nome: 'Pessoa fictícia 1',
                cpfMascarado: mascaras[0],
                matricula: '15-1',
                numeroVinculo: 2,
                cargo: 'Outro cargo fictício',
                situacao: 'INATIVO',
              },
              {
                ...base,
                pessoaId: pessoas[1],
                vinculoId: pessoas[1],
                nome: 'Pessoa fictícia 2',
                cpfMascarado: mascaras[1],
                matricula: '15-2',
                numeroVinculo: 1,
              },
            ],
            proximoCursor: null,
          }),
        });
      },
    );
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    const linhas = pagina.locator('.tabela tbody tr');
    // Uma linha por pessoa, com as duas etiquetas de vínculo na mesma linha.
    expect(await linhas.count()).toBe(2);
    const primeira = linhas.filter({ hasText: 'Pessoa fictícia 1' });
    expect(await primeira.getByRole('cell', { name: mascaras[0], exact: true }).count()).toBe(1);
    expect(await primeira.getByRole('button').count()).toBe(2);
    expect(await primeira.innerText()).toContain('15-1 · vínculo 2 · Outro cargo fictício · INATIVO');
    await pagina.getByText('2 pessoas nesta página', { exact: false }).waitFor();
    expect(await pagina.locator('main').innerText()).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    await primeira
      .getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1, matrícula 15-1, vínculo 2/ })
      .click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${segundoVinculo}`);
  });

  // Revisão da fatia 7 (princípio VII; D8): a troca de vínculo não relê, em segundo plano, históricos ocultos nem o cadastro
  // completo recolhido; o cadastro só lê o vínculo escolhido; o CPF do dependente aparece mascarado.
  it('não relê históricos ocultos nem o cadastro completo recolhido na troca de vínculo e mascara o CPF do dependente', async () => {
    const segundo = 'cccccccc-0000-4000-8000-000000000002';
    const cpfDependente = cpfSintetico(920000099);
    const cpfDependentePontuado = `${cpfDependente.slice(0, 3)}.${cpfDependente.slice(3, 6)}.${cpfDependente.slice(6, 9)}-${cpfDependente.slice(9)}`;
    const consultas: URLSearchParams[] = [];
    const vinculoFicha = (id: string, numeroVinculo: number) => ({
      id,
      numeroVinculo,
      situacao: 'ATIVO',
      categoria: null,
      regimeJuridico: 'ESTATUTARIO',
      tipoVinculo: null,
      cargo: `Cargo fictício ${numeroVinculo}`,
      classe: null,
      nivel: null,
      referencia: 'UNICA',
      setor: null,
      orgao: 'Órgão fictício',
      unidadeExercicio: null,
      turno: null,
      jornadaSemanal: null,
      admissao: '2020-01-01',
      desligamento: null,
    });
    await pagina.route(
      (url) => url.pathname === `/api/v1/servidores/${pessoas[0]}/ficha`,
      (rota) =>
        rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            pessoa: { id: pessoas[0], nome: 'Pessoa fictícia 1', cpf: cpfSintetico(920000020) },
            matriculas: [
              {
                matricula: '15-1',
                matricula2: null,
                vinculos: [vinculoFicha(pessoas[0], 1), vinculoFicha(segundo, 2)],
              },
            ],
            dependentes: [
              {
                seq: 1,
                nome: 'Dependente fictício',
                cpf: cpfDependente,
                parentesco: 'FILHO',
                dataNascimento: '2010-05-01',
              },
            ],
            totalVinculos: 2,
            totalHistoricoFuncional: 0,
          }),
        }),
    );
    await pagina.route(
      (url) => url.pathname === `/api/v1/servidores/${pessoas[0]}/referencias`,
      (rota) => {
        const url = rota.request().url();
        const consulta = new URL(url).searchParams;
        consultas.push(consulta);
        if (!consultaReferenciaValida(url))
          return rota.fulfill({
            status: 400,
            contentType: 'application/json',
            body: '{"detail":"Consulta inválida."}',
          });
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            pessoaId: pessoas[0],
            vinculoId: consulta.get('vinculoId'),
            revisaoPessoa: '1',
            revisaoVinculo: '1',
            cadastro: {
              nome: 'Pessoa fictícia 1',
              cpf: cpfSintetico(920000020),
              nascimento: null,
              nomeMae: null,
              nomePai: null,
              pisPasep: null,
              rgNumero: null,
              rgOrgao: null,
              rgExpedicao: null,
              tituloEleitor: null,
              endereco: null,
              matricula: '15-1',
              numeroVinculo: 1,
              situacao: 'ATIVO',
              regimeJuridico: null,
              cargo: null,
              classe: null,
              nivel: null,
              referencia: null,
              setor: null,
              orgaoCodigo: null,
              orgao: null,
              admissao: '2020-01-01',
              desligamento: null,
            },
            pessoa: { Nome: 'Pessoa fictícia 1' },
            registros: [],
            proximoCursor: null,
          }),
        });
      },
    );
    const tiposDo = (vinculoId: string) =>
      consultas
        .filter((c) => c.get('vinculoId') === vinculoId)
        .map((c) => c.get('tipo'))
        .sort();
    const hash = () => new URL(pagina.url()).hash;
    // Aberta sem vínculo escolhido (pessoa com dois): o cadastro completo pede a escolha, sem ler um vínculo que o operador não escolheu.
    await pagina.goto(`${endereco}#/servidor/${pessoas[0]}`);
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    const seletor = pagina.locator('.faixa-ficha').getByRole('combobox', { name: 'Vínculo', exact: true });
    expect(await seletor.inputValue()).toBe('');
    const resumo = pagina.getByRole('tabpanel', { name: 'Resumo', exact: true });
    const cadastro = resumo.locator('summary').filter({ hasText: 'Cadastro completo' });
    await cadastro.click();
    const pedeEscolha = resumo.getByText('Escolha o vínculo na faixa acima para ver o cadastro completo.', {
      exact: true,
    });
    await pedeEscolha.waitFor();
    // Recolhido, o bloco desmonta (o evento toggle chega depois do clique: espera a tela processá-lo).
    await cadastro.click();
    await expect.poll(() => pedeEscolha.count()).toBe(0);
    await seletor.selectOption(pessoas[0]);
    await expect.poll(hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    // Vínculo 1: abre os dois históricos, volta ao Resumo, abre e recolhe o cadastro completo.
    const lista = pagina.getByRole('tablist', { name: 'Abas da ficha', exact: true });
    const painelFuncional = pagina.getByRole('tabpanel', { name: 'Histórico funcional', exact: true });
    const painelFinanceiro = pagina.getByRole('tabpanel', { name: 'Histórico financeiro', exact: true });
    await lista.getByRole('tab', { name: 'Histórico funcional', exact: true }).click();
    await painelFuncional.getByText('Nenhum registro de histórico funcional neste vínculo.', { exact: true }).waitFor();
    await lista.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
    for (const grupo of ['salário', 'comissão', 'vantagem']) {
      await painelFinanceiro.getByText(`Nenhum registro de ${grupo} neste vínculo.`, { exact: true }).waitFor();
    }
    await lista.getByRole('tab', { name: 'Resumo', exact: true }).click();
    await cadastro.click();
    await resumo.locator('.dados-servidor').waitFor();
    await cadastro.click();
    await expect.poll(() => resumo.locator('.dados-servidor').count()).toBe(0);
    expect(tiposDo(pessoas[0])).toEqual([
      'dependentes',
      'historico_financeiro',
      'historico_financeiro',
      'historico_financeiro',
      'historico_funcional',
    ]);
    expect(consultas).toHaveLength(5);
    // Troca para o vínculo 2 no Resumo: nenhuma consulta de referências (abas ocultas e cadastro recolhido não releem).
    await seletor.selectOption(segundo);
    await expect.poll(hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${segundo}`);
    // Dependentes (sem leitura): CPF do dependente parcialmente mascarado (D8), nunca completo.
    await lista.getByRole('tab', { name: 'Dependentes', exact: true }).click();
    const painelDependentes = pagina.getByRole('tabpanel', { name: 'Dependentes', exact: true });
    await painelDependentes.getByRole('cell', { name: 'Dependente fictício', exact: true }).waitFor();
    expect(await painelDependentes.getByRole('cell', { name: mascararCpf(cpfDependente), exact: true }).count()).toBe(
      1,
    );
    const textoDependentes = await painelDependentes.innerText();
    expect(textoDependentes).not.toContain(cpfDependente);
    expect(textoDependentes).not.toContain(cpfDependentePontuado);
    // Documentos lê a própria lista: a resposta dela chega depois de qualquer leitura disparada pela troca de vínculo.
    const documentos = pagina.waitForResponse(
      (r) => new URL(r.url()).pathname === `/api/v1/servidores/${pessoas[0]}/documentos`,
    );
    await lista.getByRole('tab', { name: 'Documentos', exact: true }).click();
    await documentos;
    expect(tiposDo(segundo)).toEqual([]);
    expect(consultas).toHaveLength(5);
    // Cada histórico só lê o vínculo novo quando volta a ser exibido; o cadastro, quando é aberto de novo.
    await lista.getByRole('tab', { name: 'Histórico funcional', exact: true }).click();
    await expect.poll(() => tiposDo(segundo)).toEqual(['historico_funcional']);
    await painelFuncional.getByText('Nenhum registro de histórico funcional neste vínculo.', { exact: true }).waitFor();
    await lista.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
    await expect
      .poll(() => tiposDo(segundo))
      .toEqual(['historico_financeiro', 'historico_financeiro', 'historico_financeiro', 'historico_funcional']);
    await lista.getByRole('tab', { name: 'Resumo', exact: true }).click();
    await cadastro.click();
    await resumo.locator('.dados-servidor').waitFor();
    expect(tiposDo(segundo)).toEqual([
      'dependentes',
      'historico_financeiro',
      'historico_financeiro',
      'historico_financeiro',
      'historico_funcional',
    ]);
    expect(consultas).toHaveLength(10);
  });
});
