// Cenários das etapas da DTC, da administração, dos documentos emitidos e da navegação por endereço.
import type { TipoDtc } from '@sisdoc/contratos';
import type { Page } from 'playwright';
import { pessoaId as pessoaIdVisual, vinculoId as vinculoIdVisual } from './fixtures';
import { aguardar, dados, editores, listas, todos, type Cenario } from './cenarios-comum';
import type { ConfiguracaoVisual } from './tipos';

/** Etapa Revisar da DTC aberta pelo admin: consulta somente leitura, sem gravar, conferir, emitir nem encaminhar. */
async function conferirRevisarSomenteLeitura(page: Page) {
  await page.getByText('Consulta somente leitura', { exact: false }).waitFor();
  for (const rotulo of [/^Salvar/, /^Conferir/, /^Emitir agora/, /^Enviar para conferência/]) {
    if (await page.getByRole('button', { name: rotulo }).count())
      throw new Error(`O admin vê "${rotulo.source}" na DTC.`);
  }
}

/** Etapas da DTC de cada tipo, como [código do cenário, rótulo da aba]; a IPAM não tem a terceira etapa. */
function etapasDaDtc(tipo: TipoDtc): Array<[string, string]> {
  return [
    ['dados', '1. Dados'],
    ['periodos', '2. Períodos'],
    ...(tipo === 'DTC_IPAM'
      ? []
      : [tipo === 'DTC_INSS' ? ['documentacao', '3. Documentação'] : ['cargos', '3. Cargos']]),
    ['revisar', tipo === 'DTC_IPAM' ? '3. Revisar' : '4. Revisar'],
  ] as Array<[string, string]>;
}

/** Abre o rascunho na etapa pedida e espera a prévia, os campos de quem edita e o aviso do tipo, uma vez só. */
async function prepararEtapaDtc(page: Page, config: ConfiguracaoVisual, tipo: TipoDtc, codigo: string, aba: string) {
  await page.locator('.linha-documento').first().click();
  const etapa = page
    .getByRole('tablist', { name: 'Etapas da DTC', exact: true })
    .getByRole('tab', { name: aba, exact: true });
  await etapa.waitFor();
  if ((await etapa.getAttribute('aria-selected')) !== 'true') await etapa.click();
  await page.locator('.painel-previa iframe').first().waitFor();
  // Quem edita: a etapa Dados troca a leitura da prévia pelos campos quando o cadastro de referência chega; a
  // captura espera os campos (em qualquer etapa, o painel de Dados já fica montado, oculto).
  if (config.perfil !== 'admin') await page.getByLabel('Nome completo', { exact: true }).waitFor({ state: 'attached' });
  if (codigo === 'periodos') await page.getByRole('region', { name: 'Grade do 1º período', exact: true }).waitFor();
  const aviso =
    tipo === 'DTC_COMISSIONADO' ? 'Totais inferidos' : tipo === 'DTC_INSS' ? 'Modelo INSS provisório' : null;
  if (aviso && (await page.locator('main').innerText()).split(aviso).length - 1 !== 1) {
    throw new Error(`O aviso "${aviso}" não aparece uma única vez na ${tipo}.`);
  }
  if (codigo !== 'revisar') return;
  // Revisar: o admin só consulta (sem gravar nem concluir); os editores veem a marcação e os gestos.
  if (config.perfil === 'admin') await conferirRevisarSomenteLeitura(page);
  else await page.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).waitFor();
}

function cenarioEtapaDtc(tipo: TipoDtc, codigo: string, aba: string): Cenario {
  return {
    id: `${tipo.toLowerCase()}-etapa-${codigo}`,
    rota: `#/dtcs/rascunhos?tipo=${tipo}`,
    perfis: codigo === 'revisar' ? todos : editores,
    estados: dados,
    tipo,
    zoom: codigo === 'periodos' && tipo === 'DTC_COMISSIONADO',
    preparar: (page: Page, config: ConfiguracaoVisual) => prepararEtapaDtc(page, config, tipo, codigo, aba),
  };
}

/** DTC nova aberta pela ficha com o tipo escolhido em "Nova DTC ▾", na etapa Dados (US4 cena 2). */
function cenarioDtcNova(tipo: TipoDtc): Cenario {
  return {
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
  };
}

function cenarioDtcConferida(tipo: TipoDtc): Cenario {
  return {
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
  };
}

export const cenariosDtcEAdministracao: Cenario[] = [
  // Fatia 12 (T176; US4; FR-020, FR-022): DTC em tela única por etapas (Dados, Períodos, Cargos ou Documentação, Revisar),
  // nos três tipos. Os editores capturam cada etapa; o admin, a consulta somente leitura na etapa Revisar. O aviso do tipo
  // ("Totais inferidos", "Modelo INSS provisório") aparece uma vez, no cabeçalho.
  ...(['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const).flatMap((tipo) => [
    ...etapasDaDtc(tipo).map(([codigo, aba]) => cenarioEtapaDtc(tipo, codigo, aba)),
    cenarioDtcNova(tipo),
    cenarioDtcConferida(tipo),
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
