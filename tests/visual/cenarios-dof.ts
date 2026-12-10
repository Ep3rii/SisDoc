// Cenários da DOF, da revisão, da DTC encaminhada ou devolvida e da fila de emissão.
import { documentoId as documentoIdVisual } from './fixtures';
import { dados, todos, type Cenario } from './cenarios-comum';

export const cenariosDofERevisao: Cenario[] = [
  // Fatia 10 (T162): assistente da DOF em 3 etapas (Lançamentos, Texto e processo, Concluir), com o rodapé de uma linha.
  ...(['1. Lançamentos', '2. Texto e processo', '3. Concluir'] as const).map((etapa, i): Cenario => ({
    id: ['dof-lancamentos', 'dof-texto', 'dof-concluir'][i],
    rota: '#/dofs/rascunhos',
    perfis: todos,
    estados: dados,
    zoom: i === 0,
    preparar: async (page) => {
      await page.locator('.linha-documento').first().click();
      await page.getByRole('heading', { name: /^DOF —/ }).waitFor();
      const aba = page.getByRole('tab', { name: etapa, exact: true });
      if ((await aba.getAttribute('aria-selected')) !== 'true') await aba.click();
      await page.locator('.painel-previa iframe').first().waitFor();
      if (i === 2) await page.locator('.pendencias-dof, [id$="-pendencias"]').first().waitFor();
    },
  })),
  // Lançamentos com vazios destacados depois de "Próximo" e a confirmação explícita para tratá-los como zero (FR-012).
  {
    id: 'dof-lancamentos-vazios',
    rota: '#/dofs/rascunhos',
    perfis: ['analista'],
    estados: dados,
    preparar: async (page) => {
      await page.locator('.linha-documento').first().click();
      await page.getByRole('heading', { name: /^DOF —/ }).waitFor();
      const celula = page.locator('input.dias-anuais').first();
      await celula.fill('');
      await page.getByRole('button', { name: 'Próximo: Texto e processo', exact: true }).click();
      await page.locator('input.dias-anuais.vazio').first().waitFor();
    },
  },
  // Fatia 11 (T170; US3; FR-015 a FR-019): tela de revisão com prévia e painel de decisão. Conferida (todos os perfis:
  // quem emite vê "Emitir DOF"; o admin só consulta), encaminhada ao coordenador destinatário (Conferir, Emitir, Devolver),
  // o próprio rascunho do analista pelo endereço da revisão, e o diálogo de "Emitir DOF" com o resumo do documento.
  {
    id: 'dof-conferida',
    rota: '#/dofs/conferidas',
    perfis: todos,
    estados: dados,
    preparar: async (page) => {
      await page.locator('.linha-documento').first().click();
      await page.locator('.painel-decisao').waitFor();
      await page.locator('.painel-previa iframe').first().waitFor();
    },
  },
  {
    id: 'revisao-encaminhada',
    rota: '#/dofs/encaminhadas',
    perfis: ['coordenador', 'admin'],
    estados: dados,
    preparar: async (page, config) => {
      await page.locator('.linha-documento').first().click();
      await page.locator('.painel-previa iframe').first().waitFor();
      const esperado = config.perfil === 'coordenador' ? 'Devolver ao autor' : null;
      if (esperado) await page.getByRole('button', { name: esperado, exact: true }).waitFor();
      else await page.getByText('Consulta somente leitura', { exact: false }).waitFor();
    },
  },
  {
    id: 'revisao-analista',
    rota: `#/dofs/${documentoIdVisual}/revisao`,
    perfis: ['analista'],
    estados: dados,
    preparar: async (page) => {
      await page.getByRole('button', { name: 'Conferir', exact: true }).waitFor();
      await page.locator('.painel-previa iframe').first().waitFor();
      if (await page.getByRole('button', { name: 'Devolver ao autor', exact: true }).count()) {
        throw new Error('O analista vê "Devolver ao autor" no próprio documento.');
      }
    },
  },
  {
    id: 'revisao-emitir',
    rota: '#/dofs/conferidas',
    perfis: ['coordenador'],
    estados: dados,
    preparar: async (page) => {
      await page.locator('.linha-documento').first().click();
      await page.locator('.painel-previa iframe').first().waitFor();
      await page.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
      await page.getByRole('button', { name: 'Emitir DOF', exact: true }).click();
      await page.getByRole('dialog', { name: 'Emitir DOF' }).waitFor();
    },
  },
  {
    id: 'preview-pagina-inteira',
    rota: '#/dofs/rascunhos',
    perfis: todos,
    estados: dados,
    preparar: async (page) => {
      await page.locator('.linha-documento').first().click();
      await page.locator('.painel-previa iframe').first().waitFor();
      await page.getByRole('button', { name: 'Página inteira', exact: true }).click();
    },
  },
  // Fatia 2 (FR-035, SC-007): o admin abre a DOF só para leitura, sem conferir, emitir, devolver ou encaminhar.
  {
    id: 'dof-admin-leitura',
    rota: '#/dofs/rascunhos',
    perfis: ['admin'],
    estados: dados,
    preparar: async (page) => {
      await page.locator('.linha-documento').first().click();
      await page.getByRole('heading', { name: /^DOF —/ }).waitFor();
      await page.getByRole('tab', { name: '3. Concluir', exact: true }).click();
      await page.locator('.painel-previa iframe').first().waitFor();
      for (const rotulo of [
        'Verificar pendências para conferência',
        'Conferir DOF provisória',
        'Emitir agora',
        'Salvar e encaminhar',
        'Devolver rascunho',
        'Salvar alterações',
        'Retirar encaminhamento',
      ]) {
        if (await page.getByRole('button', { name: rotulo, exact: true, includeHidden: true }).count()) {
          throw new Error(`O admin vê "${rotulo}" na DOF, que deveria ser só leitura.`);
        }
      }
    },
  },
  // "Emitir agora" do coordenador no próprio rascunho: diálogo próprio com o resumo do documento (FR-031).
  {
    id: 'dof-emitir-agora',
    rota: '#/dofs/rascunhos',
    perfis: ['coordenador'],
    estados: dados,
    preparar: async (page) => {
      await page.locator('.linha-documento').first().click();
      await page.getByRole('heading', { name: /^DOF —/ }).waitFor();
      await page.getByRole('tab', { name: '3. Concluir', exact: true }).click();
      await page.locator('.painel-previa iframe').first().waitFor();
      await page.getByRole('radio', { name: 'Emitir agora' }).check();
      await page.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
      await page.getByRole('button', { name: 'Emitir agora', exact: true }).click();
      await page.getByRole('dialog', { name: 'Emitir agora' }).waitFor();
    },
  },
  // Fatia 3 (US4 cena 3): DTC encaminhada. O autor (analista) só retira o encaminhamento; o coordenador
  // destinatário confere, emite ou devolve ao autor.
  {
    id: 'dtc-encaminhada',
    rota: '#/dtcs/encaminhadas?tipo=DTC_IPAM',
    perfis: ['analista', 'coordenador'],
    estados: dados,
    tipo: 'DTC_IPAM',
    encaminhada: true,
    preparar: async (page, config) => {
      await page.locator('.linha-documento').first().click();
      await page.locator('.painel-previa iframe').first().waitFor();
      // Fatia 12: o autor vê a DTC encaminhada no assistente; a retirada fica na etapa Revisar.
      if (config.perfil === 'analista') await page.getByRole('tab', { name: '3. Revisar', exact: true }).click();
      const esperado = config.perfil === 'analista' ? 'Retirar encaminhamento' : 'Devolver ao autor';
      await page.getByRole('button', { name: esperado, exact: true }).scrollIntoViewIfNeeded();
      const proibidos =
        config.perfil === 'analista'
          ? ['Salvar alterações', 'Conferir', 'Emitir agora']
          : ['Retirar encaminhamento', 'Salvar alterações'];
      for (const rotulo of proibidos) {
        if (await page.getByRole('button', { name: rotulo, exact: true }).count()) {
          throw new Error(`"${rotulo}" visível na DTC encaminhada para o perfil ${config.perfil}.`);
        }
      }
    },
  },
  // Fatia 5 (US4 cena 1; FR-021): DTC aberta pela aba Devolvidas, com a faixa "Devolvida por X em dd/mm: motivo" e
  // "Ir para a etapa". Só o autor lê o motivo; a lista mostra quem devolveu e quando.
  {
    id: 'dtc-devolvida',
    rota: '#/dtcs/devolvidas?tipo=DTC_IPAM',
    perfis: ['analista'],
    estados: dados,
    zoom: true,
    tipo: 'DTC_IPAM',
    devolvida: true,
    preparar: async (page) => {
      await page.locator('.linha-documento').first().click();
      await page.locator('.faixa-devolucao').waitFor();
      await page.getByRole('button', { name: 'Ir para a etapa', exact: true }).waitFor();
      await page.locator('.painel-previa iframe').first().waitFor();
    },
  },
  {
    id: 'excluir-documento',
    rota: '#/dofs/rascunhos',
    perfis: ['admin'],
    estados: dados,
    preparar: async (page) => {
      await page.locator('.menu-acoes-documento > button').first().click();
      await page.getByRole('button', { name: 'Excluir', exact: true }).click();
      await page.getByRole('button', { name: 'Cancelar exclusão', exact: true }).waitFor();
    },
  },
  // Fatia 11 (T170; FR-016, FR-017): fila de emissão aberta pela seleção em Conferidas (o inelegível fica bloqueado, com o
  // selo), uma prévia por vez com "Revisei e autorizo: emitir"; e o resumo com a situação dos PDFs.
  {
    id: 'fila-emissao',
    rota: '#/dofs/conferidas',
    perfis: ['coordenador'],
    estados: dados,
    preparar: async (page) => {
      await page.getByRole('checkbox', { name: /^Selecionar todas as elegíveis/ }).check();
      await page.getByRole('button', { name: /^Revisar e emitir selecionadas/ }).click();
      await page.getByRole('button', { name: 'Revisei e autorizo: emitir', exact: true }).waitFor();
      await page.locator('.fila-emissao iframe').first().waitFor();
    },
  },
  {
    id: 'fila-resumo',
    rota: '#/dofs/conferidas',
    perfis: ['coordenador'],
    estados: dados,
    preparar: async (page) => {
      await page.getByRole('checkbox', { name: /^Selecionar todas as elegíveis/ }).check();
      await page.getByRole('button', { name: /^Revisar e emitir selecionadas/ }).click();
      await page.locator('.fila-emissao iframe').first().waitFor();
      await page.getByRole('button', { name: 'Revisei e autorizo: emitir', exact: true }).click();
      await page
        .getByRole('region', { name: 'Resumo da fila', exact: true })
        .getByText('PDF falhou', { exact: false })
        .waitFor();
    },
  },
];
