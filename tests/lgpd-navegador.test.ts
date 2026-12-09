// Fatia 6 (T109; FR-002; SC-005; contracts/rotas-web.md §4): percorre as telas com a massa fictícia e prova que o
// endereço, o título, o localStorage, o sessionStorage e o history.state não guardam CPF (com ou sem pontuação), nome
// nem o termo de busca digitado. O history.state só pode levar identificadores internos (UUIDs e números).
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mascararCpf } from '@sisdoc/contratos';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { documentoId, pessoaId, simular, uuid, vinculoId } from './visual/fixtures';
import type { PerfilVisual } from './visual/tipos';

const cpf = cpfSintetico();
const cpfPontuado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
/** Fatia 7: o dependente fictício da ficha e um valor do histórico financeiro da massa (registro 1: 1234.56). */
const cpfDependente = cpfSintetico(920000099);
const cpfDependentePontuado = `${cpfDependente.slice(0, 3)}.${cpfDependente.slice(3, 6)}.${cpfDependente.slice(6, 9)}-${cpfDependente.slice(9)}`;
/** Nomes da massa fictícia (fixtures da auditoria visual) e os termos digitados nas buscas. */
const proibidos = [
  cpf,
  cpfPontuado,
  mascararCpf(cpf),
  'Servidor fictício visual',
  'Servidor fictício',
  'Autor fictício',
  'Coordenador fictício',
  'Conferente fictício',
  'Emitente fictício',
  'Mãe fictícia',
  'Servidor ficticio',
  'Servidor%20fict',
  'Dependente fictício',
  cpfDependente,
  cpfDependentePontuado,
  mascararCpf(cpfDependente),
  '1234.56',
  '1.234,56',
];

type Rastro = { onde: string; href: string; titulo: string; local: string; sessao: string; estado: string };

let navegador: Browser;
let servidor: PreviewServer;
let endereco: string;

beforeAll(async () => {
  servidor = await preview({
    configFile: false,
    root: path.join(process.cwd(), 'apps', 'web'),
    logLevel: 'silent',
    preview: { host: '127.0.0.1', port: 0, strictPort: true, headers: { 'Content-Security-Policy': CSP_APLICACAO } },
  });
  const porta = servidor.httpServer.address();
  if (!porta || typeof porta === 'string') throw new Error('Prévia fictícia não iniciou.');
  endereco = `http://127.0.0.1:${porta.port}/`;
  navegador = await chromium.launch({ headless: true });
});
afterAll(async () => {
  await navegador?.close();
  if (servidor)
    await new Promise<void>((resolve, reject) =>
      servidor.httpServer.close((erro) => (erro ? reject(erro) : resolve())),
    );
});

/** Lê tudo o que o navegador guarda ou mostra fora da página. */
async function rastro(pagina: Page, onde: string): Promise<Rastro> {
  return {
    onde,
    ...(await pagina.evaluate(() => {
      const despejar = (armazenamento: Storage) => {
        try {
          return JSON.stringify(
            Object.fromEntries(
              Array.from({ length: armazenamento.length }, (_, i) => [
                armazenamento.key(i),
                armazenamento.getItem(armazenamento.key(i) ?? ''),
              ]),
            ),
          );
        } catch {
          return '';
        }
      };
      return {
        href: decodeURIComponent(location.href),
        titulo: document.title,
        local: despejar(localStorage),
        sessao: despejar(sessionStorage),
        estado: JSON.stringify(history.state ?? null),
      };
    })),
  };
}

