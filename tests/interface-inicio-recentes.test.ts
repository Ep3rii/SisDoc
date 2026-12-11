// Fatia 8 (T131; US5 cenas 1 a 4; FR-003, FR-018, FR-023, FR-024; contracts/pendencias.md): Início com os cartões de
// pendências por perfil, contadores no menu, painel do admin e "Continuar de onde parei", com API inteiramente fictícia.
import type { BrowserContext, Page } from 'playwright';
import { documentoId, pessoaId, uuid, vinculoId } from './visual/fixtures';
import { beforeAll, describe, expect, it } from 'vitest';
import { CHAVE_RECENTES, pendencias, prepararInicio } from './apoio/inicio-navegador.js';
import { usarPreviaWeb } from './apoio/previa-web.js';

const previa = usarPreviaWeb();
const { abrir, comContexto } = prepararInicio(previa);
let endereco: string;
beforeAll(() => ({ endereco } = previa));

/** Guarda, só no primeiro carregamento da sessão, um item sem acesso e uma DOF acessível nos recentes. */
async function semearRecentes(contexto: BrowserContext, semAcesso: string, em: string) {
  await contexto.addInitScript(
    ({ chave, valor }) => {
      if (!sessionStorage.getItem('semeado')) {
        localStorage.setItem(chave, valor);
        sessionStorage.setItem('semeado', '1');
      }
    },
    {
      chave: CHAVE_RECENTES,
      valor: JSON.stringify([
        { t: 'dtc', id: semAcesso, em },
        { t: 'dof', id: documentoId, em },
      ]),
    },
  );
}

/** GET /recentes devolve só a DOF e descarta o item sem acesso. */
async function responderRecentesComDescarte(pagina: Page, semAcesso: string) {
  await pagina.route('**/api/v1/recentes?**', (rota) =>
    rota.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        itens: [{ item: `d:${documentoId}`, rotulo: 'DOF · Servidor fictício visual', situacao: 'rascunhos' }],
        descartados: [`t:${semAcesso}`],
      }),
    }),
  );
}

/** Conteúdo fora do formato (nome guardado por versão antiga ou adulterado): ignorado, sem pedir rótulos. */
async function conferirArmazenamentoInvalido(pagina: Page, contar: (rota: string) => number, em: string) {
  for (const invalido of [
    '{',
    JSON.stringify([{ t: 'dof', id: documentoId, em, nome: 'Servidor fictício visual' }]),
    JSON.stringify({ t: 'dof' }),
  ]) {
    await pagina.evaluate(({ chave, valor }) => localStorage.setItem(chave, valor), {
      chave: CHAVE_RECENTES,
      valor: invalido,
    });
    const antes = contar('recentes');
    await pagina.reload();
    await pendencias(pagina).waitFor();
    expect(contar('recentes'), invalido).toBe(antes);
    expect(
      await pagina.getByRole('region', { name: 'Continuar de onde parei', exact: true }).getByRole('button').count(),
      invalido,
    ).toBe(0);
    expect(await pagina.locator('.conteudo > p[role="alert"]').count()).toBe(0);
  }
}

/** A sai e B entra na mesma página (mesmo contexto e mesmo estado da aplicação). */
async function sairEEntrarComoUsuarioB(pagina: Page, sessao: object) {
  await pagina.route('**/api/v1/auth/login', (rota) =>
    rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sessao) }),
  );
  await pagina.route('**/api/v1/auth/me', (rota) =>
    rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sessao) }),
  );
  await pagina.getByRole('button', { name: 'Sair', exact: true }).click();
  await pagina.getByRole('heading', { name: 'Entrar', exact: true }).waitFor();
  await pagina.getByLabel('Matrícula', { exact: true }).fill('VISUAL-B');
  await pagina.getByLabel('Senha', { exact: true }).fill('senha-ficticia-b');
  await pagina.getByRole('button', { name: 'Entrar', exact: true }).click();
  await pagina.waitForURL(/#\/inicio$/);
}

