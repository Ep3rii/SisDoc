// Interface de rascunhos com API sintética: download que falha, cópia a partir de Documentos emitidos e exclusão em andamento.

import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ROTULOS_DTC } from '@sisdoc/contratos';
import { maisAcoes } from './apoio/rascunhos-navegacao.js';
import { documentoId as documentoDtcId, nomes, previaDtc } from './visual/fixtures';
import { usarPreviaWeb } from './apoio/previa-web.js';
import {
  documentoId,
  documentoOrigemId,
  emissaoOrigemId,
  matricula,
  nome,
  responder,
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

  it('mostra erro recuperável quando o download de uma tela falha', async () => {
    estado.papel = 'admin';
    await pagina.route('**/assets/auditoria-*.js', (rota) => rota.abort('failed'));
    await pagina.goto(endereco);
    await pagina.getByRole('button', { name: 'Administração', exact: true }).click();
    await pagina.getByRole('button', { name: 'Auditoria', exact: true }).click();
    await pagina.getByRole('alert').getByText('Não foi possível abrir esta tela.').waitFor();
    expect(await pagina.getByRole('button', { name: 'Recarregar aplicação' }).isVisible()).toBe(true);
    await pagina.getByRole('button', { name: 'Início', exact: true }).click();
    await pagina.getByText('Busque por nome, CPF ou matrícula', { exact: false }).first().waitFor();
  });

  it('copia uma emissão de Documentos emitidos e abre direto o rascunho criado, sem botão de emissão no editor', async () => {
    await pagina.goto(endereco);
    await pagina.getByRole('button', { name: 'Documentos emitidos', exact: true }).click();
    await maisAcoes(pagina, 'DOF/2026/7', 'Copiar como rascunho');
    await pagina
      .getByRole('dialog', { name: 'Copiar como rascunho' })
      .getByRole('button', { name: 'Criar rascunho', exact: true })
      .click();
    await pagina.getByRole('tablist', { name: 'Etapas da DOF', exact: true }).waitFor();
    expect(estado.rascunho?.id).toBe(documentoId);
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}`);
    expect(await pagina.getByRole('button', { name: /^Emitir (PDF|DOF|DTC)/ }).count()).toBe(0);
    await pagina.getByText('DOF/2026/7', { exact: false }).first().waitFor();
    // O foco vai para o título do editor aberto, não fica perdido no corpo da página.
    expect(
      await pagina.getByRole('heading', { name: /^DOF —/ }).evaluate((titulo) => document.activeElement === titulo),
    ).toBe(true);
  });

  it('copia uma DTC emitida de Documentos emitidos e abre o documento com a faixa "Cópia de" e o foco no título', async () => {
    const dtcOrigemId = '88888888-8888-4888-8888-888888888888';
    const emissaoDtcId = '99999999-9999-4999-8999-999999999999';
    const config = { perfil: 'analista', estado: 'dados', viewport: { width: 1366, height: 768 }, zoom: 100 } as const;
    let copias = 0;
    await pagina.route(
      (url) => url.pathname === '/api/v1/emissoes',
      (rota) =>
        responder(rota, 200, {
          proximoCursor: null,
          itens: [
            {
              exclusaoEmAndamento: false,
              emissaoId: emissaoDtcId,
              documentoId: dtcOrigemId,
              tipo: 'DTC_IPAM',
              numero: 'DTC-IPAM/2026/4',
              emitidoEm: '2026-01-02T12:00:00.000Z',
              emitidoPorNome: 'Coordenador Ficticio',
              autorNome: 'Autor fictício',
              conferencia: 'coordenador',
              conferidoPorNome: 'Conferente fictício',
              conferidoEm: '2026-01-02T11:00:00.000Z',
              status: 'emitido',
              canceladoEm: null,
              pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
              nome,
              matricula,
              revisao: 2,
              podeCopiar: true,
              podeCancelar: false,
              podeBaixar: true,
              podeExcluir: false,
            },
          ],
        }),
    );
    await pagina.route(`**/api/v1/dtc/${dtcOrigemId}/copia`, (rota) => {
      copias += 1;
      return responder(rota, 201, { documentoId: documentoDtcId, revisao: 1, origemEmissaoId: emissaoDtcId });
    });
    await pagina.route(`**/api/v1/dtc/${documentoDtcId}/previa`, (rota) =>
      responder(rota, 200, previaDtc(config, 'DTC_IPAM', false)),
    );
    await pagina.goto(endereco);
    await pagina.getByRole('button', { name: 'Documentos emitidos', exact: true }).click();
    await maisAcoes(pagina, 'DTC-IPAM/2026/4', 'Copiar como rascunho');
    await pagina
      .getByRole('dialog', { name: 'Copiar como rascunho' })
      .getByRole('button', { name: 'Criar rascunho', exact: true })
      .click();
    const titulo = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} — ${nomes(config)}`, exact: true });
    await titulo.waitFor();
    expect(copias).toBe(1);
    expect(new URL(pagina.url()).hash).toBe(`#/dtcs/${documentoDtcId}`);
    await pagina
      .getByText(
        'Cópia de DTC-IPAM/2026/4: rascunho novo criado a partir da emissão. A emissão original não foi alterada.',
        { exact: true },
      )
      .waitFor();
    // Fatia 12: a cópia abre no assistente da DTC, na etapa Dados, pronta para editar.
    expect(
      await pagina
        .getByRole('tablist', { name: 'Etapas da DTC', exact: true })
        .getByRole('tab', { name: '1. Dados', exact: true })
        .getAttribute('aria-selected'),
    ).toBe('true');
    expect(await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).isVisible()).toBe(true);
    expect(await titulo.evaluate((elemento) => document.activeElement === elemento)).toBe(true);
  });

  it('protege o motivo da exclusão em andamento: fechar pede confirmação; recusada, nada se perde e a cópia segue depois', async () => {
    estado.papel = 'coordenador';
    // Proteção: hoje a matriz real não dá a analista nem a coordenador a exclusão (é do admin, que não copia). O teste
    // força podeExcluir só para provar a ordem das confirmações, caso uma ação editável chegue a esses perfis.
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
              pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
              nome,
              matricula,
              revisao: 3,
              podeCopiar: true,
              podeCancelar: false,
              podeBaixar: true,
              podeExcluir: true,
            },
          ],
        }),
    );
    const dialogos: string[] = [];
    let aceitar = false;
    pagina.on('dialog', (dialogo) => {
      dialogos.push(dialogo.message());
      void (aceitar ? dialogo.accept() : dialogo.dismiss());
    });
    await pagina.goto(endereco);
    await pagina.getByRole('button', { name: 'Documentos emitidos', exact: true }).click();
    await maisAcoes(pagina, 'DOF/2026/7', 'Excluir…');
    const exclusao = pagina.getByRole('dialog', { name: 'Excluir documento', exact: true });
    await exclusao.getByLabel('Motivo da exclusão').fill('Motivo fictício em andamento');
    // Esc com o motivo digitado: a saída é confirmada (nativa, R12); recusada, o diálogo e o texto ficam.
    await pagina.keyboard.press('Escape');
    await expect.poll(() => dialogos.length).toBe(1);
    expect(dialogos[0]).toMatch(/^Há alterações não salvas/);
    expect(await exclusao.getByLabel('Motivo da exclusão').inputValue()).toBe('Motivo fictício em andamento');
    expect(estado.escritas).toBe(0);
    aceitar = true;
    await exclusao.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect.poll(() => exclusao.count()).toBe(0);
    expect(dialogos).toHaveLength(2);
    // Sem nada pendente, a cópia não pede outra confirmação de saída; só o diálogo único da criação.
    await maisAcoes(pagina, 'DOF/2026/7', 'Copiar como rascunho');
    const criar = pagina.getByRole('dialog', { name: 'Copiar como rascunho' });
    await criar.waitFor();
    expect(await criar.innerText()).toContain('DOF/2026/7');
    expect(dialogos).toHaveLength(2);
    expect(estado.escritas).toBe(0);
    await criar.getByRole('button', { name: 'Criar rascunho', exact: true }).click();
    await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
    expect(dialogos).toHaveLength(2);
    expect(estado.escritas).toBe(1);
  });
});