function conferir(rastros: Rastro[]) {
  for (const item of rastros) {
    for (const [campo, valor] of Object.entries(item)) {
      if (campo === 'onde') continue;
      for (const proibido of proibidos) expect(valor, `${item.onde}: ${campo}`).not.toContain(proibido);
      // UUIDs fictícios têm sequências de dígitos; fora deles, nada com cara de CPF.
      const semUuids = valor.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '');
      expect(semUuids, `${item.onde}: ${campo}`).not.toMatch(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/);
    }
    // Só identificadores no history.state: nenhuma letra fora de UUIDs, chaves e números.
    const semUuid = item.estado.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '');
    expect(semUuid, `${item.onde}: history.state`).toMatch(/^[\s\w":,{}[\]-]*$/);
    expect(semUuid, `${item.onde}: history.state`).not.toMatch(/fict|servidor|maria/i);
    expect(item.titulo, `${item.onde}: título`).toMatch(/ · SisDoc$/);
    expect(new URL(item.href).hash, `${item.onde}: matrícula`).not.toMatch(/15-\d/);
    // Matrícula com vínculo (a da massa e a digitada nos filtros da auditoria) também fora do título e do armazenamento.
    for (const campo of ['titulo', 'local', 'sessao', 'estado'] as const)
      expect(item[campo], `${item.onde}: ${campo}`).not.toMatch(/15-\d/);
  }
}

