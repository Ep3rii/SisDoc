// Fatia 11 (T164, T165; US3 cenas 1 a 5 e 7; FR-015 a FR-019, FR-031; contracts/listas-documentos.md §3): tela de revisão
// (`#/dofs/{id}/revisao`, `#/dtcs/{id}/revisao`) com prévia e painel de decisão pela matriz e pelas flags da API, e fila de
// emissão (`#/dofs/lote`, `#/dtcs/lote`) com uma autorização por documento. API inteiramente fictícia.
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { analistaId, docId, documento } from './apoio/revisao-simulada';
import { prepararTelaRevisao } from './apoio/revisao-tela.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const previa = usarPreviaWeb();
const { tela, abrir, painel, botao, titulo, motivoDe } = prepararTelaRevisao(previa);
let pagina: Page;
let nativos: string[];
let endereco: string;
beforeAll(() => ({ endereco } = previa));
beforeEach(() => ({ pagina, nativos } = tela));

describe('tela de revisão (T164)', () => {
  it('"Emitir DOF" abre o diálogo próprio com o resumo (nunca window.confirm) e mostra a situação do PDF, inclusive a falha', async () => {
    const s = await abrir('coordenador', [documento(8, { pdf: 'falhou' })], `#/dofs/${docId(8)}/revisao`);
    await titulo('DOF — Servidora Fictícia 08').waitFor();
    const decisao = painel();
    expect(await decisao.innerText()).toContain('Conferida por Coordenadora Fictícia em 01/12/2026');
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await botao('Emitir DOF').click();
    const dialogo = pagina.getByRole('dialog', { name: 'Emitir DOF' });
    await dialogo.waitFor();
    const resumo = await dialogo.innerText();
    for (const trecho of [
      'Declaração de Ocorrências Funcionais',
      'Servidora Fictícia 08',
      'MT-8',
      'vínculo 1',
      'Conferida por Coordenadora Fictícia',
    ]) {
      expect(resumo).toContain(trecho);
    }
    // Foco inicial fora da ação irreversível; Esc fecha sem emitir.
    expect(
      await dialogo
        .getByRole('button', { name: 'Cancelar', exact: true })
        .evaluate((el) => el === document.activeElement),
    ).toBe(true);
    await pagina.keyboard.press('Escape');
    await expect.poll(() => dialogo.count(), { timeout: 10000 }).toBe(0);
    expect(s.emissoes).toEqual([]);
    await botao('Emitir DOF').click();
    await dialogo.getByRole('button', { name: 'Emitir DOF', exact: true }).click();
    const emitida = pagina.getByRole('heading', { name: 'DOF emitida', exact: true });
    await emitida.waitFor();
    await expect.poll(() => emitida.evaluate((el) => el === document.activeElement), { timeout: 10000 }).toBe(true);
    await decisao.getByText('PDF falhou; nova tentativa automática', { exact: false }).waitFor();
    expect(s.emissoes).toHaveLength(1);
    expect(s.emissoes[0].chave).toMatch(/^[A-Za-z0-9._:-]{16,200}$/);
    expect(s.emissoes[0].corpo).toEqual({ revisao: 3, provaFonte: (8 * 1000 + 3).toString(16).padStart(64, '0') });
    expect(nativos).toEqual([]);
  });

  it('"Emitir e abrir a próxima" emite e abre a revisão da seguinte, com a emissão anterior e o PDF à vista (FR-019)', async () => {
    const s = await abrir('coordenador', [documento(9), documento(10)], `#/dofs/${docId(10)}/revisao`);
    await titulo('DOF — Servidora Fictícia 10').waitFor();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await botao('Emitir e abrir a próxima').click();
    await pagina
      .getByRole('dialog', { name: 'Emitir DOF' })
      .getByRole('button', { name: 'Emitir e abrir a próxima', exact: true })
      .click();
    await titulo('DOF — Servidora Fictícia 09').waitFor();
    await expect.poll(() => new URL(pagina.url()).hash, { timeout: 10000 }).toBe(`#/dofs/${docId(9)}/revisao`);
    const anterior = pagina.getByRole('region', { name: 'Emissão anterior', exact: true });
    await anterior.getByText('N° 10P/2026', { exact: false }).waitFor();
    await anterior.getByText('Situação do PDF', { exact: false }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(10)]);
    // A seguinte não foi emitida: cada emissão é uma autorização explícita.
    expect(await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).isChecked()).toBe(false);
    // Voltar do navegador: o endereço volta à revisão da 10 (já emitida). Enquanto ela é procurada, a revisão da 09 não
    // continua ativa (título, prévia e ações) sob o endereço da 10; achada fora das listas, o aviso aponta a emissão.
    s.segurarListas = true;
    void pagina.goBack();
    await expect.poll(() => new URL(pagina.url()).hash, { timeout: 10000 }).toBe(`#/dofs/${docId(10)}/revisao`);
    await pagina.getByText('Abrindo documento...', { exact: true }).waitFor();
    expect(await titulo('DOF — Servidora Fictícia 09').count()).toBe(0);
    expect(await pagina.getByRole('button', { name: /^(Conferir|Emitir|Devolver)/ }).count()).toBe(0);
    s.segurarListas = false;
    for (const liberar of s.liberarListas.splice(0)) liberar();
    await pagina.getByText('Este documento já foi emitido (N° 10P/2026)', { exact: false }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(10)]);
  });

  it('modelo sem aprovação: "Emissão indisponível: modelo aguardando aprovação" antes das ações e emissão bloqueada (FR-018)', async () => {
    const s = await abrir('coordenador', [documento(11, { modeloSemAprovacao: true })], `#/dofs/${docId(11)}/revisao`);
    await titulo('DOF — Servidora Fictícia 11').waitFor();
    const aviso = painel().locator('.bloqueio-modelo');
    await aviso.waitFor();
    expect(await aviso.innerText()).toContain('Emissão indisponível: modelo aguardando aprovação');
    // Antes da revisão: o aviso vem antes da confirmação e dos botões.
    expect(
      await aviso.evaluate((el) => {
        const caixa = document.querySelector('.painel-decisao input[type="checkbox"]');
        return Boolean(caixa && el.compareDocumentPosition(caixa) & Node.DOCUMENT_POSITION_FOLLOWING);
      }),
    ).toBe(true);
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    expect(await botao('Emitir DOF').isDisabled()).toBe(true);
    expect(await motivoDe('Emitir DOF')).toBe('Emissão indisponível: modelo aguardando aprovação.');
    expect(s.emissoes).toEqual([]);
  });

  it('409 ao emitir (outro operador emitiu antes): recarrega o documento e esconde a ação inválida', async () => {
    const s = await abrir('coordenador', [documento(12)], `#/dofs/${docId(12)}/revisao`, {
      emitidoPorOutro: new Set([docId(12)]),
    });
    await titulo('DOF — Servidora Fictícia 12').waitFor();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await botao('Emitir DOF').click();
    await pagina
      .getByRole('dialog', { name: 'Emitir DOF' })
      .getByRole('button', { name: 'Emitir DOF', exact: true })
      .click();
    await pagina.getByRole('alert').getByText('O documento já foi emitido ou mudou de situação.').waitFor();
    await painel()
      .getByText('Este documento mudou de situação e não está mais disponível para esta ação.', { exact: false })
      .waitFor();
    expect(await pagina.getByRole('button', { name: /^(Conferir|Emitir|Devolver)/ }).count()).toBe(0);
    expect(s.emissoes).toHaveLength(1);
  });
});

