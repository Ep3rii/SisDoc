// Busca de servidor pela tela (spec 001): Voltar e Avançar, F5, sem acesso, sessão expirada, ficha aberta
// direto pela busca e trilha. Dados exclusivamente sintéticos.
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  buscarServidor,
  cpfPontuado,
  mascaras,
  pessoas,
  prepararBuscaServidor,
  type SimulacaoBusca,
} from './apoio/busca-servidor-simulada.js';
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

  // Fatia 6 (T110; US1 cenas 4 e 5; FR-001, FR-002; P1 aceita em 27/11/2026; contracts/rotas-web.md §1 e §4).
  it('mantém resultados e ficha no Voltar e no Avançar, a ficha no F5, e pede a busca de novo depois do F5 nos resultados', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    expect(await pagina.title()).toBe('Início · SisDoc');
    await buscar(central, 'Pessoa fictícia');
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
    expect(await pagina.title()).toBe('Resultados da busca · SisDoc');
    const antes = sim.buscas.length;
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    expect(await pagina.title()).toBe('Ficha do servidor · SisDoc');
    // Voltar: a lista volta da memória da aba, sem nova busca, com o foco na linha de origem.
    await pagina.goBack();
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
    expect(await pagina.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(2);
    expect(sim.buscas.length).toBe(antes);
    await expect
      .poll(() => pagina.evaluate(() => document.activeElement?.getAttribute('data-vinculo') ?? ''))
      .toBe(pessoas[0]);
    // Avançar: a ficha volta.
    await pagina.goForward();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    // F5 na ficha: mesma ficha e mesmo vínculo, lidos de novo pela API.
    const lidas = sim.fichas;
    await pagina.reload();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    expect(sim.fichas).toBe(lidas + 1);
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    // Depois do F5 o termo não existe mais (só a memória da aba o guardava): os resultados pedem a busca de novo.
    await pagina.goBack();
    await pagina.getByText('Faça a busca de novo', { exact: false }).first().waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
    expect(sim.buscas.length).toBe(antes);
    expect(await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).inputValue()).toBe('');
    // Nem o termo nem o CPF ficam no endereço, no título ou no armazenamento do navegador.
    const guardado = await pagina.evaluate(() =>
      JSON.stringify([location.href, document.title, { ...localStorage }, { ...sessionStorage }, history.state]),
    );
    expect(guardado).not.toContain('Pessoa');
    // Fatia 8: os UUIDs de "Continuar de onde parei" (sequências de dígitos) não contam como CPF.
    expect(guardado.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'UUID')).not.toMatch(
      /\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2}/,
    );
  });

  it('mantém a página dos resultados no Voltar, com a pilha de cursores no history.state', async () => {
    const cursores = ['aaaaaaaa-0000-4000-8000-000000000001'];
    await pagina.route(
      (url) => url.pathname === '/api/v1/servidores',
      async (rota) => {
        const consulta = new URL(rota.request().url()).searchParams;
        sim.buscas.push(consulta);
        const indice = consulta.get('cursor') === null ? 0 : 1;
        const itens = Array.from({ length: 50 }, (_, i) => {
          const id =
            i === 0 && indice === 1
              ? pessoas[0]
              : `bbbbbbbb-0000-4000-8000-${String(indice * 100 + i + 1).padStart(12, '0')}`;
          return {
            pessoaId: id,
            vinculoId: id,
            nome: `Pessoa fictícia ${indice + 1}-${i + 1}`,
            matricula: `P${indice + 1}-${i + 1}`,
            cpfMascarado: mascaras[0],
            orgao: 'Órgão fictício',
            numeroVinculo: 1,
            situacao: 'ATIVO',
            cargo: 'Cargo fictício',
          };
        });
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ itens, proximoCursor: cursores[indice] ?? null }),
        });
      },
    );
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 1-1', exact: true }).waitFor();
    await pagina.locator('.paginacao').getByRole('button', { name: 'Próxima', exact: true }).click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 2-1', exact: true }).waitFor();
    expect(await pagina.evaluate(() => JSON.stringify(history.state))).toContain(cursores[0]);
    const antes = sim.buscas.length;
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 2-1,/ }).click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    await pagina.goBack();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 2-1', exact: true }).waitFor();
    expect(await pagina.locator('.paginacao').textContent()).toContain('51–100');
    expect(sim.buscas.length).toBe(antes);
    // O history.state só leva identificadores: nenhum nome nem termo.
    expect(await pagina.evaluate(() => JSON.stringify(history.state))).not.toMatch(/Pessoa|fict/i);
  });

  it('mostra "Sem acesso" na rota restrita, com "Voltar ao Início", sem mudar o endereço', async () => {
    await pagina.goto(`${endereco}#/admin/usuarios`);
    await pagina.getByRole('heading', { name: 'Sem acesso', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/admin/usuarios');
    expect(await pagina.title()).toBe('Sem acesso · SisDoc');
    await pagina.goto(`${endereco}#/dados/importacoes`);
    await pagina.getByRole('heading', { name: 'Sem acesso', exact: true }).waitFor();
    await pagina.getByRole('button', { name: 'Voltar ao Início', exact: true }).click();
    await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/inicio');
    // Rota desconhecida vai para o Início.
    await pagina.goto(`${endereco}#/rota-inexistente`);
    await expect.poll(() => new URL(pagina.url()).hash).toBe('#/inicio');
  });

  it('volta ao mesmo endereço depois do login por sessão expirada', async () => {
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    sim.expirarFicha = true;
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    await pagina.getByRole('button', { name: 'Entrar', exact: true }).waitFor();
    await pagina.getByText('A sessão expirou', { exact: false }).first().waitFor();
    const hash = `#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`;
    expect(new URL(pagina.url()).hash).toBe(hash);
    await pagina.getByLabel('Matrícula', { exact: true }).fill('ANALISTA-FICTICIO');
    await pagina.getByLabel('Senha', { exact: true }).fill('SenhaFicticia!123');
    await pagina.getByRole('button', { name: 'Entrar', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(hash);
    expect(await pagina.title()).toBe('Ficha do servidor · SisDoc');
  });

  // Revisão da fatia 6 (LGPD): no computador compartilhado, quem entra depois da sessão expirada de outro usuário
  // começa pelo Início; a ficha da sessão anterior não abre nem é lida pela API em nome de quem entrou.
  it('leva ao Início, sem abrir a ficha anterior, quando outro usuário entra depois da sessão expirada', async () => {
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    sim.expirarFicha = true;
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    await pagina.getByRole('button', { name: 'Entrar', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    const lidas = sim.fichas;
    sim.outroUsuario = true;
    await pagina.getByLabel('Matrícula', { exact: true }).fill('OUTRO-FICTICIO');
    await pagina.getByLabel('Senha', { exact: true }).fill('SenhaFicticia!123');
    await pagina.getByRole('button', { name: 'Entrar', exact: true }).click();
    await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/inicio');
    expect(await pagina.title()).toBe('Início · SisDoc');
    await pagina.waitForLoadState('networkidle');
    expect(sim.fichas).toBe(lidas);
    expect(await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).count()).toBe(0);
    expect(await pagina.evaluate(() => JSON.stringify(history.state ?? null))).not.toContain('pessoaNova');
  });

  it('abre a ficha direto na busca por CPF ou matrícula de uma só pessoa, sem escolher vínculo quando ela tem mais de um (FR-006)', async () => {
    let vinculos = 1;
    await pagina.route(
      (url) => url.pathname === '/api/v1/servidores',
      (rota) => {
        sim.buscas.push(new URL(rota.request().url()).searchParams);
        const itens = Array.from({ length: vinculos }, (_, i) => ({
          pessoaId: pessoas[0],
          vinculoId: i ? `cccccccc-0000-4000-8000-00000000000${i}` : pessoas[0],
          nome: 'Pessoa fictícia 1',
          cpfMascarado: mascaras[0],
          matricula: '15-1',
          numeroVinculo: i + 1,
          situacao: 'ATIVO',
          cargo: 'Cargo fictício',
          orgao: null,
        }));
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ itens, proximoCursor: null }),
        });
      },
    );
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    await buscar(central, '15-1');
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}`);
    // Mais de um vínculo: a ficha abre sem vínculo escolhido, e a faixa pede a escolha (auditoria, objetivo (a)).
    vinculos = 2;
    await pagina.getByRole('button', { name: 'Início', exact: true }).click();
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), cpfPontuado);
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/servidor/${pessoas[0]}`);
    // Por nome, mesmo com uma só pessoa, a lista continua (FR-006 fala de CPF ou matrícula).
    await pagina.getByRole('button', { name: 'Início', exact: true }).click();
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
  });

  // Fatia 7 (T124a; plan.md:456): trilha mínima derivada da rota, com o último nível em aria-current.
  it('mostra a trilha "Servidores › Ficha do servidor" na ficha aberta por endereço, com o nível de cima acionável', async () => {
    await pagina.goto(`${endereco}#/servidor/${pessoas[0]}?vinculo=${pessoas[0]}&aba=dependentes`);
    await pagina.getByRole('heading', { name: 'Pessoa fictícia 1', exact: true }).waitFor();
    await pagina.getByRole('tab', { name: 'Dependentes', exact: true, selected: true }).waitFor();
    const trilha = pagina.getByRole('navigation', { name: 'Trilha', exact: true });
    expect((await trilha.innerText()).replace(/\s+/g, ' ').trim()).toBe('Servidores › Ficha do servidor');
    expect(await trilha.locator('[aria-current="page"]').innerText()).toBe('Ficha do servidor');
    await trilha.getByRole('button', { name: 'Servidores', exact: true }).click();
    await pagina.getByText('Faça a busca de novo', { exact: false }).first().waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/servidores');
  });
});
