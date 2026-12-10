// Contagem de cliques por objetivo (spec 002, quickstart roteiro 9; auditoria visual, seção 5). Playwright com API
// inteiramente fictícia: cada `click` e cada tecla de ação (Enter) conta, a partir de uma tela qualquer depois do login;
// também são contados motivos digitados, gravações (requisições que não são GET) e trocas de aba.
// Fatia 7 (T121): objetivo (a) — achar o servidor e ler os históricos em até 4 cliques; SC-003 — 20 registros do
// histórico funcional em até 2 telas de rolagem a 1366x768.
// Fatia 9 (T141a): objetivo (i) — localizar e baixar uma emissão antiga (entre mais de 200 fictícias) por número e por
// matrícula em até 3 cliques, sem o teto de 5 ou 50 emissões (SC-004).
// Fatia 10 (T155): objetivo (b) — preparar e encaminhar uma DOF a partir da ficha em até 8 cliques, no máximo 1 motivo,
// 1 gravação (mais o encaminhamento, no mesmo gesto) e nenhuma troca de aba (SC-001).
// Fatia 11 (T166): objetivo (c) — conferir ou devolver encaminhada em até 3 cliques; fila de 10 em até 15 cliques (SC-002).
// Fatia 12 (T173): objetivos (d) — preparar DTC a partir da ficha em 4 a 6 cliques, 1 tela e 1 confirmação — e (e) — corrigir
// DTC devolvida em cerca de 4 cliques, com o motivo visível (SC-008).
import type { Browser, Locator, Page } from 'playwright';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cpf, cpfPontuado, coordenador, documentoNovo, pessoas, vinculos } from './apoio/cliques-massa.js';
import { novaSimulacaoFicha, simularApiFicha, type SimulacaoFicha } from './apoio/cliques-ficha-simulada.js';
import { usarPreviaWeb } from './apoio/previa-web.js';