describe('fila de emissão (T165)', () => {
  it('seleção em Conferidas com inelegíveis bloqueados; fila com uma autorização por documento, Pular, Devolver e resumo', async () => {
    const s = await abrir(
      'coordenador',
      [
        documento(21),
        documento(22, { pdf: 'falhou' }),
        documento(23),
        documento(24, { dadosMudaram: true }),
        documento(25),
      ],
      '#/dofs/conferidas',
    );
    const inelegivel = pagina.getByRole('checkbox', { name: 'Selecionar DOF de Servidora Fictícia 24', exact: true });
    await inelegivel.waitFor();
    expect(await inelegivel.isDisabled()).toBe(true);
    const descricao = await inelegivel.getAttribute('aria-describedby');
    expect(await pagina.locator(`[id="${descricao}"]`).innerText()).toBe('Dados mudaram: devolver');
    expect(await botao('Revisar e emitir selecionadas (0)').isDisabled()).toBe(true);
    await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (4)', exact: true }).check();
    await pagina.getByRole('checkbox', { name: 'Selecionar DOF de Servidora Fictícia 21', exact: true }).uncheck();
    await botao('Revisar e emitir selecionadas (3)').click();
    await titulo('Emissão em fila').waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/dofs/lote');
    expect(await pagina.title()).toBe('Emissão em fila · SisDoc');
    // Só UUIDs no history.state (contracts/rotas-web.md §4).
    const historico = await pagina.evaluate(() => JSON.stringify(history.state));
    const fila = (JSON.parse(historico) as { filaEmissao: string[] }).filaEmissao;
    expect(fila).toEqual([docId(25), docId(23), docId(22)]);
    expect(fila.every((id) => UUID.test(id))).toBe(true);
    expect(historico).not.toContain('Servidora');

    // 1º: autoriza (sem diálogo a mais: o botão é a confirmação do documento).
    await pagina.getByText('Documento 1 de 3', { exact: false }).waitFor();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 25', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    // 2º: pula.
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 23', exact: true }).waitFor();
    expect(await pagina.getByRole('dialog').count()).toBe(0);
    await botao('Pular').click();
    // 3º: autoriza também.
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 22', exact: true }).waitFor();
    await botao('Revisei e autorizo: emitir').click();
    const resumo = pagina.getByRole('region', { name: 'Resumo da fila', exact: true });
    await resumo.waitFor();
    await resumo.getByText('Emitidas: 2 · Puladas: 1 · Devolvidas: 0 · Não emitidas: 0', { exact: true }).waitFor();
    await resumo.getByText('PDF falhou; nova tentativa automática', { exact: false }).waitFor();
    await resumo.getByText('N° 25P/2026', { exact: false }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(25), docId(22)]);
    expect(new Set(s.emissoes.map((e) => e.chave)).size).toBe(2);
    expect(nativos).toEqual([]);
    const armazenado = await pagina.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    expect(armazenado).not.toContain('Servidora');
  });

  it('"Devolver" na fila pede o motivo; uma falha de rede repete a mesma chave na nova tentativa', async () => {
    const s = await abrir('coordenador', [documento(31), documento(32)], '#/dofs/conferidas', {
      falharRede: new Set([docId(32)]),
      falharRedeDevolucao: new Set([docId(31)]),
    });
    await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (2)', exact: true }).check();
    await botao('Revisar e emitir selecionadas (2)').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 32', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('alert').first().waitFor();
    // A conexão caiu: o servidor pode ter gravado a emissão. "Pular" fica bloqueado até a nova tentativa com a mesma chave.
    expect(await botao('Pular').isDisabled()).toBe(true);
    expect(await motivoDe('Pular')).toBe(
      'A emissão anterior não foi confirmada: tente de novo antes de pular (a mesma solicitação não gera número duplicado).',
    );
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 31', exact: true }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(32), docId(32)]);
    expect(s.emissoes[0].chave).toBe(s.emissoes[1].chave);
    await botao('Devolver').click();
    const dialogo = pagina.getByRole('dialog', { name: 'Devolver ao autor' });
    await dialogo.getByLabel('Motivo da devolução').fill('Rever lançamentos de 2020.');
    await dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    // A conexão cai na devolução: o documento continua na fila e o motivo volta preenchido na nova tentativa.
    await pagina.locator('.fila-emissao').getByRole('alert').waitFor();
    expect(s.devolucoes).toEqual([]);
    await botao('Devolver').click();
    expect(await dialogo.getByLabel('Motivo da devolução').inputValue()).toBe('Rever lançamentos de 2020.');
    await dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    const resumo = pagina.getByRole('region', { name: 'Resumo da fila', exact: true });
    await resumo.getByText('Emitidas: 1 · Puladas: 0 · Devolvidas: 1 · Não emitidas: 0', { exact: true }).waitFor();
    expect(s.devolucoes).toEqual([{ id: docId(31), rota: 'devolver-conferido', motivo: 'Rever lançamentos de 2020.' }]);
  });

  it('a recusa temporária "A fonte está sendo atualizada" mantém o documento na fila, com a mesma chave na nova tentativa', async () => {
    const s = await abrir('coordenador', [documento(61), documento(62)], '#/dofs/conferidas', {
      fonteOcupada: new Set([docId(62)]),
    });
    await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (2)', exact: true }).check();
    await botao('Revisar e emitir selecionadas (2)').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 62', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina
      .locator('.fila-emissao')
      .getByRole('alert')
      .getByText('A fonte está sendo atualizada', { exact: false })
      .waitFor();
    // Não foi para o resumo como "Não emitida": o mesmo documento segue na fila, e a nova tentativa repete a chave.
    expect(await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 62', exact: true }).count()).toBe(1);
    expect(await pagina.getByText('Documento 1 de 2', { exact: false }).count()).toBe(1);
    expect(await botao('Pular').isEnabled()).toBe(true);
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 61', exact: true }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(62), docId(62)]);
    expect(s.emissoes[0].chave).toBe(s.emissoes[1].chave);
    await botao('Pular').click();
    const resumo = pagina.getByRole('region', { name: 'Resumo da fila', exact: true });
    await resumo.getByText('Emitidas: 1 · Puladas: 1 · Devolvidas: 0 · Não emitidas: 0', { exact: true }).waitFor();
    await resumo.getByText('N° 62P/2026', { exact: false }).waitFor();
  });

  it('fila interrompida (F5): o que foi emitido continua emitido e não é emitido de novo; a fila segue com os demais', async () => {
    const s = await abrir('coordenador', [documento(41), documento(42)], '#/dofs/conferidas');
    await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (2)', exact: true }).check();
    await botao('Revisar e emitir selecionadas (2)').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 42', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 41', exact: true }).waitFor();
    await pagina.reload();
    await titulo('Emissão em fila').waitFor();
    await pagina.getByText('Não está mais em Conferidas', { exact: false }).waitFor();
    await pagina.getByRole('heading', { name: 'DOF — Servidora Fictícia 41', exact: true }).waitFor();
    await pagina.getByText('Documento 1 de 1', { exact: false }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('region', { name: 'Resumo da fila', exact: true }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(42), docId(41)]);
  });

  it('DTC: a fila de #/dtcs/lote emite cada DTC com a sua chave; o admin não vê a seleção', async () => {
    const s = await abrir(
      'coordenador',
      [documento(51, { tipo: 'DTC_IPAM' }), documento(52, { tipo: 'DTC_INSS' })],
      '#/dtcs/conferidas',
    );
    await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (2)', exact: true }).check();
    await botao('Revisar e emitir selecionadas (2)').click();
    await expect.poll(() => new URL(pagina.url()).hash, { timeout: 10000 }).toBe('#/dtcs/lote');
    await pagina.getByRole('heading', { name: 'DTC INSS — Servidora Fictícia 52', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('heading', { name: 'DTC IPAM — Servidora Fictícia 51', exact: true }).waitFor();
    await pagina.locator('.fila-emissao iframe').waitFor();
    await botao('Revisei e autorizo: emitir').click();
    await pagina.getByRole('region', { name: 'Resumo da fila', exact: true }).waitFor();
    expect(s.emissoes.map((e) => e.id)).toEqual([docId(52), docId(51)]);
    expect(new Set(s.emissoes.map((e) => e.chave)).size).toBe(2);
    s.papel = 'admin';
    await pagina.goto(`${endereco}#/dofs/conferidas`);
    await pagina.locator('#lista-documentos-titulo').waitFor();
    await pagina.locator('.paginacao-documentos').waitFor({ state: 'attached' });
    expect(await pagina.getByRole('checkbox', { name: /^Selecionar/ }).count()).toBe(0);
    expect(await pagina.getByRole('button', { name: /^Revisar e emitir/ }).count()).toBe(0);
    expect(analistaId).toMatch(UUID);
  });
});
