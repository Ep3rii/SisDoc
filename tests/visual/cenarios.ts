import type { Page } from 'playwright';
import {
  documentoId as documentoIdVisual,
  pessoaId as pessoaIdVisual,
  usuarioId as usuarioIdVisual,
  vinculoId as vinculoIdVisual,
} from './fixtures';
import type { CenarioVisual, ConfiguracaoVisual, EstadoVisual, PerfilVisual } from './tipos';

const todos: PerfilVisual[] = ['admin', 'analista', 'coordenador'];
/** Quem edita documentos pela matriz (desde a fatia 2): o admin só consulta (FR-015a, SC-007). */
const editores: PerfilVisual[] = ['analista', 'coordenador'];
const listas: EstadoVisual[] = ['dados', 'vazio', 'carregando', 'erro', 'lista-longa', 'texto-longo'];
const dados: EstadoVisual[] = ['dados', 'texto-longo'];
const aguardar = async (page: Page, config: ConfiguracaoVisual, seletor: string) => {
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
async function buscar(page: Page) {
  const campo = page.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
  await campo.fill('Servidor fictício');
  await campo.press('Enter');
}

/** As abas da ficha a 1366x768 e a 1024x768 (fatia 7, T126; SC-006). */
const viewportsFicha = [
  { width: 1366, height: 768 },
  { width: 1024, height: 768 },
] as const;

async function ficha(page: Page) {
  await buscar(page);
  await page
    .getByRole('button', { name: /^Abrir ficha de / })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Trocar servidor', exact: true }).waitFor();
}

export const cenarios: Cenario[] = [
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
  // Fatia 12 (T176; US4; FR-020, FR-022): DTC em tela única por etapas (Dados, Períodos, Cargos ou Documentação, Revisar),
  // nos três tipos. Os editores capturam cada etapa; o admin, a consulta somente leitura na etapa Revisar. O aviso do tipo
  // ("Totais inferidos", "Modelo INSS provisório") aparece uma vez, no cabeçalho.
  ...(['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const).flatMap((tipo) => [
    ...(
      [
        ['dados', '1. Dados'],
        ['periodos', '2. Períodos'],
        ...(tipo === 'DTC_IPAM'
          ? []
          : [tipo === 'DTC_INSS' ? ['documentacao', '3. Documentação'] : ['cargos', '3. Cargos']]),
        ['revisar', tipo === 'DTC_IPAM' ? '3. Revisar' : '4. Revisar'],
      ] as Array<[string, string]>
    ).map(([codigo, aba]): Cenario => ({
      id: `${tipo.toLowerCase()}-etapa-${codigo}`,
      rota: `#/dtcs/rascunhos?tipo=${tipo}`,
      perfis: codigo === 'revisar' ? todos : editores,
      estados: dados,
      tipo,
      zoom: codigo === 'periodos' && tipo === 'DTC_COMISSIONADO',
      preparar: async (page: Page, config: ConfiguracaoVisual) => {
        await page.locator('.linha-documento').first().click();
        const etapa = page
          .getByRole('tablist', { name: 'Etapas da DTC', exact: true })
          .getByRole('tab', { name: aba, exact: true });
        await etapa.waitFor();
        if ((await etapa.getAttribute('aria-selected')) !== 'true') await etapa.click();
        await page.locator('.painel-previa iframe').first().waitFor();
        // Quem edita: a etapa Dados troca a leitura da prévia pelos campos quando o cadastro de referência chega; a
        // captura espera os campos (em qualquer etapa, o painel de Dados já fica montado, oculto).
        if (config.perfil !== 'admin')
          await page.getByLabel('Nome completo', { exact: true }).waitFor({ state: 'attached' });
        if (codigo === 'periodos')
          await page.getByRole('region', { name: 'Grade do 1º período', exact: true }).waitFor();
        const aviso =
          tipo === 'DTC_COMISSIONADO' ? 'Totais inferidos' : tipo === 'DTC_INSS' ? 'Modelo INSS provisório' : null;
        if (aviso && (await page.locator('main').innerText()).split(aviso).length - 1 !== 1) {
          throw new Error(`O aviso "${aviso}" não aparece uma única vez na ${tipo}.`);
        }
        if (codigo !== 'revisar') return;
        // Revisar: o admin só consulta (sem gravar nem concluir); os editores veem a marcação e os gestos.
        if (config.perfil === 'admin') {
          await page.getByText('Consulta somente leitura', { exact: false }).waitFor();
          for (const rotulo of [/^Salvar/, /^Conferir/, /^Emitir agora/, /^Enviar para conferência/]) {
            if (await page.getByRole('button', { name: rotulo }).count())
              throw new Error(`O admin vê "${rotulo.source}" na DTC.`);
          }
        } else await page.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).waitFor();
      },
    })),
    // DTC nova aberta pela ficha com o tipo escolhido em "Nova DTC ▾", na etapa Dados (US4 cena 2).
    {
      id: `${tipo.toLowerCase()}-nova`,
      rota: `#/servidor/${pessoaIdVisual}?vinculo=${vinculoIdVisual}`,
      perfis: editores,
      estados: dados,
      tipo,
      preparar: async (page: Page) => {
        await page.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
        await page.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
        await page
          .getByRole('button', {
            name: `Nova ${tipo === 'DTC_IPAM' ? 'DTC IPAM' : tipo === 'DTC_INSS' ? 'DTC INSS' : 'DTC Comissionado'}`,
            exact: true,
          })
          .click();
        await page.getByRole('tab', { name: '1. Dados', exact: true }).waitFor();
        await page.getByLabel('Nome completo', { exact: true }).waitFor();
      },
    },
    {
      id: `${tipo.toLowerCase()}-conferida`,
      rota: `#/dtcs/conferidas?tipo=${tipo}`,
      perfis: todos,
      estados: dados,
      tipo,
      conferida: true,
      preparar: async (page: Page) => {
        await page.locator('.linha-documento').first().click();
        await page.locator('.painel-previa iframe').first().waitFor();
      },
    },
  ]),
  {
    id: 'usuarios',
    rota: '#/admin/usuarios',
    perfis: ['admin'],
    estados: listas,
    alvo: /^admin\/usuarios$/,
    preparar: async (page, config) => {
      await aguardar(page, config, '#usuarios-titulo');
    },
  },
  {
    id: 'novo-usuario',
    rota: '#/admin/usuarios',
    perfis: ['admin'],
    estados: dados,
    preparar: async (page) => {
      await page.getByRole('button', { name: 'Novo usuário', exact: true }).click();
      await page.getByRole('dialog', { name: 'Novo usuário', exact: true }).waitFor();
    },
  },
  {
    id: 'editar-usuario',
    rota: '#/admin/usuarios',
    perfis: ['admin'],
    estados: dados,
    preparar: async (page) => {
      // Fatia 4 (FR-028): a edição abre num diálogo, com a matrícula só para leitura.
      await page
        .getByRole('button', { name: /^Editar / })
        .first()
        .click();
      await page.getByRole('dialog', { name: /^Editar / }).waitFor();
    },
  },
  {
    id: 'auditoria',
    rota: '#/admin/auditoria',
    perfis: ['admin'],
    estados: listas,
    alvo: /^admin\/auditoria$/,
    preparar: async (page, config) => {
      await aguardar(page, config, '#auditoria-titulo');
      await aguardar(page, config, '.tabela-auditoria, .estado-conteudo');
    },
  },
  // Fatia 9 (T149; US8 cena 2; FR-029): auditoria com filtros no endereço (período, ação e documento), frase, nome e alvo.
  {
    id: 'auditoria-filtros',
    rota: `#/admin/auditoria?de=2026-11-01&ate=2026-11-30&acao=dof_conferida&documento=${encodeURIComponent('N° 12P/2026')}`,
    perfis: ['admin'],
    estados: dados,
    alvo: /^admin\/auditoria$/,
    preparar: async (page) => {
      await page.locator('.tabela-auditoria tbody tr').first().waitFor();
    },
  },
  {
    id: 'sincronizacao',
    rota: '#/dados/atualizacao',
    perfis: ['admin'],
    estados: listas,
    alvo: /^sincronizacao\/situacao$/,
    preparar: async (page, config) => {
      await aguardar(page, config, '#sincronizacao-titulo');
    },
  },
  ...(['Importar', 'Importações realizadas'] as const).map((aba, i): Cenario => ({
    // Fatia 6: cada aba da importação tem endereço próprio (#/dados/importar e #/dados/importacoes).
    id: ['importacao', 'importacao-cargas'][i],
    rota: ['#/dados/importar', '#/dados/importacoes'][i],
    perfis: ['admin'],
    estados: i === 1 ? listas : dados,
    alvo: /^admin\/cargas$/,
    preparar: async (page, config) => {
      await page.getByRole('tab', { name: aba, exact: true, selected: true }).waitFor();
      if (i === 1) await aguardar(page, config, '[role="tabpanel"]:not([hidden])');
      else await page.getByRole('tabpanel').filter({ visible: true }).waitFor();
    },
  })),
  // Fatia 9 (T149; US6; FR-025, FR-026): Documentos emitidos com busca no servidor, linhas de uma altura e "Mais ações".
  {
    id: 'documentos-emitidos',
    rota: '#/emitidos',
    perfis: todos,
    estados: listas,
    alvo: /^emissoes$/,
    preparar: async (page, config) => {
      await aguardar(page, config, '.tabela-emitidos tbody tr, .estado-conteudo.vazio');
    },
  },
  {
    id: 'documentos-emitidos-filtros',
    rota: '#/emitidos?grupo=DOF&situacao=emitido&de=2026-01-01&ate=2026-12-31',
    perfis: todos,
    estados: dados,
    alvo: /^emissoes$/,
    preparar: async (page) => {
      await page.locator('.tabela-emitidos tbody tr').first().waitFor();
    },
  },
  {
    id: 'documentos-emitidos-mais-acoes',
    rota: '#/emitidos',
    perfis: ['admin', 'coordenador'],
    estados: dados,
    alvo: /^emissoes$/,
    preparar: async (page) => {
      await page
        .getByRole('button', { name: /^Mais ações da emissão / })
        .first()
        .click();
      await page.getByRole('group', { name: /^Ações da emissão / }).waitFor();
    },
  },
  {
    id: 'documentos-emitidos-exclusao',
    rota: '#/emitidos',
    perfis: ['admin'],
    estados: dados,
    alvo: /^emissoes$/,
    exclusaoEmAndamento: true,
    preparar: async (page) => {
      await page.getByRole('cell', { name: 'Exclusão em andamento', exact: true }).waitFor();
    },
  },
  // Fatia 6 (T118; FR-001, FR-003, FR-004): telas novas da navegação por endereço.
  {
    id: 'sem-acesso',
    rota: '#/admin/usuarios',
    perfis: ['analista', 'coordenador'],
    estados: ['dados'],
    preparar: async (page) => {
      await page.getByRole('heading', { name: 'Sem acesso', exact: true }).waitFor();
    },
  },
  {
    id: 'busca-de-novo',
    rota: '#/servidores',
    perfis: todos,
    estados: ['dados'],
    preparar: async (page) => {
      await page.getByText('Faça a busca de novo.', { exact: true }).waitFor();
    },
  },
  {
    id: 'ficha-por-endereco',
    rota: `#/servidor/${pessoaIdVisual}?vinculo=${vinculoIdVisual}`,
    perfis: todos,
    estados: ['dados'],
    preparar: async (page) => {
      await page.locator('.abas-ficha').first().waitFor();
    },
  },
  {
    id: 'menu-aberto',
    rota: '#/inicio',
    perfis: todos,
    estados: ['dados'],
    preparar: async (page) => {
      // Abaixo de 1280 px a lateral recolhe; o botão Menu abre a lista por objetivo, com os subtítulos.
      const alternar = page.getByRole('button', { name: 'Menu', exact: true });
      await page.locator('.menu-toggle').waitFor({ state: 'attached' });
      if (await alternar.isVisible()) await alternar.click();
      await page
        .getByRole('navigation', { name: 'Navegação', exact: true })
        .locator('.subtitulo-menu')
        .first()
        .waitFor();
    },
  },
];
