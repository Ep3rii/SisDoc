// Atalho dos testes de interface que partem do Início com a massa fictícia da auditoria visual.
import type { Page } from 'playwright';

/** Sem termo o Início não lista pessoas (FR-005): busca um nome fictício antes de abrir a ficha. */
export async function buscarNoInicio(pagina: Page) {
  const campo = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
  await campo.fill('Servidor fictício');
  await campo.press('Enter');
  await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
}
