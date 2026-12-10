// Interface de rascunhos com API sintética: blocos com prévia isolada, verificação atrasada e fonte conferida.
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RascunhoDof } from '@sisdoc/contratos';
import { consultaReferenciaValida } from './apoio/consulta-referencia.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { abrirRascunho, calcularTabela, iniciarCalculo, selecionarAba } from './apoio/rascunhos-navegacao.js';
import { limiteTempo } from './apoio/tempo.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import {
  documentoId,
  fonteSintetica,
  matricula,
  nome,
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

  it('edita blocos com prévia isolada e atualizada, preservando alterações e conflitos', async () => {
    await pagina.goto(endereco);
    await pagina.route('**/api/v1/**', async (rota) => {
      const url = new URL(rota.request().url());
      if (url.pathname !== `/api/v1/servidores/${pessoaId}/referencias` || url.searchParams.get('limite') !== '50') {
        await rota.fallback();
        return;
      }
      expect(consultaReferenciaValida(url.toString())).toBe(true);
      await responder(rota, 200, {
        pessoaId,
        vinculoId,
        revisaoPessoa: '1',
        revisaoVinculo: '1',
        cadastro: {
          nome,
          cpf: cpfSintetico(),
          nascimento: '1960-05-04',
          nomeMae: 'Mãe fictícia',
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
          regimeJuridico: 'ESTATUTARIO',
          cargo: 'Cargo fictício',
          classe: null,
          nivel: null,
          referencia: 'UNICA',
          setor: null,
          orgaoCodigo: null,
          orgao: 'Órgão fictício',
          admissao: estado.admissao,
          desligamento: null,
        },
        pessoa: { Nome: nome },
        registros: [
          {
            id: '66666666-6666-4666-8666-666666666666',
            campos: {
              tipo: 'progressao',
              data_inicio: '2024-06-10',
              data_fim: null,
              portaria: 'Portaria 123/2024',
              descricao: 'Progressão fictícia registrada',
              observacao: null,
            },
          },
        ],
        proximoCursor: null,
      });
    });
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();

    await selecionarAba(pagina, 'Texto e processo');
    expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
    await pagina.locator('summary').filter({ hasText: 'Sugestões revisáveis do histórico funcional' }).click();
    await pagina.getByRole('button', { name: 'Carregar eventos funcionais' }).click();
    await pagina.getByRole('heading', { name: 'progressao', exact: true }).waitFor();
    await pagina.getByLabel('Destino da sugestão').selectOption('progressao');
    await pagina.getByRole('button', { name: 'Adicionar ao rascunho como bloco inativo' }).click();
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toContain('Tipo registrado: progressao');
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toContain('Ato: Portaria 123/2024');
    expect(await pagina.getByRole('checkbox', { name: 'Ativar bloco 1' }).isChecked()).toBe(false);
    await pagina.getByRole('button', { name: 'Remover bloco novo 1' }).click();
    expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    const textoInicial = '<script>window.top.intrusao=1</script> {{nome}} {{cargo}} {{desconhecida}}';
    await pagina.getByLabel('Texto do bloco 1').fill(textoInicial);
    // Uma gravação só para todas as seções: o motivo único fica no rodapé e os lançamentos continuam editáveis.
    expect(await pagina.getByLabel('Motivo da alteração').isVisible()).toBe(true);
    expect(await pagina.getByLabel('Fim do período').isDisabled()).toBe(false);
    expect(await pagina.getByText('Há alterações não salvas.').isVisible()).toBe(true);
    const quadro = pagina.frameLocator('iframe[title="Prévia provisória da DOF"]');
    await quadro.getByText('Variável não disponível: desconhecida').waitFor();
    expect(await pagina.locator('iframe[title="Prévia provisória da DOF"]').getAttribute('sandbox')).toBe('');
    expect(await quadro.locator('script').count()).toBe(0);
    expect(await quadro.locator('img').count()).toBe(1);
    expect(
      await quadro
        .locator('img[alt="Brasão de São Luís"]')
        .evaluate((imagem: HTMLImageElement) => imagem.complete && imagem.naturalWidth > 0),
    ).toBe(true);
    expect(await quadro.locator('img[src="x"]').count()).toBe(0);
    expect(await quadro.getByText('Cargo fictício', { exact: false }).count()).toBeGreaterThan(0);
    expect(await quadro.getByText('Pessoa Ficticia', { exact: false }).count()).toBeGreaterThan(0);
    expect(await pagina.evaluate(() => Reflect.has(window, 'intrusao'))).toBe(false);

    const duracoes: number[] = [];
    for (let indice = 0; indice < 5; indice += 1) {
      const inicio = await pagina.evaluate(() => performance.now());
      await pagina.getByLabel('Texto do bloco 1').fill(`${'X'.repeat(7900)} MARCADOR-PREVIA-${indice}`);
      await quadro.getByText(`MARCADOR-PREVIA-${indice}`, { exact: false }).waitFor();
      duracoes.push((await pagina.evaluate(() => performance.now())) - inicio);
    }
    const maiorDuracao = Math.max(...duracoes);
    expect(maiorDuracao).toBeLessThan(limiteTempo(200));
    process.stdout.write(`Prévia sintética de 45 anos: maior tempo edição-exibição ${maiorDuracao.toFixed(1)} ms.\n`);

    await pagina.getByLabel('Tipo de bloco').first().selectOption('progressao');
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    await pagina.getByLabel('Texto do bloco 2').fill('Segundo bloco fictício');
    await pagina.getByRole('button', { name: 'Subir bloco 2' }).click();
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('Segundo bloco fictício');
    await pagina.getByRole('checkbox', { name: 'Ativar bloco 2' }).uncheck();
    await quadro.getByText('Segundo bloco fictício').waitFor();
    expect(await quadro.getByText('MARCADOR-PREVIA-4', { exact: false }).count()).toBe(0);
    await pagina.getByLabel('Motivo da alteração').fill('Edição fictícia de blocos');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 2.', { exact: false }).waitFor();
    expect(estado.rascunho?.blocos.map((bloco) => [bloco.codigo, bloco.ativo])).toEqual([
      ['progressao', true],
      ['contratacao', false],
    ]);
    // Só a seção alterada vai na gravação única, com o motivo único.
    expect(Object.keys(estado.gravacoes.at(-1) ?? {}).sort()).toEqual(['blocos', 'motivo', 'revisao']);
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);

    await pagina.getByLabel('Texto do bloco 1').fill('Alteração que deve ser preservada');
    await pagina.getByLabel('Motivo da alteração').fill('Tentativa fictícia');
    estado.conflito = true;
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina
      .getByRole('alert')
      .getByText(/O rascunho foi alterado/)
      .waitFor();
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('Alteração que deve ser preservada');
    estado.conflito = false;
    estado.falhaRede = true;
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina
      .getByRole('alert')
      .getByText(/Não foi possível confirmar a gravação/)
      .waitFor();
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('Alteração que deve ser preservada');
    expect(
      await pagina.evaluate(() => {
        const evento = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(evento);
        return evento.defaultPrevented;
      }),
    ).toBe(true);
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 3.', { exact: false }).waitFor();
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Texto e processo');
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('Alteração que deve ser preservada');
    expect(await pagina.getByRole('checkbox', { name: 'Ativar bloco 2' }).isChecked()).toBe(false);

    await pagina.setViewportSize({ width: 375, height: 812 });
    const medidas = await pagina.evaluate(() => ({
      tela: document.documentElement.clientWidth,
      conteudo: document.documentElement.scrollWidth,
      local: Object.keys(localStorage).filter((chave) => !chave.startsWith('sisdoc:recentes:')).length,
      sessao: sessionStorage.length,
    }));
    expect(medidas.conteudo).toBeLessThanOrEqual(medidas.tela);
    expect(medidas.local).toBe(0);
    expect(medidas.sessao).toBe(0);
  });

  it('descarta a verificação atrasada de uma revisão anterior quando o rascunho é salvo de novo', async () => {
    semearRascunho(estado, usuarioId, { processo: null, revisao: 1 });
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    // A verificação do servidor roda sozinha em Concluir; a fonte da revisão 1 fica presa na rede.
    estado.adiarPrevia = true;
    await selecionarAba(pagina, 'Concluir');
    await expect.poll(() => estado.liberarPrevia !== null, { timeout: 10000 }).toBe(true);
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    await pagina.getByLabel('Motivo da alteração').fill('Processo fictício');
    await pagina.keyboard.press('Control+S');
    await pagina.getByText('Rascunho salvo na revisão 2.', { exact: false }).waitFor();
    const liberar = estado.liberarPrevia as (() => void) | null;
    estado.adiarPrevia = false;
    estado.liberarPrevia = null;
    liberar?.();
    await selecionarAba(pagina, 'Concluir');
    // A resposta da revisão 1 chegou depois: não vira erro nem pendência; a da revisão 2 é a que vale.
    await expect
      .poll(() => pagina.getByText('Nenhuma pendência encontrada nesta verificação.').count(), { timeout: 10000 })
      .toBe(1);
    expect(await pagina.getByRole('alert').count()).toBe(0);
    await pagina
      .frameLocator('iframe[title="Prévia provisória da DOF"]')
      .getByText('1234/5678', { exact: true })
      .waitFor();
  });

  it('confere a fonte mostrada na prévia antes de conferir: dados do servidor alterados interrompem o gesto', async () => {
    semearRascunho(estado, usuarioId);
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await pagina
      .frameLocator('iframe[title="Prévia provisória da DOF"]')
      .getByText(/Mãe fictícia/)
      .first()
      .waitFor();
    await selecionarAba(pagina, 'Concluir');
    await pagina.getByText('Nenhuma pendência encontrada nesta verificação.').waitFor();
    // A fonte mudou depois de a prévia ser mostrada: o nome da mãe na API já é outro.
    await pagina.route(`**/api/v1/documentos/${documentoId}/dados-previa`, (rota) =>
      responder(rota, 200, {
        ...fonteSintetica(estado.rascunho as RascunhoDof, estado.admissao, estado.revisaoFonte),
        nomeMae: 'Outra mãe fictícia',
      }),
    );
    await pagina.getByRole('radio', { name: 'Conferir eu mesmo, sem emitir' }).check();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await pagina.getByRole('button', { name: 'Conferir', exact: true }).click();
    await pagina
      .getByRole('alert')
      .getByText(/Os dados do servidor mudaram desde a prévia/)
      .waitFor();
    expect(estado.conferido).toBeNull();
    await pagina.unroute(`**/api/v1/documentos/${documentoId}/dados-previa`);
    // Prévia e fonte iguais de novo: a conferência do autor acontece (R14).
    await pagina.getByRole('button', { name: 'Conferir', exact: true }).click();
    await pagina.getByText('DOF conferida.', { exact: false }).waitFor();
    expect(estado.conferido).not.toBeNull();
  });
});
