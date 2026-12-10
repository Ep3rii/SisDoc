// Passos e conferências da DTC em tela única que se repetem por tipo (it.each e laços por largura), tirados do
// corpo dos testes para caberem na profundidade da política; as asserções são as mesmas, nos mesmos pontos.
import os from 'node:os';
import path from 'node:path';
import { ROTULOS_DTC, type TipoDtc } from '@sisdoc/contratos';
import type { Locator, Page } from 'playwright';
import { expect } from 'vitest';
import { etapa, etapas, hash, type EstadoApi } from './api-dtc-simulada';
import { AVISO_TIPO, coordenadorId, ETAPA_TIPO, nome, novoId, pessoaId, TIPOS, vinculoId } from './dtc-sintetica';

/** "Nova DTC ▾ › tipo" na ficha, para cada tipo, numa largura: abre a etapa Dados com o tipo e o vínculo. */
export async function conferirNovaDtcNaLargura(pagina: Page, endereco: string, largura: number): Promise<void> {
  await pagina.setViewportSize({ width: largura, height: 900 });
  for (const tipo of TIPOS) await conferirNovaDtcPelaFicha(pagina, endereco, tipo, largura);
}

async function conferirNovaDtcPelaFicha(pagina: Page, endereco: string, tipo: TipoDtc, largura: number) {
  await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
  await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
  await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
  await pagina.getByRole('button', { name: `Nova ${ROTULOS_DTC[tipo]}`, exact: true }).click();
  await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} — ${nome}`, exact: true }).waitFor();
  expect(hash(pagina)).toBe(`#/dtcs/nova?vinculo=${vinculoId}&tipo=${tipo}`);
  // Etapas da DTC (FR-020): Dados, Períodos, a do tipo (se houver) e Revisar; abre em Dados.
  expect(await etapas(pagina).getByRole('tab').allInnerTexts()).toEqual([
    '1. Dados',
    '2. Períodos',
    ...(ETAPA_TIPO[tipo] ? [`3. ${ETAPA_TIPO[tipo].rotulo}`, '4. Revisar'] : ['3. Revisar']),
  ]);
  expect(await etapa(pagina, '1. Dados').getAttribute('aria-selected')).toBe('true');
  // Sem filtro escondido: nem o seletor de tipo da lista nem a busca de servidor.
  expect(await pagina.getByLabel('Tipo de DTC').count()).toBe(0);
  expect(await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).count()).toBe(0);
  expect(await pagina.getByLabel('Matrícula', { exact: true }).inputValue()).toBe('15-1');
  expect(await pagina.locator('main').innerText()).toContain('vínculo 1');
  expect(await pagina.locator('body').evaluate((el) => el.scrollWidth <= window.innerWidth)).toBe(true);
  if (tipo === 'DTC_COMISSIONADO') {
    const captura = path.join(
      process.env.SISDOC_TEST_TEMP ?? os.tmpdir(),
      `sisdoc-dtc-dados-${largura}-${process.pid}.png`,
    );
    await pagina.screenshot({ path: captura, fullPage: true });
    process.stdout.write(`DTC fictícia (Dados) em ${largura}px: ${captura}\n`);
  }
}

/** O aviso do tipo aparece uma vez; o IPAM não mostra nenhum dos outros avisos (FR-022). */
export async function conferirAvisoNaTela(contar: (texto: string) => Promise<number>, aviso: string | null) {
  if (aviso) {
    expect(await contar(aviso)).toBe(1);
    return;
  }
  for (const outro of ['Totais inferidos', 'Modelo INSS provisório']) expect(await contar(outro)).toBe(0);
}

/** Etapa própria do tipo (Cargos no Comissionado, Documentação no INSS), quando houver. */
export async function preencherEtapaPropria(pagina: Page, tipo: TipoDtc): Promise<void> {
  const propria = ETAPA_TIPO[tipo];
  if (!propria) return;
  await pagina.getByRole('button', { name: `Próximo: ${propria.rotulo}`, exact: true }).click();
  if (tipo === 'DTC_COMISSIONADO') {
    await pagina.getByLabel('Cargo em comissão', { exact: true }).fill('Cargo em comissão fictício');
    await pagina.getByLabel('Decreto de nomeação', { exact: true }).fill('Decreto fictício 1/2021');
    await pagina.getByLabel('Publicação da nomeação', { exact: true }).fill('DOM fictício');
    await pagina.getByLabel('Entrada em exercício', { exact: true }).fill('2021-01-01');
  } else {
    await pagina.getByRole('checkbox', { name: 'Registros de frequência', exact: true }).waitFor();
  }
}