describe('Continuar de onde parei (US5 cena 4; FR-024)', () => {
  it('guarda só { t, id, v?, em }, mostra os rótulos de GET /recentes e sobrevive a fechar e reabrir', async () => {
    await comContexto(async (contexto) => {
      const primeira = await abrir('analista', contexto);
      await primeira.pagina.goto(`${endereco}#/inicio`);
      await pendencias(primeira.pagina).waitFor();
      // Sem itens guardados, o Início não pede nada com dado pessoal (US1 cena 2).
      expect(primeira.contar('recentes')).toBe(0);
      await primeira.pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
      await primeira.pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await primeira.pagina.goto(`${endereco}#/dofs/${documentoId}`);
      await primeira.pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
      const guardado = await primeira.pagina.evaluate((chave) => localStorage.getItem(chave), CHAVE_RECENTES);
      const itens = JSON.parse(guardado ?? 'null') as Array<Record<string, unknown>>;
      expect(itens.map((item) => Object.keys(item).sort())).toEqual([
        ['em', 'id', 't'],
        ['em', 'id', 't', 'v'],
      ]);
      expect(itens.map(({ t, id, v }) => ({ t, id, v }))).toEqual([
        { t: 'dof', id: documentoId, v: undefined },
        { t: 'servidor', id: pessoaId, v: vinculoId },
      ]);
      expect(guardado).not.toMatch(/fictício|Servidor|matrícula/);
      expect(await primeira.pagina.evaluate(() => Object.keys(localStorage))).toEqual([CHAVE_RECENTES]);
      expect(primeira.mock.inesperadas).toEqual([]);
      await primeira.pagina.close();
      primeira.mock.liberar();

      // Reabrir: o Início lê os identificadores guardados e pede só os rótulos.
      const segunda = await abrir('analista', contexto);
      try {
        await segunda.pagina.goto(`${endereco}#/inicio`);
        const recentes = segunda.pagina.getByRole('region', { name: 'Continuar de onde parei', exact: true });
        await recentes.getByRole('button', { name: /^DOF · Servidor fictício visual/ }).waitFor();
        await recentes.getByRole('button', { name: /^Servidor fictício visual · matrícula 15 · vínculo 1/ }).waitFor();
        const pedido = segunda.chamadas.find((chamada) => chamada.startsWith('recentes?')) ?? '';
        expect(new URLSearchParams(pedido.split('?')[1]).getAll('item')).toEqual([
          `d:${documentoId}`,
          `s:${pessoaId}:${vinculoId}`,
        ]);
        await recentes.getByRole('button', { name: /^Servidor fictício visual · matrícula 15/ }).click();
        await segunda.pagina.waitForURL(new RegExp(`#/servidor/${pessoaId}\\?vinculo=${vinculoId}$`));
        expect(segunda.mock.inesperadas).toEqual([]);
      } finally {
        await segunda.pagina.close();
        segunda.mock.liberar();
      }
    });
  });

  it('descarta os itens sem acesso e ignora armazenamento inválido sem erro', async () => {
    await comContexto(async (contexto) => {
      const em = '2026-11-30T12:00:00.000Z';
      const semAcesso = uuid(80);
      await semearRecentes(contexto, semAcesso, em);
      const { pagina, mock, contar } = await abrir('analista', contexto);
      try {
        await responderRecentesComDescarte(pagina, semAcesso);
        await pagina.goto(`${endereco}#/inicio`);
        const recentes = pagina.getByRole('region', { name: 'Continuar de onde parei', exact: true });
        await recentes.getByRole('button', { name: /^DOF · Servidor fictício visual/ }).waitFor();
        await expect
          .poll(
            () =>
              pagina.evaluate(
                (chave) => JSON.parse(localStorage.getItem(chave) ?? '[]').map((item: { id: string }) => item.id),
                CHAVE_RECENTES,
              ),
            { timeout: 10000 },
          )
          .toEqual([documentoId]);
        expect(await recentes.getByRole('button').count()).toBe(1);
        await conferirArmazenamentoInvalido(pagina, contar, em);
        expect(mock.inesperadas).toEqual([]);
      } finally {
        await pagina.close();
        mock.liberar();
      }
    });
  });

  it('não mostra a outro usuário, no mesmo navegador, os recentes de quem saiu (revisão, achado 1)', async () => {
    await comContexto(async (contexto) => {
      const { pagina, mock, contar, chamadas } = await abrir('analista', contexto);
      try {
        const usuarioB = uuid(90);
        const chaveB = `sisdoc:recentes:${usuarioB}`;
        const sessaoB = {
          usuario: {
            id: usuarioB,
            matricula: 'VISUAL-B',
            nome: 'Analista B fictício',
            papel: 'analista',
            trocaSenhaObrigatoria: false,
          },
          csrf: 'b'.repeat(43),
        };
        await pagina.route('**/api/v1/auth/logout', (rota) =>
          rota.fulfill({ status: 200, contentType: 'application/json', body: '{"encerrada":true}' }),
        );
        // O usuário A abre uma ficha e uma DOF.
        await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
        await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
        await pagina.goto(`${endereco}#/dofs/${documentoId}`);
        await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
        const deA = await pagina.evaluate((chave) => localStorage.getItem(chave), CHAVE_RECENTES);
        expect(JSON.parse(deA ?? '[]')).toHaveLength(2);

        await sairEEntrarComoUsuarioB(pagina, sessaoB);
        const recentes = pagina.getByRole('region', { name: 'Continuar de onde parei', exact: true });
        await recentes
          .getByText('Os últimos servidores e documentos abertos neste navegador aparecem aqui.', { exact: true })
          .waitFor();
        await pendencias(pagina).getByRole('heading', { name: 'Devolvidas a mim', exact: true }).waitFor();
        // Nenhum pedido de rótulos com os identificadores de A, nenhum item na tela, e a chave de A intacta e separada.
        expect(contar('recentes')).toBe(0);
        expect(await recentes.getByRole('button').count()).toBe(0);
        expect(await pagina.evaluate((chave) => localStorage.getItem(chave), CHAVE_RECENTES)).toBe(deA);
        expect(await pagina.evaluate(() => Object.keys(localStorage))).toEqual([CHAVE_RECENTES]);

        // O que B abre vai para a chave de B, e o Início de B pede só os itens de B.
        await pagina.goto(`${endereco}#/servidor/${pessoaId}`);
        await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
        await expect
          .poll(() => pagina.evaluate(() => Object.keys(localStorage).sort()), { timeout: 10000 })
          .toEqual([CHAVE_RECENTES, chaveB].sort());
        expect(await pagina.evaluate((chave) => localStorage.getItem(chave), CHAVE_RECENTES)).toBe(deA);
        await pagina.goto(`${endereco}#/inicio`);
        await recentes.getByRole('button', { name: /^Servidor fictício visual/ }).waitFor();
        expect(await recentes.getByRole('button').count()).toBe(1);
        const pedidos = chamadas.filter((chamada) => chamada.startsWith('recentes?'));
        expect(pedidos.map((pedido) => new URLSearchParams(pedido.split('?')[1]).getAll('item'))).toEqual([
          [`s:${pessoaId}`],
        ]);
        expect(mock.inesperadas).toEqual([]);
      } finally {
        await pagina.close();
        mock.liberar();
      }
    });
  });
});
