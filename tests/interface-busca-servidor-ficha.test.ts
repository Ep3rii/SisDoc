// Busca de servidor pela tela (spec 001): faixa fixa, as 5 abas da ficha e os históricos funcional e
// financeiro. Dados exclusivamente sintéticos.
import type { Page } from 'playwright';
import { beforeEach, describe, expect, it } from 'vitest';
import { buscarServidor, mascaras, pessoas, prepararBuscaServidor } from './apoio/busca-servidor-simulada.js';
import { consultaReferenciaValida } from './apoio/consulta-referencia';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { usarPreviaWeb } from './apoio/previa-web.js';

describe('busca de servidor por CPF, matrícula e nome com API fictícia', () => {
  const previa = usarPreviaWeb();
  const tela = prepararBuscaServidor(previa);
  let pagina: Page;
  beforeEach(() => ({ pagina } = tela));
  const buscar = (campo: ReturnType<Page['getByRole']>, termo: string) => buscarServidor(pagina, campo, termo);

  // Fatia 7 (T120; FR-007, FR-008, FR-009; US1 cena 3).
  it('monta a faixa fixa e as 5 abas; filtra o funcional por Férias com rótulos legíveis e agrupa o financeiro sem somatório', async () => {
    const consultas: URLSearchParams[] = [];
    const funcional = [
      {
        id: '1',
        campos: {
          tipo: 'FERIAS',
          data_inicio: '2023-01-10',
          data_fim: '2023-02-08',
          dias: '30',
          codigo_ocorrencia: null,
          portaria: '12/2023',
          aquisitivo_inicio: '2021-03-01',
          aquisitivo_fim: '2022-02-28',
          situacao: 'GOZADAS',
          terco_constitucional: 'S',
          evento_setor: null,
          evento_cargo: null,
          evento_referencia: null,
          evento_jornada_semanal: null,
          descricao: null,
          observacao: null,
        },
      },
      {
        id: '2',
        campos: {
          tipo: 'FALTA',
          data_inicio: '2023-05-02',
          data_fim: '2023-05-02',
          dias: '1',
          codigo_ocorrencia: 'F01',
          portaria: null,
          aquisitivo_inicio: null,
          aquisitivo_fim: null,
          situacao: null,
          terco_constitucional: null,
          evento_setor: null,
          evento_cargo: null,
          evento_referencia: null,
          evento_jornada_semanal: null,
          descricao: 'Falta fictícia',
          observacao: null,
        },
      },
      {
        id: '3',
        campos: {
          tipo: 'LICENCA_PREMIO',
          data_inicio: '2023-08-01',
          data_fim: '2023-10-29',
          dias: '90',
          codigo_ocorrencia: null,
          portaria: '40/2023',
          aquisitivo_inicio: null,
          aquisitivo_fim: null,
          situacao: null,
          terco_constitucional: null,
          evento_setor: null,
          evento_cargo: null,
          evento_referencia: null,
          evento_jornada_semanal: null,
          descricao: null,
          observacao: null,
        },
      },
      {
        id: '4',
        campos: {
          tipo: 'FERIAS',
          data_inicio: '2024-01-15',
          data_fim: '2024-01-29',
          dias: '15',
          codigo_ocorrencia: null,
          portaria: null,
          aquisitivo_inicio: '2022-03-01',
          aquisitivo_fim: '2023-02-28',
          situacao: 'PARCIAL',
          terco_constitucional: 'N',
          evento_setor: null,
          evento_cargo: null,
          evento_referencia: null,
          evento_jornada_semanal: null,
          descricao: null,
          observacao: null,
        },
      },
    ];
    const financeiro = ['SALARIO', 'COMISSAO', 'VANTAGEM'].map((tipo, i) => ({
      id: String(10 + i),
      campos: {
        tipo,
        data_inicio: `2024-0${i + 1}-01`,
        data_fim: null,
        referencia: 'R1',
        vigencia_tabela: null,
        codigo: `C${i}`,
        simbolo: null,
        descricao: `Rubrica fictícia ${i + 1}`,
        valor: ['1234.50', '987.00', '15000.05'][i],
        observacao: null,
      },
    }));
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
        const filtro = consulta.get('tipoRegistro');
        const fonte = consulta.get('tipo') === 'historico_financeiro' ? financeiro : funcional;
        const registros = fonte.filter((registro) => !filtro || registro.campos.tipo === filtro);
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            pessoaId: pessoas[0],
            vinculoId: pessoas[0],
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
            registros,
            proximoCursor: null,
          }),
        });
      },
    );
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    // Faixa fixa: nome, CPF mascarado (D8), vínculo, Nova DOF, Nova DTC ▾ e "a partir da última emitida".
    const faixa = pagina.locator('.faixa-ficha');
    expect(await faixa.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
    expect(await faixa.innerText()).toContain(mascaras[0]);
    expect(await faixa.getByRole('combobox', { name: 'Vínculo', exact: true }).inputValue()).toBe(pessoas[0]);
    for (const nome of ['Nova DOF', 'Nova DTC', 'Nova DOF a partir da última emitida']) {
      expect(await faixa.getByRole('button', { name: nome, exact: true }).isEnabled(), nome).toBe(true);
    }
    await faixa.getByRole('button', { name: 'Nova DTC', exact: true }).click();
    const tipos = faixa.getByRole('group', { name: 'Tipo da nova DTC' });
    expect(await tipos.getByRole('button').allInnerTexts()).toEqual([
      'Nova DTC IPAM',
      'Nova DTC Comissionado',
      'Nova DTC INSS',
    ]);
    // LGPD: fora do cadastro completo (recolhido, lido só quando aberto), a ficha não mostra o CPF inteiro.
    const cpfFicha = cpfSintetico(920000020);
    expect(await pagina.locator('main').innerText()).not.toContain(cpfFicha);
    expect(await pagina.locator('main').innerText()).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    expect(consultas).toHaveLength(0);
    // Abas com papel tab/tablist, na ordem do FR-007; Resumo selecionada.
    const lista = pagina.getByRole('tablist', { name: 'Abas da ficha', exact: true });
    expect(await lista.getByRole('tab').allInnerTexts()).toEqual([
      'Resumo',
      'Histórico funcional',
      'Histórico financeiro',
      'Dependentes',
      'Documentos',
    ]);
    expect(await lista.getByRole('tab', { name: 'Resumo', exact: true }).getAttribute('aria-selected')).toBe('true');
    // Teclado: seta para a direita leva ao Histórico funcional; a aba vai ao endereço por replaceState.
    const entradas = await pagina.evaluate(() => history.length);
    await lista.getByRole('tab', { name: 'Resumo', exact: true }).focus();
    await pagina.keyboard.press('ArrowRight');
    await expect
      .poll(() => new URL(pagina.url()).hash)
      .toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}&aba=funcional`);
    expect(await pagina.evaluate(() => history.length)).toBe(entradas);
    expect(await pagina.evaluate(() => document.activeElement?.textContent)).toBe('Histórico funcional');
    const painelFuncional = pagina.getByRole('tabpanel', { name: 'Histórico funcional', exact: true });
    await painelFuncional.getByRole('cell', { name: 'Licença-prêmio', exact: true }).waitFor();
    expect(consultas.at(-1)?.get('tipo')).toBe('historico_funcional');
    expect(consultas.at(-1)?.has('tipoRegistro')).toBe(false);
    // Filtro "Férias": o código gravado vai à API (o dado não muda); a tela mostra só os registros de férias.
    await painelFuncional
      .getByRole('combobox', { name: 'Tipo de registro', exact: true })
      .selectOption({ label: 'Férias' });
    await expect.poll(() => consultas.at(-1)?.get('tipoRegistro')).toBe('FERIAS');
    await expect.poll(() => painelFuncional.locator('tbody tr').count()).toBe(2);
    const cabecalhos = await painelFuncional.getByRole('columnheader').allInnerTexts();
    expect(cabecalhos[0]).toBe('Data de início');
    for (const rotulo of ['Data de fim', 'Tipo de registro', 'Dias', 'Terço constitucional', 'Situação das férias'])
      expect(cabecalhos).toContain(rotulo);
    expect(cabecalhos).not.toContain('Código da ocorrência');
    expect(await painelFuncional.locator('tbody tr').allInnerTexts()).toEqual([
      expect.stringContaining('10/01/2023'),
      expect.stringContaining('15/01/2024'),
    ]);
    expect(await painelFuncional.getByRole('cell', { name: 'Férias', exact: true }).count()).toBe(2);
    expect(await painelFuncional.getByRole('cell', { name: 'Sim', exact: true }).count()).toBe(1);
    expect(await painelFuncional.getByRole('cell', { name: 'Gozadas', exact: true }).count()).toBe(1);
    expect(await painelFuncional.innerText()).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b|FERIAS|terco_constitucional/);
    // A tabela larga rola no próprio contêiner, com a primeira coluna fixa.
    const contêiner = painelFuncional.locator('.tabela-historico');
    expect(await contêiner.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
    expect(
      await contêiner
        .locator('tbody tr td')
        .first()
        .evaluate((el) => getComputedStyle(el).position),
    ).toBe('sticky');
    // Financeiro: grupos Salário, Comissão e Vantagem, em R$, sem somatório (FR-009).
    await lista.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
    const painelFinanceiro = pagina.getByRole('tabpanel', { name: 'Histórico financeiro', exact: true });
    for (const [grupo, valor] of [
      ['Salário', 'R$ 1.234,50'],
      ['Comissão', 'R$ 987,00'],
      ['Vantagem', 'R$ 15.000,05'],
    ] as const) {
      const secao = painelFinanceiro.getByRole('region', { name: grupo, exact: true });
      await secao.getByRole('cell', { name: valor, exact: true }).waitFor();
    }
    expect(
      consultas
        .filter((c) => c.get('tipo') === 'historico_financeiro')
        .map((c) => c.get('tipoRegistro'))
        .sort(),
    ).toEqual(['COMISSAO', 'SALARIO', 'VANTAGEM']);
    expect(await painelFinanceiro.innerText()).not.toMatch(/total|soma|subtotal/i);
    await lista.getByRole('tab', { name: 'Dependentes', exact: true }).click();
    await pagina
      .getByRole('tabpanel', { name: 'Dependentes', exact: true })
      .getByText('Nenhum dependente cadastrado.')
      .waitFor();
    await lista.getByRole('tab', { name: 'Documentos', exact: true }).click();
    await pagina.getByRole('region', { name: 'Documentos deste servidor' }).waitFor();
    // F5 mantém pessoa, vínculo e aba (US1 cena 4); o endereço só tem identificadores.
    await lista.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
    await pagina.reload();
    await pagina.getByRole('tab', { name: 'Histórico financeiro', exact: true, selected: true }).waitFor();
    await pagina
      .getByRole('tabpanel', { name: 'Histórico financeiro', exact: true })
      .getByRole('cell', { name: 'R$ 987,00', exact: true })
      .waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}&aba=financeiro`);
    expect(await pagina.title()).toBe('Ficha do servidor · SisDoc');
  });
});
