// Interface de rascunhos com API sintética: "Emitir agora", conferência literal na emissão, modelo sem aprovação e PDF que falhou.

import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RascunhoDof } from '@sisdoc/contratos';
import { motivoDe } from './apoio/acessibilidade.js';
import { abrirRascunho, menu, selecionarAba } from './apoio/rascunhos-navegacao.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import {
  coordenadorId,
  documentoId,
  documentoOrigemId,
  emissaoOrigemId,
  fonteSintetica,
  matricula,
  nome,
  responder,
  semearRascunho,
  type Simulacao,
} from './apoio/rascunhos-dados.js';
import { prepararRascunhos } from './apoio/rascunhos-simulacao.js';

describe('interface de rascunhos com API sintética', () => {
  const previa = usarPreviaWeb();
  const tela = prepararRascunhos(previa);
  let endereco: string;
  let pagina: Page;
  let estado: Simulacao;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, estado } = tela));

  it('o coordenador vê "Emitir agora" no próprio rascunho, num diálogo próprio com o resumo; Esc fecha sem emitir', async () => {
    estado.papel = 'coordenador';
    semearRascunho(estado, coordenadorId);
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Concluir');
    await pagina.getByText('Nenhuma pendência encontrada nesta verificação.').waitFor();
    await pagina.getByRole('radio', { name: 'Emitir agora' }).check();
    const emitirAgora = pagina.getByRole('button', { name: 'Emitir agora', exact: true });
    expect(await emitirAgora.isDisabled()).toBe(true);
    expect(await motivoDe(emitirAgora)).toBe('Marque "Revisei a prévia" para concluir.');
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await emitirAgora.click();
    const dialogo = pagina.getByRole('dialog', { name: 'Emitir agora' });
    await dialogo.waitFor();
    const resumo = await dialogo.innerText();
    for (const trecho of [
      'DOF',
      'Declaração de Ocorrências Funcionais',
      nome,
      matricula,
      'vínculo 1',
      'Conferência',
      'Revisão 2, salva.',
    ]) {
      expect(resumo).toContain(trecho);
    }
    // O foco inicial nunca fica na ação irreversível: um Enter repetido não emite (FR-031/FR-034).
    expect(
      await dialogo
        .getByRole('button', { name: 'Cancelar', exact: true })
        .evaluate((botao) => botao === document.activeElement),
    ).toBe(true);
    await pagina.keyboard.press('Escape');
    await expect.poll(() => dialogo.count()).toBe(0);
    expect(estado.emissoes).toEqual([]);
    expect(await emitirAgora.evaluate((botao) => botao === document.activeElement)).toBe(true);
    await pagina.keyboard.press('Enter');
    await dialogo.waitFor();
    await pagina.keyboard.press('Enter');
    await expect.poll(() => dialogo.count()).toBe(0);
    expect(estado.emissoes).toEqual([]);
    estado.adiarEmissao = true;
    await emitirAgora.click();
    await dialogo.getByRole('button', { name: 'Emitir agora', exact: true }).click();
    await expect.poll(() => estado.liberarEmissao !== null, { timeout: 10000 }).toBe(true);
    expect(await pagina.getByRole('button', { name: 'Emitindo...', exact: true }).count()).toBe(1);
    estado.liberarEmissao?.();
    const tituloEmitida = pagina.getByRole('heading', { name: 'DOF emitida', exact: true });
    await tituloEmitida.waitFor();
    await expect.poll(() => tituloEmitida.evaluate((titulo) => titulo === document.activeElement)).toBe(true);
    await pagina.getByText('Emitida sem conferência', { exact: true }).waitFor();
    expect(estado.emissoes).toHaveLength(1);
    expect(estado.emissoes[0].corpo).toEqual({
      revisao: 2,
      provaFonte: fonteSintetica(estado.rascunho as RascunhoDof, estado.admissao, estado.revisaoFonte).provaFonte,
      provaRelatorio: 'b'.repeat(63) + 'c',
      revisaoConfirmada: true,
    });
    expect(estado.emissoes[0].chave).toMatch(/^[A-Za-z0-9._:-]{16,200}$/);
    // Nenhuma confirmação genérica do navegador (FR-031).
    expect(nativos).toEqual([]);
  });

  it.each([
    ['coordenador', 'Conferida por Coordenador Revisor Ficticio em 02/01/2026'],
    ['autor', 'Conferida pelo autor em 02/01/2026'],
    ['sem_conferencia', 'Emitida sem conferência'],
  ] as const)('mostra a conferência literal na emissão (%s)', async (conferencia, texto) => {
    estado.papel = 'coordenador';
    semearRascunho(estado, coordenadorId);
    estado.conferido = {
      conferidoEm: new Date().toISOString(),
      conferidoPorNome: 'Operador Ficticio',
      revisaoFonte: estado.revisaoFonte,
    };
    estado.conferenciaEmissao = conferencia;
    await pagina.goto(endereco);
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina
      .frameLocator('iframe[title="Prévia da DOF"]')
      .getByText(/PRÉVIA PROVISÓRIA/)
      .waitFor();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await pagina.getByRole('button', { name: 'Emitir DOF', exact: true }).click();
    await pagina
      .getByRole('dialog', { name: 'Emitir DOF' })
      .getByRole('button', { name: 'Emitir DOF', exact: true })
      .click();
    const tituloEmitida = pagina.getByRole('heading', { name: 'DOF emitida', exact: true });
    await tituloEmitida.waitFor();
    // O botão "Emitir DOF" saiu da tela: o foco vai ao título "DOF emitida", na revisão (WCAG 2.4.3).
    await expect.poll(() => tituloEmitida.evaluate((titulo) => titulo === document.activeElement)).toBe(true);
    await pagina.getByText(texto, { exact: true }).waitFor();
  });

  it('mostra "Emissão indisponível: modelo aguardando aprovação" antes da revisão e "PDF falhou; nova tentativa automática" no Histórico', async () => {
    estado.papel = 'coordenador';
    semearRascunho(estado, coordenadorId);
    estado.conferido = {
      conferidoEm: new Date().toISOString(),
      conferidoPorNome: 'Operador Ficticio',
      revisaoFonte: estado.revisaoFonte,
    };
    await pagina.route(`**/api/v1/documentos/${documentoId}/emitir`, (rota) =>
      responder(rota, 409, {
        detail:
          'Emissão operacional bloqueada: regra/template provisórios ainda não aprovados. Registre a aprovação com npm run aprovar-modelo.',
      }),
    );
    await pagina.goto(endereco);
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    // Fatia 11: o selo da situação fica no identificador da revisão, estático (sem região viva ao abrir).
    const identificador = pagina.locator('.revisao .identificador-documento');
    await identificador.waitFor();
    expect(await identificador.innerText()).toMatch(/Conferida — aguardando emissão/i);
    expect(await identificador.getAttribute('role')).toBeNull();
    await pagina
      .frameLocator('iframe[title="Prévia da DOF"]')
      .getByText(/PRÉVIA PROVISÓRIA/)
      .waitFor();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await pagina.getByRole('button', { name: 'Emitir DOF', exact: true }).click();
    await pagina
      .getByRole('dialog', { name: 'Emitir DOF' })
      .getByRole('button', { name: 'Emitir DOF', exact: true })
      .click();
    const indisponivel = pagina
      .locator('.aviso-situacao')
      .filter({ hasText: 'Emissão indisponível: modelo aguardando aprovação' });
    await indisponivel.waitFor();
    // O estado aparece antes da revisão (acima da confirmação) e explica o botão bloqueado (FR-032).
    expect(
      await indisponivel.evaluate((elemento) => {
        const caixa = [...document.querySelectorAll('label')].find(
          (rotulo) => rotulo.textContent === 'Revisei a prévia',
        );
        return Boolean(caixa && elemento.compareDocumentPosition(caixa) & Node.DOCUMENT_POSITION_FOLLOWING);
      }),
    ).toBe(true);
    // Depois da recusa, o estado é anunciado (região viva); ao abrir, ele seria estático.
    expect(await indisponivel.getAttribute('role')).toBe('status');
    const emitir = pagina.getByRole('button', { name: 'Emitir DOF', exact: true });
    expect(await emitir.isDisabled()).toBe(true);
    expect(await motivoDe(emitir)).toBe('Emissão indisponível: modelo aguardando aprovação.');
    // Nada de termo técnico da recusa do serviço.
    expect(await pagina.locator('main').innerText()).not.toMatch(/npm run|template|Emissão operacional bloqueada/);

    await pagina.route(
      (url) => url.pathname === '/api/v1/emissoes',
      (rota) =>
        responder(rota, 200, {
          proximoCursor: null,
          itens: [
            {
              exclusaoEmAndamento: false,
              emissaoId: emissaoOrigemId,
              documentoId: documentoOrigemId,
              tipo: 'DOF',
              numero: 'DOF/2026/7',
              emitidoEm: '2026-01-02T12:00:00.000Z',
              emitidoPorNome: 'Coordenador Ficticio',
              autorNome: 'Autor fictício',
              conferencia: 'coordenador',
              conferidoPorNome: 'Conferente fictício',
              conferidoEm: '2026-01-02T11:00:00.000Z',
              status: 'emitido',
              canceladoEm: null,
              pdf: { status: 'falhou', tentativas: 1, erro: 'Erro fictício.', disponivel: false },
              nome,
              matricula,
              revisao: 3,
              podeCopiar: false,
              podeCancelar: false,
              podeBaixar: true,
              podeExcluir: false,
            },
          ],
        }),
    );
    pagina.once('dialog', (dialogo) => void dialogo.accept());
    await pagina.getByRole('button', { name: 'Documentos emitidos', exact: true }).click();
    const linha = pagina.getByRole('row').filter({ hasText: 'DOF/2026/7' });
    await linha.waitFor();
    expect(await linha.innerText()).toContain('PDF falhou; nova tentativa automática');
  });

  it('"Emitir agora" da DOF recusado por modelo sem aprovação mostra o mesmo estado da DTC: aviso antes da revisão e botão bloqueado', async () => {
    estado.papel = 'coordenador';
    semearRascunho(estado, coordenadorId);
    await pagina.route(`**/api/v1/documentos/${documentoId}/emitir`, (rota) =>
      responder(rota, 409, {
        detail:
          'Emissão operacional bloqueada: regra/template provisórios ainda não aprovados. Registre a aprovação com npm run aprovar-modelo.',
      }),
    );
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Concluir');
    await pagina.getByText('Nenhuma pendência encontrada nesta verificação.').waitFor();
    await pagina.getByRole('radio', { name: 'Emitir agora' }).check();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    const emitirAgora = pagina.getByRole('button', { name: 'Emitir agora', exact: true });
    await emitirAgora.click();
    await pagina
      .getByRole('dialog', { name: 'Emitir agora' })
      .getByRole('button', { name: 'Emitir agora', exact: true })
      .click();
    const indisponivel = pagina
      .locator('.aviso-situacao')
      .filter({ hasText: 'Emissão indisponível: modelo aguardando aprovação' });
    await indisponivel.waitFor();
    expect(await indisponivel.innerText()).toContain('O modelo de DOF ainda não tem aprovação formal');
    expect(
      await indisponivel.evaluate((elemento) => {
        const caixa = [...document.querySelectorAll('label')].find(
          (rotulo) => rotulo.textContent === 'Revisei a prévia',
        );
        return Boolean(caixa && elemento.compareDocumentPosition(caixa) & Node.DOCUMENT_POSITION_FOLLOWING);
      }),
    ).toBe(true);
    expect(await emitirAgora.isDisabled()).toBe(true);
    expect(await motivoDe(emitirAgora)).toBe('Emissão indisponível: modelo aguardando aprovação.');
    expect(await pagina.locator('main').innerText()).not.toMatch(/npm run|template|Emissão operacional bloqueada/);
    // A conferência continua disponível: só a emissão fica bloqueada.
    await pagina.getByRole('radio', { name: 'Conferir eu mesmo, sem emitir' }).check();
    expect(await pagina.getByRole('button', { name: 'Conferir', exact: true }).isEnabled()).toBe(true);
  });

  it('"Emitir agora" com alterações não salvas grava antes; se a emissão falhar, diz "Rascunho salvo; a emissão não foi feita"', async () => {
    estado.papel = 'coordenador';
    semearRascunho(estado, coordenadorId, { processo: null });
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    await pagina.getByLabel('Motivo da alteração').fill('Processo antes de emitir');
    await selecionarAba(pagina, 'Concluir');
    await pagina.getByRole('radio', { name: 'Emitir agora' }).check();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await pagina.getByRole('button', { name: 'Emitir agora', exact: true }).click();
    const dialogo = pagina.getByRole('dialog', { name: 'Emitir agora' });
    expect(await dialogo.innerText()).toContain('Com alterações não salvas: serão salvas antes de emitir.');
    // Cancelar no diálogo: nada é gravado.
    await dialogo.getByRole('button', { name: 'Cancelar', exact: true }).click();
    expect(estado.escritas).toBe(0);
    await pagina.route(`**/api/v1/documentos/${documentoId}/emitir`, (rota) =>
      responder(rota, 409, { detail: 'A revisão da DOF mudou.' }),
    );
    await pagina.getByRole('button', { name: 'Emitir agora', exact: true }).click();
    await dialogo.getByRole('button', { name: 'Emitir agora', exact: true }).click();
    await pagina
      .getByRole('alert')
      .getByText('Rascunho salvo; a emissão não foi feita: A revisão da DOF mudou.')
      .waitFor();
    expect(estado.rascunho).toMatchObject({ revisao: 3, processo: '1234/5678' });
    expect(estado.gravacoes).toHaveLength(1);
    expect(nativos).toEqual([]);
  });
});
