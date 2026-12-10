// Interface de rascunhos com API sintética: "Nova DOF" e gravação única (Ctrl+S, 409, resposta atrasada, processo apagado, diferença só no texto).
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { motivoDe } from './apoio/acessibilidade.js';
import { abrirRascunho, selecionarAba } from './apoio/rascunhos-navegacao.js';
import { limiteTempo } from './apoio/tempo.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { documentoId, nome, semearRascunho, type Simulacao, usuarioId, vinculoId } from './apoio/rascunhos-dados.js';
import { prepararRascunhos } from './apoio/rascunhos-simulacao.js';

describe('interface de rascunhos com API sintética', () => {
  const previa = usarPreviaWeb();
  const tela = prepararRascunhos(previa);
  let endereco: string;
  let pagina: Page;
  let estado: Simulacao;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, estado } = tela));

  // Fatia 10 (T153; US2 cenas 1 a 3; FR-010 a FR-012; D4): assistente em 3 etapas, gravação única.
  it('"Nova DOF" abre Lançamentos com o Início pela admissão; vazios destacados só viram zero com a confirmação; Ctrl+S cria sem motivo e a rota vira a do documento', async () => {
    estado.papel = 'analista';
    await pagina.goto(endereco);
    await pagina.getByLabel('Termo de busca').fill('Pessoa');
    await pagina.locator('.cabecalho').getByRole('button', { name: 'Buscar', exact: true }).click();
    await pagina.getByRole('button', { name: /^Abrir ficha de / }).click();
    await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DOF', exact: true }).click();
    await pagina.getByRole('tab', { name: '1. Lançamentos', exact: true, selected: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/nova?vinculo=${vinculoId}`);
    expect(await pagina.getByLabel('Início do período').inputValue()).toBe('1980-01-01');
    expect(await pagina.title()).toBe('Nova DOF · SisDoc');
    await pagina.getByLabel('Fim do período').fill('1982-12-31');
    // Tabela gerada pelas datas, na largura toda, com a legenda das siglas.
    await pagina.getByText('3 ano(s) no intervalo efetivo.', { exact: false }).waitFor();
    await pagina.getByRole('region', { name: 'Legenda das siglas' }).first().waitFor();
    // Colar valores de planilha a partir de uma célula preenche linhas e colunas; Enter desce para o ano seguinte.
    await pagina.getByLabel('Faltas em 1980').focus();
    await pagina.evaluate(() => {
      const alvo = document.activeElement as HTMLInputElement;
      const dados = new DataTransfer();
      dados.setData('text/plain', '1\t2\n3\t4\n');
      alvo.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dados, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => pagina.getByLabel('T/S em 1981').inputValue()).toBe('4');
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('1');
    expect(await pagina.getByLabel('T/S em 1980').inputValue()).toBe('2');
    expect(await pagina.getByLabel('Faltas em 1981').inputValue()).toBe('3');
    await pagina.getByLabel('Faltas em 1981').press('Enter');
    expect(await pagina.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Faltas em 1982');
    // Avançar com vazios: destaca as células, leva à confirmação e não marca nada sozinho (US2 cena 2; FR-012).
    await pagina.getByRole('button', { name: 'Próximo: Texto e processo', exact: true }).click();
    expect(await pagina.getByRole('tab', { name: '1. Lançamentos', exact: true }).getAttribute('aria-selected')).toBe(
      'true',
    );
    await pagina
      .getByRole('alert')
      .getByText('20 campo(s) vazio(s) na tabela, destacados.', { exact: false })
      .waitFor();
    expect(await pagina.locator('input.dias-anuais.vazio').count()).toBe(20);
    expect(await pagina.getByLabel('PB em 1982').getAttribute('aria-invalid')).toBe('true');
    const confirmar = pagina.getByRole('checkbox', { name: 'Tratar estes 20 campos vazios como zero' });
    expect(await confirmar.isChecked()).toBe(false);
    await expect.poll(() => confirmar.evaluate((caixa) => caixa === document.activeElement)).toBe(true);
    expect(await pagina.locator('.barra-totais dd').first().textContent()).toBe('—');
    expect(await pagina.locator('iframe[title="Prévia provisória da DOF"]').count()).toBe(0);
    await confirmar.check();
    expect(await pagina.locator('input.dias-anuais.vazio').count()).toBe(0);
    // Totais ao vivo: cada tecla recalcula no navegador em menos de 200 ms, sem gravar nada.
    await expect.poll(() => pagina.locator('.barra-totais dd').first().textContent(), { timeout: 10000 }).toBe('1.096');
    const duracoes: number[] = [];
    for (const [indice, valor] of ['5', '7', '9'].entries()) {
      const antes = await pagina.locator('.barra-totais dd').nth(2).textContent();
      const inicio = await pagina.evaluate(() => performance.now());
      await pagina.getByLabel('Faltas em 1982').fill(valor);
      await expect.poll(() => pagina.locator('.barra-totais dd').nth(2).textContent()).not.toBe(antes);
      duracoes.push((await pagina.evaluate(() => performance.now())) - inicio);
      expect(indice).toBeGreaterThanOrEqual(0);
    }
    expect(Math.max(...duracoes)).toBeLessThan(limiteTempo(200));
    expect(estado.escritas).toBe(0);
    await pagina.getByText('Alterações não salvas', { exact: true }).waitFor();
    // Uma célula esvaziada depois da confirmação volta a exigir a confirmação.
    await pagina.getByLabel('Faltas em 1980').fill('');
    expect(await pagina.getByRole('checkbox', { name: 'Tratar estes 20 campos vazios como zero' }).isChecked()).toBe(
      false,
    );
    await pagina.getByRole('checkbox', { name: 'Tratar estes 20 campos vazios como zero' }).check();
    // Ctrl+S: a primeira gravação cria o rascunho sem motivo (D4) e leva o endereço ao documento, por replaceState.
    const entradas = await pagina.evaluate(() => history.length);
    await pagina.keyboard.press('Control+S');
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    expect(estado.ultimaCriacao).not.toHaveProperty('motivo');
    expect(estado.escritas).toBe(1);
    await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}`);
    expect(await pagina.evaluate(() => history.length)).toBe(entradas);
    expect(await pagina.title()).toBe('DOF em rascunho · SisDoc');
    await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
    // A etapa vai ao endereço por replaceState; nome e CPF nunca (LGPD).
    await pagina.getByRole('button', { name: 'Próximo: Texto e processo', exact: true }).click();
    await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=texto`);
    expect(await pagina.evaluate(() => history.length)).toBe(entradas);
    await expect
      .poll(() => pagina.evaluate(() => document.activeElement?.textContent ?? ''))
      .toBe('2. Texto e processo');
    expect(decodeURIComponent(pagina.url())).not.toContain(nome);
    expect(await pagina.title()).not.toContain(nome);
  });

  it('uma gravação com um motivo para alterações em várias etapas; Ctrl+S; 409 avisado sem perder nada', async () => {
    semearRascunho(estado, usuarioId, { processo: null });
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await pagina.getByLabel('Faltas em 2000').fill('3');
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    await pagina.getByLabel('Texto do bloco 1').fill('Texto fictício da declaração');
    await pagina.getByText('Alterações não salvas', { exact: true }).waitFor();
    // Sem motivo, Ctrl+S não grava: o foco vai ao motivo único.
    await pagina.keyboard.press('Control+S');
    await pagina.getByRole('alert').getByText('Informe o motivo da alteração.').waitFor();
    await expect
      .poll(() => pagina.evaluate(() => (document.activeElement as HTMLInputElement | null)?.id ?? ''))
      .toMatch(/-motivo$/);
    expect(estado.escritas).toBe(0);
    await pagina.getByLabel('Motivo da alteração').fill('Lançamentos, processo e texto revisados');
    // Outra aba gravou antes: o 409 é avisado e nada da tela se perde.
    estado.conflito = true;
    await pagina.keyboard.press('Control+S');
    await pagina
      .getByRole('alert')
      .getByText(/O rascunho foi alterado/)
      .waitFor();
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('Texto fictício da declaração');
    expect(await pagina.getByLabel('Motivo da alteração').inputValue()).toBe('Lançamentos, processo e texto revisados');
    estado.conflito = false;
    await pagina.keyboard.press('Control+S');
    await pagina.getByText('Rascunho salvo na revisão 3.', { exact: false }).waitFor();
    // Uma gravação, um motivo, três seções.
    expect(estado.escritas).toBe(1);
    expect(estado.gravacoes).toHaveLength(1);
    expect(estado.gravacoes[0]).toMatchObject({
      revisao: 2,
      motivo: 'Lançamentos, processo e texto revisados',
      processo: '1234/5678',
    });
    expect(Object.keys(estado.gravacoes[0]).sort()).toEqual([
      'admissaoEsperada',
      'blocos',
      'calculo',
      'motivo',
      'processo',
      'revisao',
    ]);
    expect(estado.rascunho?.entrada.anos.find((ano) => ano.ano === 2000)?.faltas).toBe(3);
    expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
    await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
  });

  it('revisão da fatia 10: a resposta atrasada da gravação não apaga o que foi digitado durante ela', async () => {
    semearRascunho(estado, usuarioId);
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    await pagina.getByLabel('Texto do bloco 1').fill('ABC');
    await pagina.getByLabel('Motivo da alteração').fill('Texto fictício');
    let liberar: (() => void) | null = null;
    await pagina.route(
      `**/api/v1/documentos/${documentoId}/completo`,
      async (rota) => {
        await new Promise<void>((resolve) => {
          liberar = resolve;
        });
        return rota.fallback();
      },
      { times: 1 },
    );
    await pagina.keyboard.press('Control+S');
    await expect.poll(() => liberar !== null, { timeout: 10000 }).toBe(true);
    // Durante a gravação, o operador continua digitando no bloco e no processo.
    await pagina.getByLabel('Texto do bloco 1').fill('ABCXYZ');
    await pagina.getByLabel('Número do processo').fill('9999/9999');
    (liberar as (() => void) | null)?.();
    await pagina.getByText('Rascunho salvo na revisão 3.', { exact: false }).waitFor();
    expect(estado.rascunho?.blocos[0]?.texto).toBe('ABC');
    expect(estado.rascunho?.processo).toBe('1234/5678');
    // O que veio depois do pedido continua na tela, como não salvo (a saída continua protegida).
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('ABCXYZ');
    expect(await pagina.getByLabel('Número do processo').inputValue()).toBe('9999/9999');
    await pagina.getByText('Alterações não salvas', { exact: true }).waitFor();
    expect(await pagina.getByText('Tudo salvo', { exact: true }).count()).toBe(0);
    await pagina.getByLabel('Motivo da alteração').fill('Complemento fictício');
    await pagina.keyboard.press('Control+S');
    await pagina.getByText('Rascunho salvo na revisão 4.', { exact: false }).waitFor();
    expect(estado.rascunho?.blocos[0]?.texto).toBe('ABCXYZ');
    expect(estado.rascunho?.processo).toBe('9999/9999');
    await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
  });

  it('revisão da fatia 10: apagar o número do processo salvo não o remove sem a confirmação; "Corrigir" com o campo desabilitado vai ao título', async () => {
    semearRascunho(estado, usuarioId);
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByLabel('Número do processo').fill('');
    await pagina.getByLabel('Motivo da alteração').fill('Processo fictício');
    const salvar = pagina.getByRole('button', { name: 'Salvar alterações', exact: true });
    expect(await motivoDe(salvar)).toBe('Informe o número do processo ou confirme a remoção.');
    await salvar.click();
    await pagina.getByRole('alert').getByText('Informe o número do processo ou confirme a remoção.').waitFor();
    await expect
      .poll(() => pagina.evaluate(() => (document.activeElement as HTMLInputElement | null)?.id ?? ''), {
        timeout: 10000,
      })
      .toMatch(/-processo$/);
    expect(estado.gravacoes).toHaveLength(0);
    expect(estado.rascunho?.processo).toBe('1234/5678');
    // Com a remoção confirmada, o campo fica desabilitado: o "Corrigir" da pendência leva o foco ao título da etapa.
    await pagina.getByRole('checkbox', { name: 'Confirmo a remoção do número de processo.' }).check();
    await selecionarAba(pagina, 'Concluir');
    await pagina
      .locator('.pendencias-dof li', { hasText: 'Informe o número do processo.' })
      .getByRole('button', { name: 'Corrigir', exact: true })
      .click();
    await expect
      .poll(() => pagina.getByRole('tab', { name: '2. Texto e processo', exact: true }).getAttribute('aria-selected'), {
        timeout: 10000,
      })
      .toBe('true');
    await expect
      .poll(
        () =>
          pagina.evaluate(() =>
            document.activeElement?.tagName === 'H3'
              ? document.activeElement.textContent
              : document.activeElement?.tagName,
          ),
        { timeout: 10000 },
      )
      .toBe('2. Texto e processo');
    await salvar.click();
    await pagina.getByText('Rascunho salvo na revisão 3.', { exact: false }).waitFor();
    expect(estado.gravacoes.at(-1)).toMatchObject({ processo: null, confirmarRemocaoProcesso: true });
  });

  it('revisão da fatia 10: diferença só no texto da tabela (0 apagado e confirmado como zero, ano fora do período) não é alteração', async () => {
    semearRascunho(estado, usuarioId);
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
    await pagina.getByLabel('Faltas em 2000').fill('');
    await pagina.getByRole('checkbox', { name: 'Tratar estes 1 campos vazios como zero' }).check();
    // O pedido continua igual ao gravado: nada a salvar, sem motivo, e os gestos compostos não gravam.
    await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
    expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
    expect(await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).isDisabled()).toBe(true);
    // Um ano digitado fora do período (o fim avançou e voltou) também não conta.
    await pagina.getByLabel('Fim do período').fill('2025-12-31');
    await pagina.getByLabel('Faltas em 2025').waitFor();
    for (const campo of ['Faltas', 'T/S', 'P/F', 'I/P', 'Outros', 'PB', 'PV', 'Licença-prêmio']) {
      const celula = pagina.getByLabel(`${campo} em 2025`, { exact: true });
      await celula.fill('5');
    }
    await pagina.getByLabel('Fim do período').fill('2024-12-31');
    await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
    await selecionarAba(pagina, 'Concluir');
    await pagina.getByRole('button', { name: 'Encaminhar', exact: true }).waitFor();
    expect(await pagina.getByRole('button', { name: 'Salvar e encaminhar', exact: true }).count()).toBe(0);
    expect(estado.gravacoes).toHaveLength(0);
  });
});