describe('cliques por objetivo com API fictícia', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  let pagina: Page;
  let acoes: number;
  let trocasDeAba: number;
  let sim: SimulacaoFicha;

  beforeAll(() => ({ navegador, endereco } = previa));
  beforeEach(async () => {
    pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    acoes = 0;
    trocasDeAba = 0;
    sim = novaSimulacaoFicha();
    await simularApiFicha(pagina, sim);
    // "Uma tela qualquer depois do login": a lista de DOFs.
    await pagina.goto(`${endereco}#/dofs/rascunhos`);
    await pagina.locator('#lista-documentos-titulo').waitFor();
  });
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(sim.erros).toEqual([]);
  });

  const clicar = async (alvo: Locator) => {
    acoes += 1;
    await alvo.click();
  };
  const teclar = async (alvo: Locator, tecla: string) => {
    acoes += 1;
    await alvo.press(tecla);
  };
  const trocarAba = async (nome: string) => {
    trocasDeAba += 1;
    await clicar(
      pagina.getByRole('tablist', { name: 'Abas da ficha', exact: true }).getByRole('tab', { name: nome, exact: true }),
    );
  };

  /** Lê o histórico funcional e o financeiro da ficha aberta e confere o SC-003 a 1366x768. */
  async function lerHistoricos() {
    await trocarAba('Histórico funcional');
    const painel = pagina.getByRole('tabpanel', { name: 'Histórico funcional', exact: true });
    await expect.poll(() => painel.locator('tbody tr').count()).toBe(20);
    // SC-003: do topo da página ao fim do 20º registro cabe em até 2 telas de rolagem (2 × 768 px).
    const medida = await painel
      .locator('tbody tr')
      .nth(19)
      .evaluate((linha) => ({
        fim: linha.getBoundingClientRect().bottom + window.scrollY,
        tela: window.innerHeight,
      }));
    expect(medida.tela).toBe(768);
    expect(medida.fim, `fim do 20º registro em ${medida.fim}px`).toBeLessThanOrEqual(2 * medida.tela);
    // Sem rolagem horizontal da página: a tabela larga rola no próprio contêiner.
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await trocarAba('Histórico financeiro');
    const financeiroPainel = pagina.getByRole('tabpanel', { name: 'Histórico financeiro', exact: true });
    for (const grupo of ['Salário', 'Comissão', 'Vantagem']) {
      await financeiroPainel.getByRole('region', { name: grupo, exact: true }).locator('tbody tr').nth(2).waitFor();
    }
  }

  it('objetivo (a) por nome: busca, etiqueta do vínculo e os dois históricos em até 4 cliques (SC-003 a 1366x768)', async () => {
    const campo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
    await campo.fill('Servidora fictícia');
    await teclar(campo, 'Enter');
    await clicar(pagina.getByRole('button', { name: /^Abrir ficha de Servidora fictícia 1,/ }));
    await pagina.getByRole('heading', { name: 'Servidora fictícia 1', exact: true }).waitFor();
    await lerHistoricos();
    expect({ acoes, motivos: sim.motivos, gravacoes: sim.gravacoes, trocasDeAba }).toEqual({
      acoes: 4,
      motivos: 0,
      gravacoes: [],
      trocasDeAba: 2,
    });
  });

  it.each([
    ['número', 'Número', 'N° 1P/2025'],
    ['matrícula', 'Nome, CPF ou matrícula', 'MT1'],
  ])(
    'objetivo (i) por %s: acha e baixa a primeira de 230 emissões em até 3 cliques (SC-004)',
    async (_, campoNome, valor) => {
      await clicar(
        pagina
          .getByRole('navigation', { name: 'Navegação', exact: true })
          .getByRole('button', { name: 'Documentos emitidos', exact: true }),
      );
      await pagina.getByRole('heading', { name: 'Documentos emitidos', exact: true }).waitFor();
      // A mais antiga não está entre as 25 mais recentes: sem a busca no servidor, ela não seria achada.
      await pagina.getByRole('button', { name: 'Baixar PDF da emissão N° 230P/2025', exact: true }).waitFor();
      expect(await pagina.getByRole('button', { name: 'Baixar PDF da emissão N° 1P/2025', exact: true }).count()).toBe(
        0,
      );
      const campo = pagina.getByLabel(campoNome, { exact: true });
      await campo.fill(valor);
      await teclar(campo, 'Enter');
      const baixar = pagina.getByRole('button', { name: 'Baixar PDF da emissão N° 1P/2025', exact: true });
      await baixar.waitFor();
      const download = pagina.waitForEvent('download');
      await clicar(baixar);
      expect((await download).suggestedFilename()).toBe('DOF_Servidora_emitida_1.pdf');
      expect({ acoes, motivos: sim.motivos, gravacoes: sim.gravacoes, trocasDeAba }).toEqual({
        acoes: 3,
        motivos: 0,
        gravacoes: [],
        trocasDeAba: 0,
      });
      expect(pagina.url()).not.toContain('MT1');
    },
  );

  it('objetivo (b): prepara e encaminha uma DOF a partir da ficha em até 8 cliques, sem motivo e com uma gravação (SC-001)', async () => {
    await pagina.goto(`${endereco}#/servidor/${pessoas[0]}?vinculo=${vinculos[0]}`);
    await pagina.getByRole('heading', { name: 'Servidora fictícia 1', exact: true }).waitFor();
    await clicar(pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DOF', exact: true }));
    // Lançamentos: o Início já vem da admissão; o operador digita o fim e os dias (digitar não é clique).
    expect(await pagina.getByLabel('Início do período').inputValue()).toBe('2005-03-01');
    await pagina.getByLabel('Fim do período').fill('2005-12-31');
    await pagina.getByLabel('Faltas em 2005').fill('2');
    await clicar(pagina.getByRole('checkbox', { name: 'Tratar estes 7 campos vazios como zero' }));
    await clicar(pagina.getByRole('button', { name: 'Próximo: Texto e processo', exact: true }));
    await pagina.getByLabel('Número do processo').fill('1234/2026');
    await clicar(pagina.getByRole('button', { name: 'Próximo: Concluir', exact: true }));
    // Concluir: "Enviar para conferência" já vem escolhido; o coordenador é escolhido uma vez.
    const coordenadores = pagina.getByLabel('Coordenador destinatário');
    await coordenadores.waitFor();
    acoes += 1;
    await coordenadores.selectOption(coordenador);
    await clicar(pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Salvar e encaminhar', exact: true }));
    await pagina.getByText('DOF encaminhada a Coordenadora fictícia para conferência.', { exact: false }).waitFor();
    expect(acoes).toBeLessThanOrEqual(8);
    expect({ acoes, motivos: sim.motivos, gravacoes: sim.gravacoes, trocasDeAba }).toEqual({
      acoes: 7,
      motivos: 0,
      gravacoes: ['POST documentos', `POST documentos/${documentoNovo}/encaminhar`],
      trocasDeAba: 0,
    });
    expect(sim.criado).toMatchObject({ processo: '1234/2026', revisao: 2 });
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoNovo}?etapa=concluir`);
  });

  it('objetivo (a) por CPF de uma só pessoa: a ficha abre direto e os históricos ficam a 3 cliques', async () => {
    const campo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
    await campo.fill(cpfPontuado);
    await teclar(campo, 'Enter');
    await pagina.getByRole('heading', { name: 'Servidora fictícia 1', exact: true }).waitFor();
    await lerHistoricos();
    expect({ acoes, motivos: sim.motivos, gravacoes: sim.gravacoes, trocasDeAba }).toEqual({
      acoes: 3,
      motivos: 0,
      gravacoes: [],
      trocasDeAba: 2,
    });
    expect(pagina.url()).not.toContain(cpf);
  });
});
