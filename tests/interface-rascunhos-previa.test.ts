// Interface de rascunhos com API sintética: identificação, desempenho da prévia, máscara do processo, prévia recolhível e Concluir.
import path from 'node:path';
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { motivoDe } from './apoio/acessibilidade.js';
import { abrirRascunho, calcularTabela, iniciarCalculo, selecionarAba } from './apoio/rascunhos-navegacao.js';
import { limiteTempo } from './apoio/tempo.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { nome, semearRascunho, type Simulacao, usuarioId } from './apoio/rascunhos-dados.js';
import { prepararRascunhos } from './apoio/rascunhos-simulacao.js';

describe('interface de rascunhos com API sintética', () => {
  const previa = usarPreviaWeb();
  const tela = prepararRascunhos(previa);
  let endereco: string;
  let pagina: Page;
  let estado: Simulacao;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, estado } = tela));

  it('edita identificação somente na declaração, reabre ajustes e adapta a prévia às telas', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await abrirRascunho(pagina);
    await pagina.locator('summary').filter({ hasText: 'Dados do servidor · Ajustar nesta declaração' }).click();
    const escritas = estado.escritas;
    await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome ajustado na declaração');
    const quadro = pagina.frameLocator('iframe[title="Prévia provisória da DOF"]');
    await quadro.getByText('Nome ajustado na declaração', { exact: true }).waitFor();
    expect(estado.escritas).toBe(escritas);
    expect(await pagina.getByText(`Referência: ${nome}`, { exact: false }).isVisible()).toBe(true);
    for (const [width, height] of [
      [1366, 768],
      [1920, 1080],
      [390, 844],
    ]) {
      await pagina.setViewportSize({ width, height });
      expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width >= 1600) {
        // Em tela larga a prévia fica ao lado e para antes do rodapé fixo (sem querySelector global: o rodapé vem por ref).
        await pagina.getByRole('button', { name: 'Página inteira', exact: true }).click();
        await expect
          .poll(
            async () => {
              const caixa = await pagina.locator('.janela-previa').boundingBox();
              const rodape = await pagina.locator('.barra-totais').boundingBox();
              if (!caixa || !rodape) throw new Error('Prévia e rodapé devem estar disponíveis.');
              return caixa.y + caixa.height - rodape.y;
            },
            { timeout: 10000 },
          )
          .toBeLessThanOrEqual(0);
      }
      if (process.env.SISDOC_TEST_CAPTURAS)
        await pagina.screenshot({
          path: path.join(process.env.SISDOC_TEST_CAPTURAS, `sisdoc-previa-${width}.png`),
          fullPage: false,
        });
    }
    await pagina.setViewportSize({ width: 1366, height: 900 });
    await pagina.getByLabel('Motivo da alteração').fill('Nome ajustado somente na declaração fictícia');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 2.', { exact: false }).waitFor();
    expect(estado.rascunho?.entrada.ajustesCadastro?.nome).toBe('Nome ajustado na declaração');
    await abrirRascunho(pagina);
    await pagina.locator('summary').filter({ hasText: 'Dados do servidor · Ajustar nesta declaração' }).click();
    expect(await pagina.getByLabel('Nome completo', { exact: true }).inputValue()).toBe('Nome ajustado na declaração');
    await pagina.getByRole('button', { name: 'Usar referência para Nome completo' }).click();
    expect(await pagina.getByLabel('Nome completo', { exact: true }).inputValue()).toBe(nome);
    expect(estado.erros).toEqual([]);
  });

  it('atualiza a prévia válida em até 200 ms no limite técnico de blocos', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    if (!estado.rascunho) throw new Error('Rascunho sintético ausente.');
    estado.rascunho = {
      ...estado.rascunho,
      blocos: Array.from({ length: 200 }, (_, indice) => ({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(indice + 1).padStart(12, '0')}`,
        codigo: 'complementares',
        ativo: true,
        texto: `BLOCO-${indice + 1}-`.padEnd(100, 'x'),
      })),
    };
    await abrirRascunho(pagina);
    const quadro = pagina.frameLocator('iframe[title="Prévia provisória da DOF"]');
    await quadro.getByText('BLOCO-200-', { exact: false }).waitFor();
    await selecionarAba(pagina, 'Texto e processo');
    expect(await quadro.locator('.frequencia tbody tr').count()).toBe(46);
    const duracoes: number[] = [];
    for (let indice = 0; indice < 5; indice += 1) {
      const inicio = await pagina.evaluate(() => performance.now());
      await pagina.getByLabel('Texto do bloco 200').fill(`LIMITE-${indice}-`.padEnd(100, 'x'));
      await quadro.getByText(`LIMITE-${indice}-`, { exact: false }).waitFor();
      duracoes.push((await pagina.evaluate(() => performance.now())) - inicio);
    }
    const maiorDuracao = Math.max(...duracoes);
    expect(maiorDuracao).toBeLessThan(limiteTempo(200));
    process.stdout.write(
      `Prévia sintética no limite (45 anos, 200 blocos, 20.000 caracteres): ${maiorDuracao.toFixed(1)} ms.\n`,
    );
  });

  it('mantém a prévia abaixo de um segundo com muitos delimitadores malformados', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    if (!estado.rascunho) throw new Error('Rascunho sintético ausente.');
    estado.rascunho = {
      ...estado.rascunho,
      blocos: Array.from({ length: 200 }, (_, indice) => ({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(indice + 1).padStart(12, '0')}`,
        codigo: 'complementares',
        ativo: true,
        texto: `${'}}X'.repeat(33)}Z`,
      })),
    };
    await abrirRascunho(pagina);
    const quadro = pagina.frameLocator('iframe[title="Prévia provisória da DOF"]');
    await quadro.getByText('Há expressões de variáveis malformadas nos blocos ativos.').waitFor();
    expect(await quadro.locator('mark').count()).toBe(6600);
    await selecionarAba(pagina, 'Texto e processo');
    const duracoes: number[] = [];
    for (let indice = 0; indice < 5; indice += 1) {
      const inicio = await pagina.evaluate(() => performance.now());
      await pagina.getByLabel('Texto do bloco 200').fill(`MARCADOR-MALFORMADO-${indice}`.padEnd(100, '}'));
      await quadro.getByText(`MARCADOR-MALFORMADO-${indice}`, { exact: false }).waitFor();
      duracoes.push((await pagina.evaluate(() => performance.now())) - inicio);
    }
    const maiorDuracao = Math.max(...duracoes);
    expect(maiorDuracao).toBeLessThan(limiteTempo(1000));
    process.stdout.write(
      `Prévia sintética com delimitadores malformados (45 anos, 200 blocos, 20.000 caracteres): ${maiorDuracao.toFixed(1)} ms.\n`,
    );
  });

  it('valida e salva o processo somente com máscara configurada, preservando alterações pendentes', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByLabel('Número do processo').fill('12345678');
    await pagina.getByText('O número não corresponde às máscaras configuradas.').waitFor();
    await pagina.getByLabel('Motivo da alteração').fill('Processo fictício');
    // Processo e texto mudam juntos; o bloco continua editável (sem trava entre seções).
    expect(await pagina.getByRole('button', { name: 'Adicionar bloco' }).isDisabled()).toBe(false);
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina
      .getByRole('alert')
      .getByText('O número do processo não corresponde às máscaras configuradas.')
      .waitFor();
    expect(estado.escritas).toBe(1);
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    await pagina.getByLabel('Texto do bloco 1').fill('Referência {{processo}}');
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText('Referência 1234/5678').waitFor();
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 2.', { exact: false }).waitFor();
    expect(estado.rascunho?.processo).toBe('1234/5678');
    expect(estado.escritas).toBe(2);
    expect(Object.keys(estado.gravacoes.at(-1) ?? {}).sort()).toEqual(['blocos', 'motivo', 'processo', 'revisao']);

    await pagina.getByLabel('Número do processo').fill('9999/9999');
    await pagina.getByLabel('Motivo da alteração').fill('Correção fictícia');
    estado.conflito = true;
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina
      .getByRole('alert')
      .getByText(/O rascunho foi alterado/)
      .waitFor();
    expect(await pagina.getByLabel('Número do processo').inputValue()).toBe('9999/9999');
    estado.conflito = false;
    estado.falhaRede = true;
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina
      .getByRole('alert')
      .getByText(/Não foi possível confirmar a gravação/)
      .waitFor();
    expect(await pagina.getByLabel('Número do processo').inputValue()).toBe('9999/9999');
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 3.', { exact: false }).waitFor();
    if (!estado.rascunho) throw new Error('Rascunho sintético ausente.');
    estado.rascunho = { ...estado.rascunho, mascarasProcesso: [] };
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByText('Nenhuma máscara de processo está configurada.', { exact: false }).waitFor();
    expect(await pagina.getByLabel('Número do processo').inputValue()).toBe('9999/9999');
    expect(await pagina.getByLabel('Número do processo').isDisabled()).toBe(true);
    await pagina.getByRole('checkbox', { name: 'Confirmo a remoção do número de processo.' }).check();
    await pagina.getByLabel('Motivo da alteração').fill('Remoção fictícia');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 4.', { exact: false }).waitFor();
    expect(estado.rascunho?.processo).toBeNull();
    expect(estado.gravacoes.at(-1)).toMatchObject({ processo: null, confirmarRemocaoProcesso: true });
  });

  it('Concluir lista as pendências com "Corrigir" para a etapa certa e a verificação do servidor depois de salvar', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    // Sem salvar: pendências locais, cada uma com "Corrigir" (FR-013).
    await selecionarAba(pagina, 'Concluir');
    const pendencias = pagina.locator('.pendencias-dof');
    await pendencias
      .getByText('Lançamentos: 360 campo(s) vazio(s) na tabela anual, sem a confirmação para tratá-los como zero.')
      .waitFor();
    await pendencias.getByText('Texto e processo: Informe o número do processo.').waitFor();
    await pendencias
      .locator('li', { hasText: '360 campo' })
      .getByRole('button', { name: 'Corrigir', exact: true })
      .click();
    await expect
      .poll(() => pagina.getByRole('tab', { name: '1. Lançamentos', exact: true }).getAttribute('aria-selected'))
      .toBe('true');
    // O "Corrigir" leva o foco à confirmação dos vazios, que nunca é marcada sozinha (FR-012).
    await expect
      .poll(() => pagina.evaluate(() => document.activeElement?.closest('label')?.textContent ?? ''))
      .toBe('Tratar estes 360 campos vazios como zero');
    expect(await pagina.getByRole('checkbox', { name: 'Tratar estes 360 campos vazios como zero' }).isChecked()).toBe(
      false,
    );
    await calcularTabela(pagina);
    await selecionarAba(pagina, 'Concluir');
    await pendencias
      .locator('li', { hasText: 'Informe o número do processo.' })
      .getByRole('button', { name: 'Corrigir', exact: true })
      .click();
    await expect
      .poll(() => pagina.evaluate(() => (document.activeElement as HTMLInputElement | null)?.id ?? ''))
      .toMatch(/-processo$/);
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    await pagina.getByLabel('Texto do bloco 1').fill('Teste {{nome}} {{inexistente}} {{malformada');
    await pagina.keyboard.press('Control+S');
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    // Salvo e sem alterações: a verificação do servidor roda sozinha e soma as pendências dela.
    await selecionarAba(pagina, 'Concluir');
    await pendencias.getByText('Texto e processo: Há variáveis indisponíveis.').waitFor();
    await pendencias.getByText('Texto e processo: Há expressões malformadas.').waitFor();
    expect(await pendencias.getByText('Informe o número do processo.').count()).toBe(1);
    // "Emitir agora" e "Conferir" exigem a lista vazia; enviar para conferência não.
    await pagina.getByRole('radio', { name: 'Conferir eu mesmo, sem emitir' }).check();
    expect(await motivoDe(pagina.getByRole('button', { name: 'Conferir', exact: true }))).toBe(
      'Resolva as pendências acima para conferir.',
    );
  });

  it('a prévia é recolhível e editar não cria entrada no histórico do navegador', async () => {
    semearRascunho(estado, usuarioId);
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    const quadro = pagina.frameLocator('iframe[title="Prévia provisória da DOF"]');
    await quadro.getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    const recolher = pagina.getByRole('button', { name: 'Recolher prévia', exact: true });
    expect(await recolher.getAttribute('aria-expanded')).toBe('true');
    await recolher.click();
    expect(await pagina.locator('iframe[title="Prévia provisória da DOF"]').count()).toBe(0);
    const mostrar = pagina.getByRole('button', { name: 'Mostrar prévia', exact: true });
    expect(await mostrar.getAttribute('aria-expanded')).toBe('false');
    const entradas = await pagina.evaluate(() => history.length);
    // Recolhida, a edição continua; ao mostrar de novo, a prévia reflete o que está na tela.
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    await pagina.getByLabel('Texto do bloco 1').fill('MARCADOR-RECOLHIDA');
    await mostrar.click();
    await quadro.getByText('MARCADOR-RECOLHIDA').waitFor();
    // Várias edições com a prévia aberta: um iframe novo por conteúdo (key={html}) não soma entradas ao histórico.
    for (const texto of ['MARCADOR-A', 'MARCADOR-B', 'MARCADOR-C']) {
      await pagina.getByLabel('Texto do bloco 1').fill(texto);
      await quadro.getByText(texto).waitFor();
    }
    expect(await pagina.evaluate(() => history.length)).toBe(entradas);
  });
});
