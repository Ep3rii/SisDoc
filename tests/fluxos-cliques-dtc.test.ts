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
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { DocumentoDtc } from '@sisdoc/contratos';
import { conteudoDevolvido, dtcFicticia, dtcId, motivoDevolucao } from './apoio/cliques-dtc-dados.js';
import { novaSimulacaoDtc, simularApiDtc, type SimulacaoDtc } from './apoio/cliques-dtc-rotas.js';
import { pessoas, vinculos } from './apoio/cliques-massa.js';
import { usarPreviaWeb } from './apoio/previa-web.js';

// Fatia 12 (T173): objetivo (d) — preparar uma DTC a partir da ficha em 4 a 6 cliques, 1 tela e 1 confirmação; objetivo
// (e) — corrigir uma DTC devolvida em cerca de 4 cliques, com o motivo da devolução visível (quickstart roteiro 9; SC-008).
describe('objetivos (d) e (e): DTC em tela única a partir da ficha e do Início', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  let pagina: Page;
  let acoes: number;
  let sim: SimulacaoDtc;
  beforeAll(() => ({ navegador, endereco } = previa));

  async function preparar(opcoes: { devolvida?: DocumentoDtc } = {}) {
    pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    acoes = 0;
    sim = novaSimulacaoDtc();
    await simularApiDtc(pagina, sim, opcoes.devolvida);
  }
  afterEach(async () => {
    await pagina.close({ runBeforeUnload: false });
    expect(sim.erros).toEqual([]);
    expect(sim.nativos).toEqual([]);
  });
  const clicar = async (alvo: Locator) => {
    acoes += 1;
    await alvo.click();
  };

  it('objetivo (d): prepara e confere uma DTC IPAM a partir da ficha em até 6 cliques, numa tela, sem motivo e com uma confirmação', async () => {
    await preparar();
    await pagina.goto(`${endereco}#/servidor/${pessoas[0]}?vinculo=${vinculos[0]}`);
    await pagina.getByRole('heading', { name: 'Servidora fictícia 1', exact: true }).waitFor();
    await clicar(pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }));
    // Etapa Dados: o tipo e o vínculo já definidos; o operador só confere.
    await pagina.getByRole('heading', { name: 'DTC IPAM — Servidora fictícia 1', exact: true }).waitFor();
    await clicar(pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }));
    // Períodos: o operador digita as datas e os dias (digitar não é clique).
    await pagina.getByLabel('Início do 1º período', { exact: true }).fill('2021-01-01');
    await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2021-12-31');
    await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('2');
    await clicar(pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }));
    // Uma tela: as etapas não trocam de tela; o endereço continua o da DTC nova até a gravação.
    expect(new URL(pagina.url()).hash).toBe(`#/dtcs/nova?vinculo=${vinculos[0]}&tipo=DTC_IPAM`);
    // Revisar: a única confirmação é "Conferi a prévia com os documentos"; uma gravação e a conferência no mesmo gesto.
    await pagina.locator('.painel-previa iframe').waitFor();
    await clicar(pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Salvar e conferir', exact: true }));
    await pagina.getByText('DTC IPAM conferida. Ela segue para emissão em Conferidas.', { exact: false }).waitFor();
    expect(acoes).toBeGreaterThanOrEqual(4);
    expect(acoes).toBeLessThanOrEqual(6);
    expect({ acoes, motivos: sim.motivos, gravacoes: sim.gravacoes }).toEqual({
      acoes: 6,
      motivos: 0,
      gravacoes: ['POST dtc', `POST dtc/${dtcId}/conferir`],
    });
  });

  // A DTC Comissionado da US4 cena 2 tem uma etapa a mais (Cargos, obrigatória pela FR-020): o caminho mínimo tem 7 cliques,
  // um acima da meta (d) da auditoria (4 a 6). O responsável aceitou a meta de até 7 cliques para a Comissionado em 04/12/2026;
  // um clique a mais ou a menos neste caminho faz o teste falhar.
  it('objetivo (d), DTC Comissionado: prepara e confere a partir da ficha em 7 cliques, numa tela, sem motivo e com uma confirmação', async () => {
    await preparar();
    await pagina.goto(`${endereco}#/servidor/${pessoas[0]}?vinculo=${vinculos[0]}`);
    await pagina.getByRole('heading', { name: 'Servidora fictícia 1', exact: true }).waitFor();
    await clicar(pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Nova DTC Comissionado', exact: true }));
    await pagina.getByRole('heading', { name: 'DTC Comissionado — Servidora fictícia 1', exact: true }).waitFor();
    await clicar(pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }));
    await pagina.getByLabel('Início do 1º período', { exact: true }).fill('2021-01-01');
    await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2021-12-31');
    await clicar(pagina.getByRole('button', { name: 'Próximo: Cargos', exact: true }));
    await pagina.getByLabel('Cargo em comissão', { exact: true }).fill('Cargo em comissão fictício');
    await pagina.getByLabel('Decreto de nomeação', { exact: true }).fill('Decreto fictício 1/2021');
    await pagina.getByLabel('Publicação da nomeação', { exact: true }).fill('DOM fictício');
    await pagina.getByLabel('Entrada em exercício', { exact: true }).fill('2021-01-01');
    await clicar(pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }));
    expect(new URL(pagina.url()).hash).toBe(`#/dtcs/nova?vinculo=${vinculos[0]}&tipo=DTC_COMISSIONADO`);
    await pagina.locator('.painel-previa iframe').waitFor();
    await clicar(pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }));
    await clicar(pagina.getByRole('button', { name: 'Salvar e conferir', exact: true }));
    await pagina
      .getByText('DTC Comissionado conferida. Ela segue para emissão em Conferidas.', { exact: false })
      .waitFor();
    expect({ acoes, motivos: sim.motivos, gravacoes: sim.gravacoes }).toEqual({
      acoes: 7,
      motivos: 0,
      gravacoes: ['POST dtc', `POST dtc/${dtcId}/conferir`],
    });
  });

  it('objetivo (e): corrige a DTC devolvida a partir do Início em até 4 cliques, com o motivo visível antes de editar (SC-008)', async () => {
    await preparar({ devolvida: dtcFicticia(conteudoDevolvido, 3) });
    await pagina.goto(`${endereco}#/inicio`);
    const cartao = pagina
      .getByRole('region', { name: 'Minhas pendências', exact: true })
      .getByRole('button', { name: 'Devolvidas a mim (1): abrir a DTC', exact: true });
    await clicar(cartao);
    const faixa = pagina.locator('.faixa-devolucao');
    await faixa.waitFor();
    // O motivo aparece antes de qualquer edição, com quem devolveu.
    expect((await faixa.innerText()).replace(/\s+/g, ' ')).toContain(
      `Devolvida por Coordenadora fictícia em 02/01: ${motivoDevolucao}`,
    );
    await clicar(faixa.getByRole('button', { name: 'Ir para a etapa', exact: true }));
    await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('0');
    await pagina.getByLabel('Motivo da alteração').fill('Faltas corrigidas conforme a devolução.');
    await clicar(pagina.getByRole('button', { name: 'Salvar alterações', exact: true }));
    await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
    expect(acoes).toBeLessThanOrEqual(4);
    expect({ acoes, motivos: sim.motivos, gravacoes: sim.gravacoes }).toEqual({
      acoes: 3,
      motivos: 1,
      gravacoes: [`PATCH dtc/${dtcId}`],
    });
  });
});