describe('LGPD no navegador: endereço, título e armazenamento sem dado pessoal (SC-005)', () => {
  it.each(['analista', 'coordenador', 'admin'] as const)('percorre as telas como %s', async (perfil: PerfilVisual) => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const mock = await simular(pagina, { perfil, estado: 'dados', viewport: { width: 1366, height: 768 }, zoom: 100 });
    const rastros: Rastro[] = [];
    try {
      await pagina.goto(`${endereco}#/inicio`);
      const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      await central.waitFor();
      rastros.push(await rastro(pagina, 'início'));

      // Busca por nome: os resultados ficam em #/servidores, sem o termo no endereço.
      await central.fill('Servidor fictício');
      await central.press('Enter');
      await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
      expect(new URL(pagina.url()).hash).toBe('#/servidores');
      rastros.push(await rastro(pagina, 'resultados por nome'));

      // Ficha aberta pela linha: só UUIDs no endereço.
      await pagina
        .getByRole('button', { name: /^Abrir ficha de / })
        .first()
        .click();
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      expect(new URL(pagina.url()).hash.startsWith(`#/servidor/${pessoaId}`)).toBe(true);
      rastros.push(await rastro(pagina, 'ficha'));
      // Fatia 7: o vínculo escolhido na faixa e a aba vão ao endereço por replaceState, só como identificadores.
      await pagina
        .locator('.faixa-ficha')
        .getByRole('combobox', { name: 'Vínculo', exact: true })
        .selectOption({ index: 2 });
      await expect.poll(() => new URL(pagina.url()).hash).toContain(`vinculo=${uuid(1)}`);
      rastros.push(await rastro(pagina, 'ficha com vínculo'));
      await pagina.getByRole('tab', { name: 'Histórico funcional', exact: true }).click();
      await expect.poll(() => new URL(pagina.url()).hash).toContain('aba=funcional');
      await pagina
        .getByRole('tabpanel', { name: 'Histórico funcional', exact: true })
        .locator('tbody tr')
        .first()
        .waitFor();
      rastros.push(await rastro(pagina, 'ficha na aba do histórico funcional'));
      // Fatia 7: as demais abas e o cadastro completo (CPF completo na tela) também não deixam rastro fora da página.
      await pagina.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
      for (const grupo of ['salário', 'comissão', 'vantagem']) {
        await pagina
          .getByRole('region', { name: `Tabela de ${grupo}` })
          .locator('tbody tr')
          .first()
          .waitFor();
      }
      expect(await pagina.getByRole('tabpanel', { name: 'Histórico financeiro', exact: true }).innerText()).toContain(
        'R$ 1.234,56',
      );
      rastros.push(await rastro(pagina, 'ficha na aba do histórico financeiro'));
      await pagina.getByRole('tab', { name: 'Dependentes', exact: true }).click();
      const painelDependentes = pagina.getByRole('tabpanel', { name: 'Dependentes', exact: true });
      await painelDependentes.getByRole('cell', { name: 'Dependente fictício', exact: true }).waitFor();
      expect(await painelDependentes.innerText()).toContain(mascararCpf(cpfDependente));
      rastros.push(await rastro(pagina, 'ficha na aba de dependentes'));
      await pagina.getByRole('tab', { name: 'Documentos', exact: true }).click();
      await pagina.getByRole('region', { name: 'Documentos deste servidor' }).locator('tbody tr').first().waitFor();
      rastros.push(await rastro(pagina, 'ficha na aba de documentos'));
      await pagina.getByRole('tab', { name: 'Resumo', exact: true }).click();
      await pagina.locator('summary').filter({ hasText: 'Cadastro completo' }).click();
      await pagina.locator('.dados-servidor').waitFor();
      rastros.push(await rastro(pagina, 'ficha com o cadastro completo aberto'));

      // Busca por CPF pontuado pelo topo: uma só pessoa abre a ficha direto, sem o CPF no endereço.
      const topo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
      await topo.fill(cpfPontuado);
      await topo.press('Enter');
      // Fatia 7: a pessoa tem dois vínculos na massa; a ficha abre sem escolher vínculo (auditoria, objetivo (a)).
      await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/servidor/${pessoaId}`);
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      rastros.push(await rastro(pagina, 'ficha pela busca por CPF'));

      // Listas e documento aberto pela lista.
      await pagina
        .getByRole('navigation', { name: 'Navegação', exact: true })
        .getByRole('button', { name: 'DOFs', exact: true })
        .click();
      await pagina.locator('.linha-documento').first().waitFor();
      rastros.push(await rastro(pagina, 'lista de DOFs'));
      await pagina.locator('.linha-documento').first().click();
      await expect.poll(() => new URL(pagina.url()).hash).toContain(documentoId);
      rastros.push(await rastro(pagina, 'DOF aberta'));
      await pagina.reload();
      await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
      rastros.push(await rastro(pagina, 'DOF depois do F5'));

      await pagina
        .getByRole('navigation', { name: 'Navegação', exact: true })
        .getByRole('button', { name: 'DTCs', exact: true })
        .click();
      await pagina.locator('.linha-documento').first().waitFor();
      rastros.push(await rastro(pagina, 'lista de DTCs'));
      await pagina
        .getByRole('navigation', { name: 'Navegação', exact: true })
        .getByRole('button', { name: 'Documentos emitidos', exact: true })
        .click();
      await pagina.locator('#emitidos-titulo').waitFor();
      rastros.push(await rastro(pagina, 'documentos emitidos'));
      // Fatia 9: busca por CPF pontuado e por nome em Documentos emitidos; o termo fica só na memória da tela.
      for (const termo of [cpfPontuado, 'Servidor fictício visual']) {
        await pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).fill(termo);
        await pagina
          .getByRole('search', { name: 'Busca de documentos emitidos', exact: true })
          .getByRole('button', { name: 'Buscar', exact: true })
          .click();
        await pagina.locator('.tabela-emitidos tbody tr').first().waitFor();
        rastros.push(await rastro(pagina, `documentos emitidos por ${termo === cpfPontuado ? 'CPF' : 'nome'}`));
      }
      // Os outros valores que memoria-filtros.ts mantém fora do endereço: a matrícula no termo e o número sem ano.
      const buscaEmitidos = pagina.getByRole('search', { name: 'Busca de documentos emitidos', exact: true });
      for (const [campo, valor, outro, onde] of [
        ['Nome, CPF ou matrícula', '15', 'Número', 'matrícula'],
        ['Número', '12P', 'Nome, CPF ou matrícula', 'número sem ano'],
      ] as const) {
        await pagina.getByLabel(outro, { exact: true }).fill('');
        await pagina.getByLabel(campo, { exact: true }).fill(valor);
        await buscaEmitidos.getByRole('button', { name: 'Buscar', exact: true }).click();
        await pagina.locator('.tabela-emitidos tbody tr').first().waitFor();
        const hash = decodeURIComponent(new URL(pagina.url()).hash);
        expect(hash, `documentos emitidos por ${onde}`).not.toMatch(/15|12P|[?&](q|numero)=/i);
        rastros.push(await rastro(pagina, `documentos emitidos por ${onde}`));
      }

      if (perfil === 'admin') {
        for (const hash of [
          '#/dados/importar',
          '#/dados/importacoes',
          '#/dados/atualizacao',
          '#/admin/usuarios',
          '#/admin/auditoria',
        ]) {
          await pagina.goto(`${endereco}${hash}`);
          await pagina.locator('.conteudo h2').first().waitFor();
          rastros.push(await rastro(pagina, hash));
        }
        // Fatia 9: usuário e matrícula do servidor filtram a auditoria só pela memória da tela; nem o endereço, nem o
        // history.state, nem o armazenamento os guardam, também depois do Voltar e do F5.
        await pagina.getByLabel('Usuário (matrícula)', { exact: true }).fill('15-1');
        await pagina.getByLabel('Matrícula do servidor', { exact: true }).fill('15-1');
        await pagina.getByRole('button', { name: 'Filtrar', exact: true }).click();
        await pagina
          .getByRole('region', { name: 'Eventos de auditoria', exact: true })
          .locator('tbody tr')
          .first()
          .waitFor();
        const hashAuditoria = decodeURIComponent(new URL(pagina.url()).hash);
        expect(hashAuditoria.startsWith('#/admin/auditoria')).toBe(true);
        expect(hashAuditoria).not.toMatch(/15-1|usuario=|matricula=/);
        rastros.push(await rastro(pagina, 'auditoria filtrada por usuário e matrícula'));
        await pagina.goBack();
        await pagina.locator('.conteudo h2').first().waitFor();
        rastros.push(await rastro(pagina, 'auditoria filtrada depois do Voltar'));
        await pagina.goto(`${endereco}#/admin/auditoria`);
        await pagina.getByLabel('Usuário (matrícula)', { exact: true }).fill('15-1');
        await pagina.getByLabel('Matrícula do servidor', { exact: true }).fill('15-1');
        await pagina.getByRole('button', { name: 'Filtrar', exact: true }).click();
        await pagina
          .getByRole('region', { name: 'Eventos de auditoria', exact: true })
          .locator('tbody tr')
          .first()
          .waitFor();
        await pagina.reload();
        await pagina.getByRole('heading', { name: 'Auditoria', exact: true }).waitFor();
        expect(await pagina.getByLabel('Usuário (matrícula)', { exact: true }).inputValue()).toBe('');
        expect(await pagina.getByLabel('Matrícula do servidor', { exact: true }).inputValue()).toBe('');
        rastros.push(await rastro(pagina, 'auditoria filtrada depois do F5'));
      }

      // Voltar e F5 nos resultados: a lista volta da memória; depois do F5, nada do termo sobrevive.
      await pagina.goto(`${endereco}#/servidores`);
      await pagina.reload();
      await pagina.getByText('Faça a busca de novo', { exact: false }).first().waitFor();
      rastros.push(await rastro(pagina, 'resultados depois do F5'));

      // Fatia 8: o Início com "Continuar de onde parei" preenchido mostra nome e matrícula vindos de GET /recentes (só na
      // memória da tela); nada disso vai ao endereço, ao título, ao history.state ou ao armazenamento, nem ao abrir um recente.
      await pagina.goto(`${endereco}#/inicio`);
      const recentes = pagina.getByRole('region', { name: 'Continuar de onde parei', exact: true });
      const recenteDof = recentes.getByRole('button', {
        name: /^DOF · Servidor fictício visual · matrícula 15 · vínculo 1/,
      });
      const recenteServidor = recentes.getByRole('button', {
        name: /^Servidor fictício visual · matrícula 15 · vínculo 1/,
      });
      await recenteDof.waitFor();
      await recenteServidor.waitFor();
      rastros.push(await rastro(pagina, 'início com recentes'));
      await recenteDof.click();
      await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}`);
      await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
      rastros.push(await rastro(pagina, 'DOF aberta pelo recente'));
      await pagina.goto(`${endereco}#/inicio`);
      await recenteServidor.click();
      await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/servidor/${pessoaId}`);
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      rastros.push(await rastro(pagina, 'ficha aberta pelo recente'));

      conferir(rastros);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
      mock.liberar();
    }
  });
});
