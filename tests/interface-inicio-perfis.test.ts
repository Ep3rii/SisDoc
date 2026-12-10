// Fatia 8 (T131; US5 cenas 1 a 4; FR-003, FR-018, FR-023, FR-024; contracts/pendencias.md): Início com os cartões de
// pendências por perfil, contadores no menu, painel do admin e "Continuar de onde parei", com API inteiramente fictícia.
import { beforeAll, describe, expect, it } from 'vitest';
import { menu, pendencias, prepararInicio } from './apoio/inicio-navegador.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { documentoId } from './visual/fixtures';

const previa = usarPreviaWeb();
const { abrir } = prepararInicio(previa);
let endereco: string;
beforeAll(() => ({ endereco } = previa));

describe('Início por perfil', () => {
  it('mostra ao analista os quatro cartões com contador, sem "Aguardando minha conferência", e os contadores no menu (US5 cena 1)', async () => {
    const { pagina, mock } = await abrir('analista');
    try {
      await pagina.goto(`${endereco}#/inicio`);
      const regiao = pendencias(pagina);
      await regiao.waitFor();
      const titulos = await regiao.getByRole('heading', { level: 4 }).allTextContents();
      expect(titulos).toEqual(['Meus rascunhos', 'Devolvidas a mim', 'Encaminhadas por mim', 'Prontas para emitir']);
      // Nome acessível com a contagem; dois grupos no mesmo cartão viram dois botões.
      for (const nome of [
        'Meus rascunhos (3): ver 2 DOFs',
        'Meus rascunhos (3): ver 1 DTC',
        'Devolvidas a mim (2): ver as DTCs',
        'Encaminhadas por mim (1): abrir a DOF',
        'Prontas para emitir (1): abrir a DOF',
      ]) {
        expect(await regiao.getByRole('button', { name: nome, exact: true }).count(), nome).toBe(1);
      }
      // FR-018: o modelo da DOF sem aprovação aparece no cartão de quem emite, antes da revisão.
      const prontas = regiao
        .getByRole('listitem')
        .filter({ has: pagina.getByRole('heading', { name: 'Prontas para emitir' }) });
      expect(await prontas.innerText()).toContain('Emissão indisponível: modelo aguardando aprovação (DOF)');
      // FR-003: contadores no menu; "Aguardando minha conferência" só para quem recebe encaminhamentos.
      await menu(pagina).getByRole('button', { name: 'Devolvidas a mim: 2', exact: true }).waitFor();
      expect(
        await menu(pagina)
          .getByRole('button', { name: /^Aguardando minha conferência/ })
          .count(),
      ).toBe(0);
      expect(await pagina.getByRole('heading', { name: 'Aguardando minha conferência' }).count()).toBe(0);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('abre o documento quando o cartão tem um só e a lista da aba quando tem mais (US5; FR-023)', async () => {
    const { pagina, mock } = await abrir('analista');
    try {
      await pagina.goto(`${endereco}#/inicio`);
      await pendencias(pagina).getByRole('button', { name: 'Devolvidas a mim (2): ver as DTCs', exact: true }).click();
      await pagina.waitForURL(/#\/dtcs\/devolvidas$/);
      await pagina.goBack();
      await pendencias(pagina).waitFor();
      await pendencias(pagina)
        .getByRole('button', { name: 'Encaminhadas por mim (1): abrir a DOF', exact: true })
        .click();
      await pagina.waitForURL(new RegExp(`#/dofs/${documentoId}$`));
      await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
      await pagina.goBack();
      await pendencias(pagina)
        .getByRole('button', { name: 'Prontas para emitir (1): abrir a DOF', exact: true })
        .click();
      // O conferido abre na revisão.
      await pagina.waitForURL(new RegExp(`#/dofs/${documentoId}/revisao$`));
      await pagina.goBack();
      await pendencias(pagina).getByRole('button', { name: 'Meus rascunhos (3): ver 1 DTC', exact: true }).click();
      await pagina.waitForURL(/#\/dtcs\/rascunhos$/);
      // O contador do menu leva ao mesmo destino do cartão.
      await menu(pagina).getByRole('button', { name: 'Devolvidas a mim: 2', exact: true }).click();
      await pagina.waitForURL(/#\/dtcs\/devolvidas$/);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('mostra ao coordenador também "Aguardando minha conferência", no Início e no menu, com o aviso do modelo (US5 cena 2)', async () => {
    const { pagina, mock } = await abrir('coordenador');
    try {
      await pagina.goto(`${endereco}#/inicio`);
      const regiao = pendencias(pagina);
      await regiao.waitFor();
      expect(await regiao.getByRole('heading', { level: 4 }).allTextContents()).toEqual([
        'Aguardando minha conferência',
        'Prontas para emitir',
        'Meus rascunhos',
        'Devolvidas a mim',
        'Encaminhadas por mim',
      ]);
      const aguardando = regiao
        .getByRole('listitem')
        .filter({ has: pagina.getByRole('heading', { name: 'Aguardando minha conferência' }) });
      expect(await aguardando.innerText()).toContain('Emissão indisponível: modelo aguardando aprovação (DOF)');
      await menu(pagina).getByRole('button', { name: 'Aguardando minha conferência: 3', exact: true }).waitFor();
      await regiao.getByRole('button', { name: 'Aguardando minha conferência (3): ver as DOFs', exact: true }).click();
      await pagina.waitForURL(/#\/dofs\/encaminhadas$/);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('mostra ao admin o painel de dados, sem filas de documento nem contadores (US5 cena 3)', async () => {
    const { pagina, mock, contar } = await abrir('admin');
    try {
      await pagina.goto(`${endereco}#/inicio`);
      const painel = pagina.getByRole('region', { name: 'Painel do administrador', exact: true });
      await painel.waitFor();
      for (const titulo of [
        'Última importação',
        'Atualização automática',
        'Usuários bloqueados',
        'Exclusões de documentos',
      ]) {
        await painel.getByRole('heading', { name: titulo, exact: true }).waitFor();
      }
      const texto = await painel.innerText();
      expect(texto).toContain('3 problemas para conferir');
      expect(texto).toContain('Não configurada');
      expect(texto).toContain('2 pendentes');
      expect(texto).toContain('1 com falha');
      expect(texto).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(await pendencias(pagina).count()).toBe(0);
      expect(
        await menu(pagina)
          .getByRole('button', { name: /^Devolvidas a mim/ })
          .count(),
      ).toBe(0);
      expect(contar('pendencias')).toBe(0);
      await painel.getByRole('button', { name: 'Ver importações realizadas', exact: true }).click();
      await pagina.waitForURL(/#\/dados\/importacoes$/);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });
});