/** Gesto final na etapa Revisar de cada tipo; devolve a gravação que o conclui. */
export async function concluirNaRevisao(
  pagina: Page,
  tipo: TipoDtc,
  estado: EstadoApi,
  conferi: Locator,
): Promise<string> {
  if (tipo === 'DTC_COMISSIONADO') {
    // Enviar para conferência: o coordenador escolhido, a marcação e um clique (uma gravação + o encaminhamento).
    const enviar = pagina.getByRole('button', { name: 'Salvar e encaminhar', exact: true });
    // Marcada a prévia, o botão ainda espera o coordenador, com o motivo ao lado.
    await conferi.check();
    expect(await enviar.isDisabled()).toBe(true);
    expect(await pagina.locator(`[id="${await enviar.getAttribute('aria-describedby')}"]`).innerText()).toBe(
      'Escolha o coordenador que vai conferir.',
    );
    await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
    await enviar.click();
    await pagina.getByText('DTC encaminhada a Coordenadora Fictícia para conferência.', { exact: false }).waitFor();
    expect(estado.gravacoes.at(-1)?.corpo).toEqual({ revisao: 1, destinatarioId: coordenadorId });
    // Encaminhada: só a retirada; as edições ficam bloqueadas.
    await pagina.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).waitFor();
    expect(await pagina.getByRole('button', { name: /^Salvar/ }).count()).toBe(0);
    return `POST dtc/${novoId}/encaminhar`;
  }
  if (tipo === 'DTC_INSS') {
    // Emitir agora: a única confirmação é o diálogo com o resumo; Cancelar não grava nada.
    await conferi.check();
    await pagina.getByRole('button', { name: 'Emitir agora', exact: true }).click();
    const dialogo = pagina.getByRole('dialog', { name: 'Emitir agora' });
    await dialogo.waitFor();
    for (const trecho of [ROTULOS_DTC[tipo], nome, 'vínculo 1']) expect(await dialogo.innerText()).toContain(trecho);
    await dialogo.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect.poll(() => dialogo.count()).toBe(0);
    expect(estado.gravacoes).toEqual([]);
    await pagina.getByRole('button', { name: 'Emitir agora', exact: true }).click();
    await dialogo.getByRole('button', { name: 'Emitir agora', exact: true }).click();
    await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} emitida`, exact: true }).waitFor();
    expect(estado.gravacoes.at(-1)?.corpo).toEqual({
      revisao: 1,
      provaFonte: 'b'.repeat(64),
      revisaoConfirmada: true,
    });
    return `POST dtc/${novoId}/emitir`;
  }
  // Conferir (o autor confere a própria): a marcação é a confirmação; volta à lista com o aviso.
  await conferi.check();
  await pagina.getByRole('button', { name: 'Salvar e conferir', exact: true }).click();
  await pagina.getByText('DTC IPAM conferida. Ela segue para emissão em Conferidas.', { exact: false }).waitFor();
  expect(estado.gravacoes.at(-1)?.corpo).toEqual({ revisao: 1, provaFonte: 'b'.repeat(64), confirmar: true });
  return `POST dtc/${novoId}/conferir`;
}

/** Aviso do tipo uma vez na tela, e nenhum aviso dos outros tipos (FR-022). */
export function conferirAvisosDoTipo(textoTela: string, tipo: TipoDtc): void {
  for (const [codigo, texto] of Object.entries(AVISO_TIPO)) {
    if (texto) expect(textoTela.split(texto).length - 1, texto).toBe(codigo === tipo ? 1 : 0);
  }
}

/** Na etapa própria do tipo, o endereço muda e o valor salvo aparece. */
export async function conferirEtapaPropriaSalva(pagina: Page, tipo: TipoDtc, documentoId: string): Promise<void> {
  const propria = ETAPA_TIPO[tipo];
  if (!propria) return;
  await pagina.getByRole('button', { name: `Próximo: ${propria.rotulo}`, exact: true }).click();
  await expect.poll(() => hash(pagina)).toBe(`#/dtcs/${documentoId}?etapa=${propria.codigo}`);
  if (tipo === 'DTC_COMISSIONADO')
    expect(await pagina.getByLabel('Decreto de nomeação', { exact: true }).inputValue()).toBe('Decreto fictício');
  else
    expect(await pagina.getByRole('checkbox', { name: 'Registros de frequência', exact: true }).isChecked()).toBe(true);
}
