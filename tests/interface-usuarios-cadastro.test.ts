// Administração de usuários (lista, formulário, criação, perfis, etiquetas e desativação) com API fictícia.
import os from 'node:os';
import path from 'node:path';
import { perfilPermiteAcao } from '@sisdoc/contratos';
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { descricaoPerfil } from '../apps/web/src/administracao/perfis.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { prepararAdministracaoUsuarios, usuarioInicial, type SimulacaoUsuarios } from './apoio/usuarios-simulados.js';

describe('administração de usuários com API fictícia', () => {
  const previa = usarPreviaWeb();
  const tela = prepararAdministracaoUsuarios(previa);
  let endereco: string;
  let pagina: Page;
  let sim: SimulacaoUsuarios;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, sim } = tela));

  // Fatia 6 (T111; FR-001): a área Administração tem endereço próprio e sobrevive ao F5.
  it('mantém Usuários no F5, com título próprio e a seção marcada', async () => {
    expect(new URL(pagina.url()).hash).toBe('#/admin/usuarios');
    expect(await pagina.title()).toBe('Usuários · SisDoc');
    await pagina.reload();
    await pagina.getByRole('heading', { name: 'Usuários cadastrados', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/admin/usuarios');
    const secoes = pagina.getByRole('navigation', { name: 'Seções da Administração', exact: true });
    expect(await secoes.getByRole('button').allTextContents()).toEqual(['Usuários', 'Auditoria']);
    expect(await secoes.getByRole('button', { name: 'Usuários', exact: true }).getAttribute('aria-current')).toBe(
      'page',
    );
    // O endereço antigo continua funcionando e vira o novo.
    await pagina.goto(`${endereco}#/administracao/usuarios`);
    await expect.poll(() => new URL(pagina.url()).hash).toBe('#/admin/usuarios');
    await pagina.getByRole('heading', { name: 'Usuários cadastrados', exact: true }).waitFor();
  });

  it('mostra lista primeiro e abre formulário acessível em duas colunas até 640px', async () => {
    expect(await pagina.getByLabel('Senha inicial', { exact: true }).count()).toBe(0);
    expect(await pagina.getByRole('dialog').count()).toBe(0);
    // Fatia 4 (FR-028): a edição abre num diálogo, que fecha por Esc antes de abrir o de novo usuário.
    await pagina.getByRole('button', { name: 'Editar Usuário fictício' }).click();
    await pagina.getByRole('dialog', { name: 'Editar Usuário fictício', exact: true }).waitFor();
    await pagina.keyboard.press('Escape');
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
    await pagina.getByRole('button', { name: 'Novo usuário', exact: true }).click();
    const modal = pagina.getByRole('dialog', { name: 'Novo usuário', exact: true });
    await modal.waitFor();
    expect(await modal.getByLabel('Matrícula', { exact: true }).evaluate((el) => el === document.activeElement)).toBe(
      true,
    );
    expect(await modal.getByRole('checkbox', { name: 'Exigir troca de senha no primeiro acesso' }).isChecked()).toBe(
      true,
    );
    expect(await modal.getByRole('checkbox', { name: 'Exigir troca de senha no primeiro acesso' }).isDisabled()).toBe(
      true,
    );
    expect(await modal.locator('#regras-senha-inicial').textContent()).toContain('Entre 10 e 1024 caracteres');
    expect(await modal.locator('#regras-senha-inicial').textContent()).toContain('lista local de senhas comuns');
    expect(await modal.getByLabel('Senha inicial', { exact: true }).getAttribute('aria-describedby')).toBe(
      'regras-senha-inicial',
    );
    for (const largura of [1366, 768, 390]) {
      await pagina.setViewportSize({ width: largura, height: 900 });
      const caixa = await modal.boundingBox();
      if (!caixa) throw new Error('Modal não visível.');
      expect(caixa.width).toBeLessThanOrEqual(640);
      expect(caixa.x).toBeGreaterThanOrEqual(0);
      expect(caixa.x + caixa.width).toBeLessThanOrEqual(largura);
      const colunas = await modal
        .locator('.formulario-usuario')
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      expect(colunas).toBe(largura <= 600 ? 1 : 2);
      expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(largura);
      await pagina.screenshot({ path: path.join(os.tmpdir(), `sisdoc-usuarios-${largura}.png`), fullPage: true });
    }
    await pagina.keyboard.press('Escape');
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
    expect(
      await pagina
        .getByRole('button', { name: 'Novo usuário', exact: true })
        .evaluate((el) => el === document.activeElement),
    ).toBe(true);
  });

  async function preencher() {
    await pagina.getByRole('button', { name: 'Novo usuário', exact: true }).click();
    const modal = pagina.getByRole('dialog', { name: 'Novo usuário', exact: true });
    await modal.getByLabel('Matrícula', { exact: true }).fill('NOVO-FICTICIO');
    await modal.getByLabel('Nome', { exact: true }).fill('Novo usuário fictício');
    await modal.getByLabel('Senha inicial', { exact: true }).fill('SenhaFicticiaLonga!12345');
    return modal;
  }

  it('preserva dados em falha e exige confirmação para descartar cadastro por Escape', async () => {
    const modal = await preencher();
    sim.falha = true;
    await modal.getByRole('button', { name: 'Criar usuário', exact: true }).click();
    await modal.getByRole('alert').getByText('Já existe um usuário com essa matrícula.').waitFor();
    expect(await modal.getByLabel('Senha inicial', { exact: true }).inputValue()).toBe('SenhaFicticiaLonga!12345');
    pagina.once('dialog', (dialogo) => void dialogo.dismiss());
    await pagina.keyboard.press('Escape');
    expect(await modal.isVisible()).toBe(true);
    expect(await modal.getByLabel('Matrícula', { exact: true }).inputValue()).toBe('NOVO-FICTICIO');
    pagina.once('dialog', (dialogo) => void dialogo.accept());
    await modal.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
    await pagina.getByRole('button', { name: 'Novo usuário', exact: true }).click();
    expect(await modal.getByLabel('Senha inicial', { exact: true }).inputValue()).toBe('');
  });

  it('cria com contrato atual, fecha modal e atualiza lista sem persistir senha no navegador', async () => {
    const modal = await preencher();
    await modal.getByLabel('Perfil', { exact: true }).selectOption('coordenador');
    await modal.getByRole('button', { name: 'Criar usuário', exact: true }).click();
    await pagina.getByRole('button', { name: 'Editar Novo usuário fictício' }).waitFor();
    expect(sim.pedido).toEqual({
      matricula: 'NOVO-FICTICIO',
      nome: 'Novo usuário fictício',
      email: null,
      papel: 'coordenador',
      senha: 'SenhaFicticiaLonga!12345',
    });
    expect(await pagina.getByRole('dialog').count()).toBe(0);
    expect(await pagina.getByText('Há alterações não salvas.', { exact: true }).count()).toBe(0);
    expect(await pagina.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    await pagina.getByRole('button', { name: 'Novo usuário', exact: true }).click();
    expect(await modal.getByLabel('Senha inicial', { exact: true }).inputValue()).toBe('');
    await pagina.keyboard.press('Escape');
  });

  // Fatia 4 (T077; US8 cena 1; FR-028): criar, editar e redefinir senha em diálogos; descrição dos perfis tirada da matriz.
  const DESCRICOES = {
    analista:
      'Consulta servidores; prepara DOF e DTC; confere os próprios documentos; encaminha ao coordenador quando quer revisão; emite os próprios documentos.',
    coordenador: 'Também recebe encaminhamentos, confere, devolve com motivo e emite; vê as emissões de todos.',
    admin:
      'Consulta documentos; cuida de dados, usuários e auditoria; cancela e exclui emissões; não prepara, não confere e não emite.',
  } as const;

  it('descreve cada perfil com o texto tirado da matriz de permissões (data-model §3)', async () => {
    for (const [papel, texto] of Object.entries(DESCRICOES)) {
      expect(descricaoPerfil(papel as keyof typeof DESCRICOES)).toBe(texto);
    }
    // A frase acompanha a matriz: sem "emitir", o analista deixa de "emitir os próprios documentos".
    const semEmitir = (papel: keyof typeof DESCRICOES, acao: Parameters<typeof perfilPermiteAcao>[1]) =>
      acao === 'emitir' ? false : perfilPermiteAcao(papel, acao);
    expect(descricaoPerfil('analista', semEmitir)).not.toContain('emite');
    await pagina.getByRole('button', { name: 'Novo usuário', exact: true }).click();
    const modal = pagina.getByRole('dialog', { name: 'Novo usuário', exact: true });
    for (const [papel, texto] of Object.entries(DESCRICOES)) {
      await modal.getByLabel('Perfil', { exact: true }).selectOption(papel);
      const descricao = await modal.getByLabel('Perfil', { exact: true }).getAttribute('aria-describedby');
      expect(descricao).toBeTruthy();
      expect(await modal.locator(`[id="${descricao}"]`).innerText()).toBe(texto);
    }
    await pagina.keyboard.press('Escape');
  });

  it('mostra as etiquetas "Inativo" e "Troca de senha pendente" e edita em diálogo com a matrícula só para leitura', async () => {
    sim.usuarios = [{ ...usuarioInicial, ativo: false }];
    await pagina.getByRole('button', { name: 'Atualizar lista', exact: true }).click();
    const linha = pagina.getByRole('row').filter({ hasText: 'FICTICIO-01' });
    await linha.locator('.etiqueta', { hasText: 'Inativo' }).waitFor();
    expect(await linha.locator('.etiqueta', { hasText: 'Troca de senha pendente' }).count()).toBe(1);
    const editar = pagina.getByRole('button', { name: 'Editar Usuário fictício' });
    await editar.click();
    const modal = pagina.getByRole('dialog', { name: 'Editar Usuário fictício', exact: true });
    await modal.waitFor();
    const campoMatricula = modal.getByLabel('Matrícula', { exact: true });
    expect(await campoMatricula.inputValue()).toBe('FICTICIO-01');
    expect(await campoMatricula.getAttribute('readonly')).not.toBeNull();
    expect(await modal.locator('.matricula-destaque').count()).toBe(1);
    const descricao = await modal.getByLabel('Perfil', { exact: true }).getAttribute('aria-describedby');
    expect(await modal.locator(`[id="${descricao}"]`).innerText()).toBe(DESCRICOES.analista);
    await modal.getByLabel('Nome', { exact: true }).fill('Usuário fictício alterado');
    await modal.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    await expect.poll(() => sim.alteracoes.length).toBe(1);
    expect(sim.alteracoes[0]).toMatchObject({ nome: 'Usuário fictício alterado', ativo: false });
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
  });

  it('pede confirmação no diálogo único para desativar e redefine a senha em diálogo próprio', async () => {
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    await pagina.getByRole('button', { name: 'Editar Usuário fictício' }).click();
    const modal = pagina.getByRole('dialog', { name: 'Editar Usuário fictício', exact: true });
    await modal.getByRole('checkbox', { name: 'Usuário ativo' }).uncheck();
    await modal.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    const confirmar = pagina.locator('dialog[data-dialogo="confirmacao"]');
    await confirmar.waitFor();
    expect(await confirmar.getAttribute('aria-labelledby')).toBeTruthy();
    expect(await pagina.getByRole('dialog', { name: 'Desativar usuário', exact: true }).count()).toBe(1);
    const resumo = await confirmar.innerText();
    for (const trecho of ['Usuário fictício', 'FICTICIO-01', 'Analista']) expect(resumo).toContain(trecho);
    await pagina.keyboard.press('Escape');
    await expect.poll(() => confirmar.count()).toBe(0);
    expect(sim.alteracoes).toEqual([]);
    await modal.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
    await confirmar.getByRole('button', { name: 'Desativar', exact: true }).click();
    await expect.poll(() => sim.alteracoes.length).toBe(1);
    expect(sim.alteracoes[0].ativo).toBe(false);
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
    // A lista é relida e o botão "Editar" que abriu o diálogo sai da tela: o foco vai ao título da lista (WCAG 2.4.3).
    const titulo = pagina.getByRole('heading', { name: 'Usuários cadastrados', exact: true });
    await expect.poll(() => titulo.evaluate((elemento) => elemento === document.activeElement)).toBe(true);

    await pagina.getByRole('button', { name: 'Redefinir senha de Usuário fictício', exact: true }).click();
    const senha = pagina.getByRole('dialog', { name: 'Redefinir senha de Usuário fictício', exact: true });
    await senha.waitFor();
    await senha.getByLabel('Nova senha', { exact: true }).fill('NovaSenhaFicticia!123');
    await senha.getByLabel('Confirme a nova senha', { exact: true }).fill('NovaSenhaFicticia!123');
    await senha.getByRole('button', { name: 'Redefinir senha', exact: true }).click();
    await expect.poll(() => sim.redefinicoes).toEqual(['NovaSenhaFicticia!123']);
    await expect.poll(() => pagina.getByRole('dialog').count()).toBe(0);
    await expect.poll(() => titulo.evaluate((elemento) => elemento === document.activeElement)).toBe(true);
    expect(nativos).toEqual([]);
  });
});
