// Interface de rascunhos com API sintética: revisão da fatia 10 ("Revisei a prévia", rodapé a 1366x768) e painel do histórico funcional.
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { motivoDe } from './apoio/acessibilidade.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { abrirRascunho, selecionarAba } from './apoio/rascunhos-navegacao.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import {
  coordenadorId,
  matricula,
  nome,
  outroCoordenadorId,
  pessoaId,
  responder,
  semearRascunho,
  type Simulacao,
  usuarioId,
  vinculoId,
} from './apoio/rascunhos-dados.js';
import { prepararRascunhos } from './apoio/rascunhos-simulacao.js';

describe('interface de rascunhos com API sintética', () => {
  const previa = usarPreviaWeb();
  const tela = prepararRascunhos(previa);
  let endereco: string;
  let pagina: Page;
  let estado: Simulacao;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, estado } = tela));

  it('revisão da fatia 10: "Revisei a prévia" vale só para o conteúdo revisado; o coordenador escolhido não é trocado', async () => {
    semearRascunho(estado, usuarioId);
    await pagina.route(
      (url) => url.pathname === '/api/v1/documentos/coordenadores',
      (rota) =>
        responder(rota, 200, {
          itens: [
            { id: coordenadorId, nome: 'Coordenador Ficticio', matricula: 'COORD-FICTICIO' },
            { id: outroCoordenadorId, nome: 'Outro Coordenador Ficticio', matricula: 'COORD-OUTRO' },
          ],
          proximoCursor: null,
        }),
    );
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Concluir');
    const coordenador = pagina.getByLabel('Coordenador destinatário');
    await coordenador.waitFor();
    await coordenador.selectOption(outroCoordenadorId);
    // Trocar de opção e voltar não troca o coordenador escolhido (o componente não reaplica a sugestão).
    await pagina.getByRole('radio', { name: 'Emitir agora' }).check();
    await pagina.getByRole('radio', { name: 'Enviar para conferência' }).check();
    expect(await coordenador.inputValue()).toBe(outroCoordenadorId);
    const revisei = pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true });
    await revisei.check();
    const encaminhar = pagina.getByRole('button', { name: 'Encaminhar', exact: true });
    expect(await motivoDe(encaminhar)).toBeNull();
    // Mudou o conteúdo depois de marcar: a marcação deixa de valer e a ação final volta a pedir a revisão.
    await selecionarAba(pagina, 'Lançamentos');
    await pagina.getByLabel('Faltas em 2005').fill('30');
    await pagina.getByLabel('Motivo da alteração').fill('Faltas fictícias');
    await selecionarAba(pagina, 'Concluir');
    const salvarEncaminhar = pagina.getByRole('button', { name: 'Salvar e encaminhar', exact: true });
    expect(await revisei.isChecked()).toBe(false);
    expect(await salvarEncaminhar.isDisabled()).toBe(true);
    expect(await motivoDe(salvarEncaminhar)).toBe('Marque "Revisei a prévia" para concluir.');
    // "Emitir agora" também.
    await pagina.getByRole('radio', { name: 'Emitir agora' }).check();
    expect(await motivoDe(pagina.getByRole('button', { name: 'Emitir agora', exact: true }))).toBe(
      'Marque "Revisei a prévia" para concluir.',
    );
    await pagina.getByRole('radio', { name: 'Enviar para conferência' }).check();
    expect(await coordenador.inputValue()).toBe(outroCoordenadorId);
    // Revisada de novo, encaminha ao coordenador escolhido, sem gravar o que não foi revisado antes.
    await revisei.check();
    await salvarEncaminhar.click();
    await pagina
      .getByText('DOF encaminhada a Outro Coordenador Ficticio para conferência.', { exact: false })
      .waitFor();
    expect(estado.rascunho?.encaminhamento?.destinatarioId).toBe(outroCoordenadorId);
    expect(estado.rascunho?.entrada.anos.find((ano) => ano.ano === 2005)?.faltas).toBe(30);
  });

  it('revisão da fatia 10: a 1366x768 o rodapé com motivo e bloqueio não sobrepõe os totais nem cobre o foco', async () => {
    semearRascunho(estado, usuarioId);
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await pagina.getByLabel('Faltas em 2000').fill('');
    await pagina.getByRole('button', { name: 'Próximo: Texto e processo', exact: true }).click();
    await pagina.getByLabel('Motivo da alteração').waitFor();
    const rodape = pagina.locator('.rodape-assistente');
    const bloqueio = rodape.locator('.motivo-bloqueio');
    await bloqueio.waitFor();
    const medidas = await rodape.evaluate((elemento) => {
      const rotulos = [...elemento.querySelectorAll('dt')].map((dt) => dt.getBoundingClientRect());
      const sobrepostos = rotulos.some((a, i) =>
        rotulos.some((b, j) => i < j && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
      );
      const motivo = elemento.querySelector('.motivo-bloqueio')?.getBoundingClientRect();
      return {
        altura: elemento.getBoundingClientRect().height,
        sobrepostos,
        larguraMotivo: motivo?.width ?? 0,
        scrollPadding: parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom),
      };
    });
    expect(medidas.sobrepostos).toBe(false);
    // O motivo do bloqueio fica numa linha própria, não numa coluna de uma palavra por linha.
    expect(medidas.larguraMotivo).toBeGreaterThan(400);
    // Antes da correção: cerca de 275 px. Agora: totais, ações e o motivo em até três linhas compactas.
    expect(medidas.altura).toBeLessThanOrEqual(190);
    // O scroll-padding acompanha a altura real do rodapé: o foco por Tab nunca fica sob ele.
    expect(medidas.scrollPadding).toBeGreaterThanOrEqual(medidas.altura);
    await pagina.getByRole('button', { name: 'Recolher prévia', exact: true }).focus();
    const encoberto = await pagina.evaluate(() => {
      const alvo = document.activeElement?.getBoundingClientRect();
      const barra = document.querySelector('.rodape-assistente')?.getBoundingClientRect();
      return alvo && barra ? alvo.bottom > barra.top : true;
    });
    expect(encoberto).toBe(false);
  });

  it('painel "Histórico funcional no período" só leitura: consulta só ao abrir, filtra pelas datas e não preenche nada', async () => {
    semearRascunho(estado, usuarioId);
    const consultas: string[] = [];
    await pagina.route(
      (url) => url.pathname === `/api/v1/servidores/${pessoaId}/referencias` && url.searchParams.get('limite') === '50',
      (rota) => {
        consultas.push(rota.request().url());
        return responder(rota, 200, {
          pessoaId,
          vinculoId,
          revisaoPessoa: '1',
          revisaoVinculo: '1',
          cadastro: {
            nome,
            cpf: cpfSintetico(),
            nascimento: '1960-05-04',
            nomeMae: null,
            nomePai: null,
            pisPasep: null,
            rgNumero: null,
            rgOrgao: null,
            rgExpedicao: null,
            tituloEleitor: null,
            endereco: null,
            matricula,
            numeroVinculo: 1,
            situacao: 'ATIVO',
            regimeJuridico: null,
            cargo: null,
            classe: null,
            nivel: null,
            referencia: null,
            setor: null,
            orgaoCodigo: null,
            orgao: null,
            admissao: '1980-01-01',
            desligamento: null,
          },
          pessoa: { Nome: nome },
          registros: [
            {
              id: '1',
              campos: {
                tipo: 'FERIAS',
                data_inicio: '2001-02-01',
                data_fim: '2001-03-02',
                dias: '30',
                portaria: 'P 1/2001',
                descricao: 'Férias fictícias',
              },
            },
            {
              id: '2',
              campos: {
                tipo: 'FALTA',
                data_inicio: '2030-01-10',
                data_fim: '2030-01-10',
                dias: '1',
                portaria: null,
                descricao: 'Fora do período',
              },
            },
            {
              id: '3',
              campos: {
                tipo: 'EVENTO',
                data_inicio: null,
                data_fim: null,
                dias: null,
                portaria: null,
                descricao: 'Sem data',
              },
            },
          ],
          proximoCursor: null,
        });
      },
    );
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    const painel = pagina.locator('details.historico-periodo');
    await painel.waitFor();
    // Nada é pedido sem o operador abrir o painel.
    expect(consultas).toHaveLength(0);
    await painel.locator('summary').click();
    const tabela = pagina.getByRole('region', { name: 'Histórico funcional no período' });
    await tabela.waitFor();
    expect(consultas).toHaveLength(1);
    expect(await tabela.locator('tbody tr').count()).toBe(1);
    expect(await tabela.innerText()).toContain('Férias fictícias');
    expect(await tabela.innerText()).not.toContain('Fora do período');
    await painel.getByText('1 registro(s) sem data de início não aparecem aqui', { exact: false }).waitFor();
    // Só leitura: nenhum campo, nenhum botão de copiar ou sugerir; a tabela anual segue intacta (princípio II; D6).
    expect(await painel.locator('input, textarea, select').count()).toBe(0);
    expect(await painel.getByRole('button').count()).toBe(0);
    expect(await pagina.getByLabel('Faltas em 2001').inputValue()).toBe('0');
    expect(await pagina.getByText('Alterações não salvas', { exact: true }).count()).toBe(0);
    // O período menor filtra de novo, sem nova consulta.
    await pagina.getByLabel('Fim do período').fill('2000-12-31');
    await painel.getByText('0 registro(s) no período', { exact: false }).waitFor();
    expect(consultas).toHaveLength(1);
    expect(estado.escritas).toBe(0);
  });
});
