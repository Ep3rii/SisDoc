// Cenários do login, do Início, da busca, da ficha do servidor e das listas de documentos.
import {
  documentoId as documentoIdVisual,
  pessoaId as pessoaIdVisual,
  usuarioId as usuarioIdVisual,
  vinculoId as vinculoIdVisual,
} from './fixtures';
import { aguardar, buscar, dados, ficha, listas, todos, viewportsFicha, type Cenario } from './cenarios-comum';

export const cenariosInicioEFicha: Cenario[] = [
  {
    id: 'login',
    rota: '#/inicio',
    perfis: ['sem-login'],
    estados: ['dados', 'erro'],
    zoom: true,
    preparar: async (page, config) => {
      await page.getByRole('button', { name: 'Entrar', exact: true }).waitFor();
      if (config.estado === 'erro') {
        await page.getByLabel('Matrícula', { exact: true }).fill('VISUAL-FICTICIO');
        await page.getByLabel('Senha', { exact: true }).fill('SenhaFicticiaLonga!123');
        await page.getByRole('button', { name: 'Entrar', exact: true }).click();
        await page.getByRole('alert').waitFor();
      }
    },
  },
  {
    id: 'troca-senha',
    rota: '#/inicio',
    perfis: todos,
    estados: dados,
    trocaSenha: true,
    preparar: async (page) => {
      await page.getByRole('heading', { name: 'Troca obrigatória de senha' }).waitFor();
    },
  },
  // Fatia 8 (T136; US5; FR-023, FR-024): Início por perfil — cartões de pendências (analista e coordenador) ou painel
  // do admin, nos estados dados, vazio, carregando, erro e texto longo; "Continuar de onde parei" com itens guardados.
  {
    id: 'inicio',
    rota: '#/inicio',
    perfis: todos,
    estados: ['dados', 'vazio', 'carregando', 'erro', 'texto-longo'],
    zoom: true,
    alvo: /^(pendencias|admin\/painel)$/,
    preparar: async (page, config) => {
      await page.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).waitFor();
      await page.getByText('Busque por nome, CPF ou matrícula', { exact: false }).first().waitFor();
      await aguardar(page, config, '.cartao-pendencia');
    },
  },
  {
    id: 'inicio-recentes',
    rota: '#/inicio',
    perfis: todos,
    estados: dados,
    preparar: async (page) => {
      const em = '2026-11-08T12:00:00.000Z';
      // Só identificadores no navegador (FR-024); os rótulos vêm de GET /recentes (fixture).
      await page.evaluate(({ chave, valor }) => localStorage.setItem(chave, valor), {
        chave: `sisdoc:recentes:${usuarioIdVisual}`,
        valor: JSON.stringify([
          { t: 'dof', id: documentoIdVisual, em },
          { t: 'dtc', id: documentoIdVisual, em },
          { t: 'servidor', id: pessoaIdVisual, v: vinculoIdVisual, em },
        ]),
      });
      await page.reload();
      await page
        .getByRole('region', { name: 'Continuar de onde parei', exact: true })
        .locator('.lista-recentes button')
        .first()
        .waitFor();
    },
  },
  {
    id: 'busca-servidores',
    rota: '#/inicio',
    perfis: todos,
    estados: listas,
    zoom: true,
    alvo: /^servidores$/,
    preparar: async (page, config) => {
      await buscar(page);
      await aguardar(page, config, config.estado === 'vazio' ? 'h3' : '.tabela tbody tr');
    },
  },
  {
    id: 'ficha-servidor',
    rota: '#/inicio',
    perfis: todos,
    estados: listas,
    zoom: true,
    alvo: /\/ficha$/,
    preparar: async (page, config) => {
      await ficha(page);
      await aguardar(page, config, config.estado === 'vazio' ? '.ficha-servidor .aviso' : '.abas-ficha');
    },
  },
  // Fatia 7 (T126; FR-007 a FR-009): as 5 abas da ficha, abertas pelo endereço (aba e vínculo), com a faixa fixa e a trilha.
  {
    id: 'ficha-resumo',
    rota: `#/servidor/${pessoaIdVisual}?vinculo=${vinculoIdVisual}`,
    perfis: todos,
    estados: dados,
    viewports: viewportsFicha,
    preparar: async (page) => {
      await page.getByRole('tab', { name: 'Resumo', exact: true, selected: true }).waitFor();
      await page.getByRole('region', { name: 'Tabela de vínculos' }).waitFor();
      // O cadastro completo é lido só quando aberto; a captura o mostra aberto.
      await page.locator('summary').filter({ hasText: 'Cadastro completo' }).click();
      await page.locator('.dados-servidor').waitFor();
    },
  },
  {
    id: 'ficha-funcional',
    rota: `#/servidor/${pessoaIdVisual}?vinculo=${vinculoIdVisual}&aba=funcional`,
    perfis: todos,
    estados: dados,
    viewports: viewportsFicha,
    preparar: async (page) => {
      await page.getByRole('region', { name: 'Tabela do histórico funcional' }).locator('tbody tr').first().waitFor();
    },
  },
  {
    id: 'ficha-financeiro',
    rota: `#/servidor/${pessoaIdVisual}?vinculo=${vinculoIdVisual}&aba=financeiro`,
    perfis: todos,
    estados: dados,
    viewports: viewportsFicha,
    preparar: async (page) => {
      for (const grupo of ['salário', 'comissão', 'vantagem']) {
        await page
          .getByRole('region', { name: `Tabela de ${grupo}` })
          .locator('tbody tr')
          .first()
          .waitFor();
      }
    },
  },
  {
    id: 'ficha-dependentes',
    rota: `#/servidor/${pessoaIdVisual}?vinculo=${vinculoIdVisual}&aba=dependentes`,
    perfis: todos,
    estados: dados,
    viewports: viewportsFicha,
    preparar: async (page) => {
      await page.getByRole('region', { name: 'Tabela de dependentes' }).locator('tbody tr').first().waitFor();
    },
  },
  {
    id: 'ficha-documentos',
    rota: `#/servidor/${pessoaIdVisual}?vinculo=${vinculoIdVisual}&aba=documentos`,
    perfis: todos,
    estados: dados,
    viewports: viewportsFicha,
    preparar: async (page) => {
      await page.getByRole('region', { name: 'Documentos deste servidor' }).locator('tbody tr').first().waitFor();
    },
  },
  // Desde a fatia 3 a DTC também tem a aba Encaminhadas.
  ...(['dofs', 'dtcs'] as const).flatMap((grupo) =>
    ['rascunhos', 'encaminhadas', 'devolvidas', 'conferidas'].map((aba): Cenario => ({
      id: `${grupo}-${aba}`,
      rota: `#/${grupo}/${aba}`,
      perfis: todos,
      estados: listas,
      zoom: grupo === 'dofs' && aba === 'rascunhos',
      alvo: /^documentos\/lista$/,
      preparar: async (page, config) => {
        await aguardar(page, config, '#lista-documentos-titulo');
      },
    })),
  ),
  // Seletor do tipo da nova DTC ("Nova DTC ▾" na ficha; desde a fatia 12 a lista leva à busca) aberto pelo teclado, com o
  // foco visível na primeira opção: contraste, foco e quebra a 1024px e com zoom.
  {
    id: 'dtcs-nova-dtc',
    rota: `#/servidor/${pessoaIdVisual}?vinculo=${vinculoIdVisual}`,
    perfis: ['analista', 'coordenador'],
    estados: dados,
    zoom: true,
    preparar: async (page) => {
      await page.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await page.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).focus();
      await page.keyboard.press('Enter');
      const primeira = page.getByRole('group', { name: 'Tipo da nova DTC' }).getByRole('button').first();
      await primeira.waitFor();
      // Depois de "Nova DTC ▾" vem "Nova DOF a partir da última emitida" e, então, o grupo dos tipos.
      for (
        let tecla = 0;
        tecla < 3 && !(await primeira.evaluate((botao) => botao === document.activeElement));
        tecla += 1
      ) {
        await page.keyboard.press('Tab');
      }
      if (!(await primeira.evaluate((botao) => botao === document.activeElement && botao.matches(':focus-visible')))) {
        throw new Error('A primeira opção do tipo da nova DTC não recebeu foco visível pelo teclado.');
      }
    },
  },
];
