// Leitura de atributos de acessibilidade comuns às telas testadas com a API fictícia.
import type { Locator } from 'playwright';

/** Texto do motivo ligado ao botão por aria-describedby (FR-032), ou null se o botão não tem motivo. */
export async function motivoDe(botao: Locator) {
  const descricao = await botao.getAttribute('aria-describedby');
  if (!descricao) return null;
  const motivo = botao.page().locator(`[id="${descricao}"]`);
  if (!(await motivo.isVisible())) return null;
  return motivo.innerText();
}
