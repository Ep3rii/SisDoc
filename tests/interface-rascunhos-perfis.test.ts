// Interface de rascunhos com API sintética: permissões por perfil, criação sem motivo, admin só leitura e selo da situação.
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { abrirRascunho, calcularTabela, iniciarCalculo, menu, selecionarAba } from './apoio/rascunhos-navegacao.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { coordenadorId, semearRascunho, type Simulacao, usuarioId } from './apoio/rascunhos-dados.js';
import { prepararRascunhos } from './apoio/rascunhos-simulacao.js';

describe('interface de rascunhos com API sintética', () => {
  const previa = usarPreviaWeb();
  const tela = prepararRascunhos(previa);
  let endereco: string;
  let pagina: Page;
  let estado: Simulacao;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, estado } = tela));

  it('permite que os perfis de edição trabalhem com rascunhos e preserva controles administrativos', async () => {
    estado.papel = 'analista';
    await pagina.goto(endereco);
    await pagina.getByText('Operador Ficticio').waitFor();
    expect(await menu(pagina, 'DOFs').count()).toBe(1);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    expect(await pagina.getByRole('button', { name: 'Salvar rascunho' }).count()).toBe(1);
    pagina.once('dialog', (dialogo) => void dialogo.accept());
    estado.papel = 'admin';
    await pagina.reload();
    // Fatia 6: o F5 mantém a DOF nova (#/dofs/nova?vinculo=); o admin só calcula, sem gravar.
    await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
    expect(await pagina.getByRole('button', { name: 'Salvar rascunho' }).count()).toBe(0);
    expect(await pagina.getByRole('button', { name: 'Início', exact: true }).count()).toBe(1);
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();

    estado.papel = 'coordenador';
    await pagina.reload();
    estado.falhaListagem = true;
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('alert').getByText('Falha sintética de listagem.').waitFor();
    estado.falhaListagem = false;
    estado.extras = 52;
    await pagina.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
    await pagina.getByRole('button', { name: 'Próxima', exact: true }).waitFor();
    expect(await pagina.locator('tbody tr').count()).toBe(50);
    await pagina.getByRole('button', { name: 'Próxima', exact: true }).click();
    await pagina.getByText('Pessoa fictícia 01', { exact: true }).waitFor();
    expect(await pagina.locator('tbody tr').count()).toBe(2);
    await pagina.getByRole('button', { name: 'Anterior', exact: true }).click();
    await pagina.getByText('Pessoa fictícia 52', { exact: true }).waitFor();
  });

  it('cria a DOF sem campo de motivo e envia a criação sem motivo', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    expect(estado.ultimaCriacao).not.toBeNull();
    expect(estado.ultimaCriacao).not.toHaveProperty('motivo');
  });

  it('o admin abre a DOF só para leitura, sem Editar, Conferir, Emitir, Devolver nem Encaminhar (SC-007)', async () => {
    semearRascunho(estado, usuarioId);
    estado.papel = 'admin';
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    const ausentes = [
      'Salvar alterações',
      'Salvar rascunho',
      'Verificar pendências para conferência',
      'Conferir DOF provisória',
      'Emitir agora',
      'Salvar e encaminhar',
      'Encaminhar',
      'Retirar encaminhamento',
      'Devolver rascunho',
      'Conferir',
    ];
    const desabilitados = ['Confirmar ajuste do início', 'Adicionar bloco'];
    const contar = async () => {
      for (const rotulo of ausentes) {
        expect(
          await pagina.getByRole('button', { name: rotulo, exact: true, includeHidden: true }).count(),
          rotulo,
        ).toBe(0);
      }
      expect(await pagina.getByRole('radio', { includeHidden: true }).count()).toBe(0);
      for (const rotulo of desabilitados) {
        for (const botao of await pagina
          .getByRole('button', { name: rotulo, exact: true, includeHidden: true })
          .all()) {
          expect(await botao.isDisabled(), rotulo).toBe(true);
        }
      }
    };
    await contar();
    expect(await pagina.getByLabel('Faltas em 1980').isDisabled()).toBe(true);
    await selecionarAba(pagina, 'Texto e processo');
    expect(await pagina.getByLabel('Número do processo').isDisabled()).toBe(true);
    await selecionarAba(pagina, 'Concluir');
    await pagina
      .getByText('Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.')
      .waitFor();
    // Encaminhada a um coordenador: o admin continua só lendo, sem devolver.
    semearRascunho(estado, usuarioId, {
      encaminhamento: {
        destinatarioId: coordenadorId,
        destinatarioNome: 'Coordenador Ficticio',
        destinatarioDisponivel: true,
        encaminhadoEm: new Date().toISOString(),
      },
    });
    await pagina.reload();
    // Fatia 11: a encaminhada abre ao admin na revisão, só para leitura.
    await pagina.getByRole('heading', { name: 'DOF — Pessoa Ficticia', level: 2 }).waitFor();
    await pagina
      .getByText('Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.')
      .waitFor();
    await contar();
    // Conferida: o admin vê a prévia, sem "Emitir DOF" nem "Devolver ao autor"; a lista não oferece a fila.
    semearRascunho(estado, usuarioId);
    estado.conferido = {
      conferidoEm: new Date().toISOString(),
      conferidoPorNome: 'Analista Ficticio',
      revisaoFonte: estado.revisaoFonte,
    };
    await pagina.reload();
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
    expect(await pagina.getByRole('button', { name: /^Revisar e emitir/ }).count()).toBe(0);
    expect(await pagina.getByRole('checkbox', { name: /^Selecionar/ }).count()).toBe(0);
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina
      .frameLocator('iframe[title="Prévia da DOF"]')
      .getByText(/PRÉVIA PROVISÓRIA/)
      .waitFor();
    for (const rotulo of ['Emitir DOF', 'Devolver ao autor', 'Emitir e abrir a próxima']) {
      expect(await pagina.getByRole('button', { name: rotulo, exact: true }).count(), rotulo).toBe(0);
    }
    expect(estado.escritas).toBe(0);
  });

  it('o analista vê Conferir e "Emitir agora" no próprio documento (matriz da fatia 3) e não no de outro autor', async () => {
    semearRascunho(estado, usuarioId);
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Concluir');
    const opcoes = pagina.getByRole('radio');
    await opcoes.first().waitFor();
    expect(await opcoes.evaluateAll((itens) => itens.map((item) => item.closest('label')?.textContent ?? ''))).toEqual([
      'Enviar para conferência',
      'Emitir agora',
      'Conferir eu mesmo, sem emitir',
    ]);
    expect(await pagina.getByText(/não autoriza emissão/).count()).toBe(0);
    // Outro analista: como na API, a lista não lhe oferece o rascunho de outro autor.
    estado.outroAnalista = true;
    await pagina.reload();
    await menu(pagina, 'DOFs').click();
    await pagina.locator('.paginacao-documentos').waitFor({ state: 'attached' });
    expect(await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).count()).toBe(0);
    // Coordenador que não é autor nem destinatário: abre e edita o rascunho compartilhado, mas não confere nem emite.
    estado.outroAnalista = false;
    estado.papel = 'coordenador';
    await pagina.reload();
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Concluir');
    await pagina.getByRole('radio', { name: 'Enviar para conferência' }).waitFor();
    expect(await pagina.getByRole('radio').count()).toBe(1);
    for (const rotulo of ['Verificar pendências para conferência', 'Conferir DOF provisória', 'Emitir agora']) {
      expect(await pagina.getByRole('button', { name: rotulo, exact: true, includeHidden: true }).count(), rotulo).toBe(
        0,
      );
    }
    expect(await pagina.getByLabel('Faltas em 1980').isEnabled()).toBe(true);
  });

  // Fatia 4 (T078; FR-018, FR-033; auditoria seção 6): textos do glossário nas listas e telas de DOF.
  it('mostra o selo da situação no feminino, sem coluna que repete a aba, e a legenda das siglas da tabela anual', async () => {
    estado.papel = 'analista';
    semearRascunho(estado, usuarioId);
    await pagina.goto(endereco);
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
    const abas = pagina.getByRole('navigation', { name: 'Situações de DOFs' }).getByRole('button');
    expect((await abas.allTextContents()).map((texto) => texto.replace(/\s*\d+$/, ''))).toEqual([
      'Rascunhos',
      'Encaminhadas',
      'Devolvidas',
      'Conferidas',
    ]);
    // A coluna "Situação" repetiria o nome da aba; a situação vem num selo único, no feminino.
    expect(await pagina.locator('thead th').allTextContents()).toEqual([
      'Servidor',
      'Matrícula',
      'Autor',
      'Atualizado ↓',
    ]);
    expect(await pagina.locator('.selo-situacao').innerText()).toBe('Rascunho — prévia sem validade');
    for (const [aba, selo] of [
      ['Encaminhadas', 'Encaminhada — para conferir'],
      ['Devolvidas', 'Devolvida — para ajustes'],
      ['Conferidas', 'Conferida — aguardando emissão'],
    ] as const) {
      await abas.filter({ hasText: new RegExp(`^${aba}`) }).click();
      await expect.poll(() => pagina.locator('.selo-situacao').innerText()).toBe(selo);
    }
    await pagina.getByRole('button', { name: /^Rascunhos/ }).click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByRole('tablist', { name: 'Etapas da DOF', exact: true }).waitFor();
    await selecionarAba(pagina, 'Lançamentos');
    const legenda = pagina.getByRole('region', { name: 'Legenda das siglas' }).filter({ visible: true }).first();
    await legenda.waitFor();
    const textoLegenda = await legenda.innerText();
    for (const trecho of [
      'T/S',
      'Licença para tratamento de saúde',
      'P/F',
      'Licença por doença em pessoa da família',
      'I/P',
      'Licença para interesse particular',
      'PB',
      'Incorporação de tempo público',
      'PV',
      'Incorporação de tempo privado',
      'Licença-prêmio',
      'Incorporação de licença-prêmio',
    ])
      expect(textoLegenda).toContain(trecho);
  });
});
