// Busca de servidor pela tela (spec 001): CPF digitado com ou sem pontuação vai para a API como tipo 'cpf'
// e só com os dígitos; matrícula e nome continuam inferidos; estados, paginação e foco. Dados exclusivamente sintéticos.
import type { Page } from 'playwright';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buscarServidor,
  cpf,
  cpfPontuado,
  mascaras,
  prepararBuscaServidor,
  type SimulacaoBusca,
} from './apoio/busca-servidor-simulada.js';
import { usarPreviaWeb } from './apoio/previa-web.js';

describe('busca de servidor por CPF, matrícula e nome com API fictícia', () => {
  const previa = usarPreviaWeb();
  const tela = prepararBuscaServidor(previa);
  let pagina: Page;
  let sim: SimulacaoBusca;
  beforeEach(() => ({ pagina, sim } = tela));
  const buscar = (campo: ReturnType<Page['getByRole']>, termo: string) => buscarServidor(pagina, campo, termo);

  it('envia CPF pontuado como tipo cpf e 11 dígitos sem tipo (CPF ou matrícula 2), só com os dígitos, sem levá-los à URL', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    for (const [termo, tipo] of [
      [cpfPontuado, 'cpf'],
      [` ${cpfPontuado} `, 'cpf'],
      [cpf, null],
    ] as const) {
      const parametros = await buscar(central, termo);
      expect(parametros.get('tipo')).toBe(tipo);
      expect(parametros.get('q')).toBe(cpf);
      await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
      expect(pagina.url()).not.toContain(cpf);
      expect(pagina.url()).not.toContain(cpfPontuado);
    }
    const topo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
    const parametros = await buscar(topo, cpfPontuado);
    expect(parametros.get('tipo')).toBe('cpf');
    expect(parametros.get('q')).toBe(cpf);
  });

  it('mantém matrícula e nome e recusa CPF pontuado com dígito verificador errado sem buscar', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    for (const [termo, tipo, q] of [
      ['15-1', 'matricula', '15-1'],
      ['123', 'matricula', '123'],
      ['Pessoa fictícia', 'nome', 'Pessoa fictícia'],
      ['12345678900', null, '12345678900'],
    ] as const) {
      const parametros = await buscar(central, termo);
      expect(parametros.get('tipo')).toBe(tipo);
      expect(parametros.get('q')).toBe(q);
    }
    const errado = `${cpfPontuado.slice(0, -1)}${(Number(cpf.at(-1)) + 1) % 10}`;
    const antes = sim.buscas.length;
    await central.fill(errado);
    await central.press('Enter');
    await pagina.getByRole('alert').filter({ hasText: 'CPF' }).waitFor();
    expect(sim.buscas.length).toBe(antes);
  });

  it('abre o Início sem pedir pessoas à API e orienta a buscar (US1 cena 2; FR-005)', async () => {
    await pagina.waitForLoadState('networkidle');
    await pagina.getByText('Busque por nome, CPF ou matrícula', { exact: false }).first().waitFor();
    expect(sim.buscas).toHaveLength(0);
    expect(await pagina.getByRole('heading', { name: 'Resultados', exact: true }).count()).toBe(0);
    expect(await pagina.getByRole('button', { name: 'Atualizar resultados', exact: true }).count()).toBe(0);
    expect(await pagina.getByRole('button', { name: /página de resultados/ }).count()).toBe(0);
    expect(await pagina.getByText('Vínculos em ordem de matrícula', { exact: false }).count()).toBe(0);
  });

  it('mantém o termo no campo, mostra o CPF mascarado e volta aos resultados guardados em memória (US1 cena 1)', async () => {
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    const parametros = await buscar(central, 'Pessoa fictícia');
    expect(parametros.get('tipo')).toBe('nome');
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).inputValue()).toBe(
      'Pessoa fictícia',
    );
    for (const mascara of mascaras) await pagina.getByRole('cell', { name: mascara, exact: true }).waitFor();
    expect(await pagina.locator('main').innerText()).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    const antes = sim.buscas.length;
    await pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ }).click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    await pagina.getByRole('button', { name: 'Voltar aos resultados', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    expect(await pagina.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(2);
    expect(await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).inputValue()).toBe(
      'Pessoa fictícia',
    );
    expect(sim.buscas.length).toBe(antes);
  });

  // Fatia 4 (T076; FR-030; R12): estado único no lugar dos resultados e paginação única pela pilha de cursores.
  it('mostra carregando, erro com "Tentar de novo" e vazio no componente único, sem filtros nem paginação durante o estado', async () => {
    let modo: 'erro' | 'adiar' | 'vazio' = 'erro';
    let liberar: (() => void) | null = null;
    await pagina.route(
      (url) => url.pathname === '/api/v1/servidores',
      async (rota) => {
        sim.buscas.push(new URL(rota.request().url()).searchParams);
        if (modo === 'erro')
          return rota.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ detail: 'Serviço fictício indisponível.' }),
          });
        if (modo === 'adiar')
          await new Promise<void>((resolve) => {
            liberar = resolve;
          });
        return rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ itens: [], proximoCursor: null }),
        });
      },
    );
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    await central.fill('Pessoa inexistente');
    await central.press('Enter');
    const estado = pagina.locator('.estado-conteudo');
    const alerta = estado.getByRole('alert');
    await alerta.waitFor();
    expect(await alerta.innerText()).toContain('Serviço fictício indisponível.');
    // O botão ao lado diz o que fazer; a faixa global não é usada para a falha da lista (FR-030).
    expect(await alerta.innerText()).not.toContain('Tentar de novo');
    expect(await pagina.getByRole('alert').count()).toBe(1);
    expect(await pagina.locator('.faixa-global').count()).toBe(0);
    expect(await pagina.getByRole('button', { name: 'Atualizar resultados', exact: true }).count()).toBe(0);
    expect(await pagina.locator('.paginacao').count()).toBe(0);
    modo = 'adiar';
    await estado.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
    const carregando = pagina.locator('.estado-conteudo[role="status"]');
    await carregando.waitFor();
    expect(await carregando.innerText()).toMatch(/Buscando/);
    expect(await pagina.locator('.paginacao').count()).toBe(0);
    modo = 'vazio';
    await expect.poll(() => liberar !== null).toBe(true);
    liberar!();
    const vazio = pagina.locator('.estado-conteudo.vazio');
    await vazio.waitFor();
    expect(await vazio.innerText()).toContain('Nenhum vínculo encontrado');
    expect(await vazio.innerText()).toContain('Confira o termo');
    expect(await pagina.getByRole('alert').count()).toBe(0);
  });

  it('pagina os resultados com "‹ Anterior · 51–100 · Próxima ›" e volta pela pilha de cursores', async () => {
    const cursores = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'];
    await pagina.route(
      (url) => url.pathname === '/api/v1/servidores',
      async (rota) => {
        const consulta = new URL(rota.request().url()).searchParams;
        sim.buscas.push(consulta);
        const cursor = consulta.get('cursor');
        const indice = cursor === null ? 0 : cursores.indexOf(cursor) + 1;
        const itens = Array.from({ length: 50 }, (_, i) => {
          const id = `bbbbbbbb-0000-4000-8000-${String(indice * 100 + i + 1).padStart(12, '0')}`;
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
    const texto = async () => (await pagina.locator('.paginacao').textContent())?.replace(/\s+/g, ' ').trim();
    const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    await buscar(central, 'Pessoa fictícia');
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 1-1', exact: true }).waitFor();
    expect(await texto()).toBe('‹ Anterior · 1–50 · Próxima ›');
    const anterior = pagina.locator('.paginacao').getByRole('button', { name: 'Anterior', exact: true });
    const proxima = pagina.locator('.paginacao').getByRole('button', { name: 'Próxima', exact: true });
    expect(await anterior.isDisabled()).toBe(true);
    await proxima.click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 2-1', exact: true }).waitFor();
    expect(await texto()).toBe('‹ Anterior · 51–100 · Próxima ›');
    expect(sim.buscas.at(-1)?.get('cursor')).toBe(cursores[0]);
    await proxima.click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 3-1', exact: true }).waitFor();
    expect(await texto()).toBe('‹ Anterior · 101–150 · Próxima ›');
    expect(await proxima.isDisabled()).toBe(true);
    await anterior.click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 2-1', exact: true }).waitFor();
    expect(sim.buscas.at(-1)?.get('cursor')).toBe(cursores[0]);
    expect(await texto()).toBe('‹ Anterior · 51–100 · Próxima ›');
    await anterior.click();
    await pagina.getByRole('cell', { name: 'Pessoa fictícia 1-1', exact: true }).waitFor();
    expect(sim.buscas.at(-1)?.has('cursor')).toBe(false);
    expect(await anterior.isDisabled()).toBe(true);
    expect(await pagina.getByRole('button', { name: /página de resultados/ }).count()).toBe(0);
  });

  // Revisão da fatia 6 (glossário da auditoria, §6 "Foco"): a troca de tela dentro do cadastro (Início → Resultados →
  // Ficha) leva o foco ao título da tela nova, também pelo teclado.
  it('leva o foco ao título dos resultados na busca e ao da ficha ao abrir pelo teclado', async () => {
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    const tituloFocado = () =>
      pagina.evaluate(() => (document.activeElement?.tagName === 'H2' ? document.activeElement.textContent : ''));
    await expect.poll(tituloFocado).toBe('Resultados da busca');
    // Busca nova já nos resultados, pelo campo da tela (que é remontado): o foco volta ao título.
    await buscar(pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }), 'Pessoa fictícia');
    await expect.poll(tituloFocado).toBe('Resultados da busca');
    const abrir = pagina.getByRole('button', { name: /^Abrir ficha de Pessoa fictícia 1,/ });
    await abrir.focus();
    await abrir.press('Enter');
    await expect.poll(tituloFocado).toBe('Ficha do servidor');
  });
});
