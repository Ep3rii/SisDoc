// Gestos comuns dos testes de rascunhos: menu, início do cálculo pela ficha, etapas do assistente, abertura do
// rascunho na lista e "Mais ações" de Documentos emitidos.
import type { Page } from 'playwright';
import { expect } from 'vitest';

/** Item do menu principal (fatia 7: a trilha também tem botões "DOFs" e "DTCs"). */
export function menu(pagina: Page, nome: string) {
  return pagina
    .getByRole('navigation', { name: 'Navegação', exact: true })
    .getByRole('button', { name: nome, exact: true });
}

export async function iniciarCalculo(pagina: Page) {
  await pagina.getByLabel('Termo de busca').fill('Pessoa');
  await pagina.locator('.cabecalho').getByRole('button', { name: 'Buscar', exact: true }).click();
  await pagina.getByRole('button', { name: /^Abrir ficha de / }).click();
  // Fatia 7: "Nova DOF" na faixa fixa da ficha, no vínculo ativo (FR-007).
  await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DOF', exact: true }).click();
  // Fatia 10: a tabela anual nasce das datas, sem "Preparar tabela anual".
  await pagina.getByLabel('Fim do período').fill('2024-12-31');
  await pagina.getByText('45 ano(s) no intervalo efetivo.', { exact: false }).waitFor();
}

/** Trata os vazios como zero, com a confirmação explícita (FR-012); os totais aparecem ao vivo no rodapé. */
export async function calcularTabela(pagina: Page) {
  await selecionarAba(pagina, 'Lançamentos');
  const vazios = pagina.getByRole('checkbox', { name: /^Tratar estes \d+ campos vazios como zero$/ });
  if ((await vazios.count()) && !(await vazios.isChecked())) await vazios.check();
  await expect.poll(() => pagina.locator('.barra-totais dd').first().textContent(), { timeout: 10000 }).not.toBe('—');
}

/** Etapa do assistente (fatia 10): Lançamentos, Texto e processo ou Concluir. */
export async function selecionarAba(pagina: Page, nome: 'Lançamentos' | 'Texto e processo' | 'Concluir') {
  const numero = { Lançamentos: 1, 'Texto e processo': 2, Concluir: 3 }[nome];
  const aba = pagina.getByRole('tab', { name: `${numero}. ${nome}`, exact: true });
  if ((await aba.getAttribute('aria-selected')) !== 'true') await aba.click();
}

export async function abrirRascunho(pagina: Page) {
  await menu(pagina, 'DOFs').click();
  await pagina.locator('.paginacao-documentos').waitFor({ state: 'attached' }); // só existe com a lista carregada (fatia 4)
  // A paginação pode aparecer antes das linhas da busca nova (CI no Ubuntu): espera a linha antes de concluir que ela
  // está em outra aba, senão o teste troca de aba à toa e a linha nunca aparece.
  const linha = pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ });
  const naAbaAtual = await linha
    .first()
    .waitFor({ timeout: 5000 })
    .then(
      () => true,
      () => false,
    );
  if (!naAbaAtual) {
    // Só as abas da lista (main): o menu tem o contador "Devolvidas a mim" desde a fatia 8.
    const encaminhadas = pagina.locator('main').getByRole('button', { name: /^Encaminhadas/ });
    if ((await encaminhadas.textContent())?.includes('1')) await encaminhadas.click();
    else
      await pagina
        .locator('main')
        .getByRole('button', { name: /^Devolvidas/ })
        .click();
  }
  await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
  await pagina.getByRole('tablist', { name: 'Etapas da DOF', exact: true }).waitFor();
}

/** Aba Encaminhadas da lista de DOFs; se não aparecer, registra o estado da tela (instabilidade rara no CI). */
export async function clicarAbaEncaminhadas(pagina: Page): Promise<void> {
  try {
    await pagina.getByRole('button', { name: /^Encaminhadas/ }).click({ timeout: 15000 });
  } catch (erro) {
    const diag = await pagina.evaluate(() => ({
      hash: location.hash,
      titulo: document.title,
      titulos: [...document.querySelectorAll('h1, h2, h3')].map((e) => e.textContent),
      botoes: [...document.querySelectorAll('button')]
        .map((e) => e.textContent?.trim())
        .filter(Boolean)
        .slice(0, 40),
      status: [...document.querySelectorAll('[role=status], [role=alert]')].map((e) => e.textContent),
    }));
    throw new Error(`DIAG-ENCAMINHADAS ${JSON.stringify(diag)}`, { cause: erro });
  }
}

/** Documentos emitidos (fatia 9): abre "Mais ações" da emissão e escolhe a ação. */
export async function maisAcoes(pagina: Page, numero: string, acao: string) {
  const botao = pagina.getByRole('button', { name: `Mais ações da emissão ${numero}`, exact: true });
  await botao.waitFor();
  await botao.click();
  await pagina
    .getByRole('group', { name: `Ações da emissão ${numero}`, exact: true })
    .getByRole('button', { name: acao, exact: true })
    .click();
}
