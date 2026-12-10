// Partes comuns aos cenários da auditoria visual: perfis, estados e os passos de espera, busca e ficha.
import type { Page } from 'playwright';
import type { CenarioVisual, ConfiguracaoVisual, EstadoVisual, PerfilVisual } from './tipos';

export const todos: PerfilVisual[] = ['admin', 'analista', 'coordenador'];
/** Quem edita documentos pela matriz (desde a fatia 2): o admin só consulta (FR-015a, SC-007). */
export const editores: PerfilVisual[] = ['analista', 'coordenador'];
export const listas: EstadoVisual[] = ['dados', 'vazio', 'carregando', 'erro', 'lista-longa', 'texto-longo'];
export const dados: EstadoVisual[] = ['dados', 'texto-longo'];
export const aguardar = async (page: Page, config: ConfiguracaoVisual, seletor: string) => {
  if (config.estado === 'erro') await page.getByRole('alert').first().waitFor();
  else if (config.estado === 'carregando')
    await page
      .getByRole('status')
      .filter({ hasText: /Carregando|Buscando/ })
      .first()
      .waitFor();
  else await page.locator(seletor).first().waitFor();
};
export type Cenario = CenarioVisual & {
  alvo?: RegExp;
  tipo?: 'DTC_IPAM' | 'DTC_COMISSIONADO' | 'DTC_INSS';
  conferida?: boolean;
  encaminhada?: boolean;
  trocaSenha?: boolean;
  devolvida?: boolean;
  /** Fatia 9: uma emissão com exclusão pendente na lista do admin ("Exclusão em andamento"). */
  exclusaoEmAndamento?: boolean;
};

/** Sem termo o Início não lista pessoas (FR-005): toda captura de resultados começa por uma busca. */
export async function buscar(page: Page) {
  const campo = page.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
  await campo.fill('Servidor fictício');
  await campo.press('Enter');
}

/** As abas da ficha a 1366x768 e a 1024x768 (fatia 7, T126; SC-006). */
export const viewportsFicha = [
  { width: 1366, height: 768 },
  { width: 1024, height: 768 },
] as const;

export async function ficha(page: Page) {
  await buscar(page);
  await page
    .getByRole('button', { name: /^Abrir ficha de / })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Trocar servidor', exact: true }).waitFor();
}
