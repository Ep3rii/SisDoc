// Interface de rascunhos com API sintética: enviar para conferência, retirar, devolver e conferir.

import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { motivoDe } from './apoio/acessibilidade.js';
import {
  abrirRascunho,
  calcularTabela,
  clicarAbaEncaminhadas,
  iniciarCalculo,
  menu,
  selecionarAba,
} from './apoio/rascunhos-navegacao.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { coordenadorId, documentoId, semearRascunho, type Simulacao, usuarioId } from './apoio/rascunhos-dados.js';
import { prepararRascunhos } from './apoio/rascunhos-simulacao.js';

describe('interface de rascunhos com API sintética', () => {
  const previa = usarPreviaWeb();
  const tela = prepararRascunhos(previa);
  let endereco: string;
  let pagina: Page;
  let estado: Simulacao;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, estado } = tela));

  it('"Enviar para conferência" grava e encaminha num gesto; a falha da 2ª chamada é dita; o autor retira com motivo', async () => {
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    await pagina.getByLabel('Motivo da alteração').fill('Processo informado antes de encaminhar');
    await selecionarAba(pagina, 'Concluir');
    expect(await pagina.getByRole('radio', { name: 'Enviar para conferência' }).isChecked()).toBe(true);
    const encaminhar = pagina.getByRole('button', { name: 'Salvar e encaminhar', exact: true });
    await pagina.getByLabel('Coordenador destinatário').waitFor();
    expect(await encaminhar.isDisabled()).toBe(true);
    expect(await motivoDe(encaminhar)).toBe('Escolha o coordenador que vai conferir.');
    await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
    expect(await motivoDe(encaminhar)).toBe('Marque "Revisei a prévia" para concluir.');
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    // A gravação acontece; o encaminhamento falha: a tela diz o que ficou feito e o que falta (§4).
    await pagina.route(`**/api/v1/documentos/${documentoId}/encaminhar`, (rota) => rota.abort('failed'), { times: 1 });
    await encaminhar.click();
    await pagina
      .getByRole('alert')
      .getByText(/^Rascunho salvo; o encaminhamento não foi feito: /)
      .waitFor();
    expect(estado.rascunho).toMatchObject({ revisao: 2, processo: '1234/5678', encaminhamento: null });
    expect(estado.gravacoes).toHaveLength(1);
    // Já salvo: o botão passa a "Encaminhar", sem gravar de novo.
    await pagina.getByRole('button', { name: 'Encaminhar', exact: true }).click();
    await pagina.getByText('DOF encaminhada a Coordenador Ficticio para conferência.', { exact: false }).waitFor();
    expect(estado.rascunho?.encaminhamento?.destinatarioId).toBe(coordenadorId);
    expect(estado.gravacoes).toHaveLength(1);
    // Encaminhada: edição indisponível, com o caminho para retirar.
    await pagina.getByText('Encaminhada a', { exact: false }).first().waitFor();
    expect(await pagina.getByLabel('Faltas em 1980').isDisabled()).toBe(true);
    expect(await pagina.getByLabel('Número do processo').isDisabled()).toBe(true);
    expect(await pagina.getByRole('button', { name: 'Adicionar bloco', includeHidden: true }).isDisabled()).toBe(true);
    expect(await pagina.getByRole('button', { name: /^Salvar/, includeHidden: true }).count()).toBe(0);

    // O coordenador destinatário abre a encaminhada na revisão (fatia 11), sem retirar; confere pela verificação
    // vinculada à prévia, que roda ao abrir.
    estado.papel = 'coordenador';
    await pagina.reload();
    await menu(pagina, 'DOFs').click();
    await clicarAbaEncaminhadas(pagina);
    await pagina.getByText('Analista Ficticio', { exact: true }).waitFor();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    const decisao = pagina.getByRole('complementary', { name: 'Decisão', exact: true });
    await decisao.getByText('Encaminhada a Coordenador Ficticio em', { exact: false }).waitFor();
    expect(await pagina.getByRole('button', { name: 'Retirar encaminhamento' }).count()).toBe(0);
    expect(await pagina.getByLabel('Faltas em 1980').count()).toBe(0);
    await expect.poll(() => estado.previas, { timeout: 10000 }).toBeGreaterThan(0);
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await expect
      .poll(() => decisao.getByRole('button', { name: 'Conferir', exact: true }).isEnabled(), { timeout: 10000 })
      .toBe(true);

    // O autor retira o encaminhamento enquanto o coordenador não agir: diálogo único com motivo.
    estado.papel = 'analista';
    await pagina.reload();
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Concluir');
    await pagina.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).click();
    const dialogo = pagina.getByRole('dialog', { name: 'Retirar encaminhamento' });
    await dialogo.getByLabel('Motivo da retirada').fill('Correção fictícia necessária');
    estado.falhaRede = true;
    await dialogo.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).click();
    await pagina
      .getByRole('alert')
      .getByText(/Não foi possível confirmar a operação/)
      .waitFor();
    expect(estado.rascunho?.encaminhamento).not.toBeNull();
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).click();
    await dialogo.getByLabel('Motivo da retirada').fill('Correção fictícia necessária');
    await dialogo.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).click();
    await pagina.getByText('Encaminhamento retirado na revisão 4.', { exact: false }).waitFor();
    expect(estado.rascunho?.encaminhamento).toBeNull();
    expect(await pagina.getByLabel('Faltas em 1980').isEnabled()).toBe(true);
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);
    expect(nativos).toEqual([]);
  });

  it('devolve rascunho com motivo e o apresenta somente ao autor sem interpretar HTML', async () => {
    semearRascunho(estado, usuarioId, { revisao: 1 });
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Concluir');
    await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await pagina.getByRole('button', { name: 'Encaminhar', exact: true }).click();
    await pagina.getByText('DOF encaminhada a Coordenador Ficticio', { exact: false }).waitFor();

    estado.papel = 'coordenador';
    await pagina.reload();
    await menu(pagina, 'DOFs').click();
    await clicarAbaEncaminhadas(pagina);
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    // Fatia 11: o destinatário abre a encaminhada na tela de revisão e devolve pelo diálogo, com o motivo.
    await pagina.getByRole('heading', { name: 'DOF — Pessoa Ficticia', level: 2 }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}/revisao`);
    expect(await pagina.getByRole('heading', { name: 'Última devolução para ajustes' }).count()).toBe(0);
    const motivo = 'Ajustar dado fictício <img src="x" onerror="alert(1)">';
    const devolverNoDialogo = async (preenchido: string) => {
      await pagina.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
      const dialogo = pagina.getByRole('dialog', { name: 'Devolver ao autor' });
      await dialogo.waitFor();
      // O motivo digitado numa tentativa que falhou volta preenchido: nada se perde.
      expect(await dialogo.getByLabel('Motivo da devolução').inputValue()).toBe(preenchido);
      if (!preenchido) await dialogo.getByLabel('Motivo da devolução').fill(motivo);
      await dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    };
    estado.conflito = true;
    await devolverNoDialogo('');
    await pagina
      .getByRole('alert')
      .getByText(/O rascunho foi alterado/)
      .waitFor();
    estado.conflito = false;
    estado.falhaRede = true;
    await devolverNoDialogo(motivo);
    await pagina
      .getByRole('alert')
      .getByText(/Não foi possível confirmar a devolução/)
      .waitFor();
    expect(estado.rascunho?.encaminhamento).not.toBeNull();
    estado.falhaRede = false;
    await devolverNoDialogo(motivo);
    await pagina.getByText('DOF devolvida ao autor para ajustes. Ela continua não conferida.').waitFor();
    await pagina.getByText('Nenhum documento nesta aba.').waitFor();
    expect(estado.rascunho).toMatchObject({ revisao: 3, status: 'rascunho', encaminhamento: null });
    expect(estado.devolucao?.motivo).toBe(motivo);

    estado.papel = 'analista';
    await pagina.reload();
    estado.falhaConsultaDevolucao = true;
    await abrirRascunho(pagina);
    await pagina.getByRole('alert').getByText('Falha sintética de devolução.').waitFor();
    estado.falhaConsultaDevolucao = false;
    await pagina.getByRole('button', { name: 'Tentar novamente', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Última devolução para ajustes' }).waitFor();
    expect(await pagina.getByRole('alert').count()).toBe(0);
    expect(await pagina.getByText(motivo, { exact: true }).count()).toBe(1);
    expect(await pagina.locator('img[src="x"]').count()).toBe(0);
    const armazenamentos = await pagina.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    expect(armazenamentos).not.toContain(motivo);
    expect(await pagina.getByLabel('Faltas em 1980').isEnabled()).toBe(true);
    estado.adiarConsultaDevolucao = true;
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByLabel('Número do processo').fill('4321/8765');
    await pagina.getByLabel('Motivo da alteração').fill('Ajuste fictício após devolução');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 4.', { exact: false }).waitFor();
    await expect.poll(() => estado.liberarConsultaDevolucao !== null, { timeout: 10000 }).toBe(true);
    expect(await pagina.getByText('Consultando devoluções...', { exact: true }).count()).toBe(1);
    expect(await pagina.getByText(motivo, { exact: true }).count()).toBe(0);
    estado.adiarConsultaDevolucao = false;
    estado.liberarConsultaDevolucao?.();
    await pagina.getByText(motivo, { exact: true }).waitFor();
  });

  it('confere a prévia revisada e devolve a DOF conferida ao autor', async () => {
    semearRascunho(estado, usuarioId, { revisao: 2 });
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Concluir');
    await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await pagina.getByRole('button', { name: 'Encaminhar', exact: true }).click();
    await pagina.getByText('DOF encaminhada a Coordenador Ficticio', { exact: false }).waitFor();

    estado.papel = 'coordenador';
    await pagina.reload();
    await menu(pagina, 'DOFs').click();
    await clicarAbaEncaminhadas(pagina);
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    // Fatia 11: a revisão sobrevive ao F5 (sem lista anterior na memória).
    const tituloRevisao = pagina.getByRole('heading', { name: 'DOF — Pessoa Ficticia', level: 2 });
    await tituloRevisao.waitFor();
    await pagina.reload();
    await tituloRevisao.waitFor();
    await expect.poll(() => estado.previas, { timeout: 10000 }).toBeGreaterThan(0);
    const conferir = pagina.getByRole('button', { name: 'Conferir', exact: true });
    await conferir.waitFor();
    expect(await conferir.isDisabled()).toBe(true);
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    await expect.poll(() => conferir.isEnabled(), { timeout: 10000 }).toBe(true);
    estado.falhaRede = true;
    await conferir.click();
    await pagina.getByRole('alert').getByText('Não foi possível confirmar a conferência.', { exact: false }).waitFor();
    expect(estado.conferido).toBeNull();
    estado.falhaRede = false;
    // A fonte mudou depois da prévia: o 409 recarrega o documento e a prévia, com a prova atual.
    estado.revisaoFonte += 1;
    const previas = estado.previas;
    await conferir.click();
    await pagina
      .getByRole('alert')
      .getByText(/A fonte ou as pendências mudaram/)
      .waitFor();
    expect(estado.conferido).toBeNull();
    await expect.poll(() => estado.previas, { timeout: 10000 }).toBeGreaterThan(previas);
    // Prévia nova (outra prova da fonte): a marcação da anterior não vale; "Conferir" só volta depois de revisar de novo.
    const revisei = pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true });
    await expect.poll(() => revisei.isChecked(), { timeout: 10000 }).toBe(false);
    expect(await conferir.isDisabled()).toBe(true);
    await revisei.check();
    await expect.poll(() => conferir.isEnabled(), { timeout: 10000 }).toBe(true);
    await conferir.click();
    await pagina.getByText('DOF conferida. Ela segue para emissão em Conferidas.', { exact: false }).waitFor();
    expect(estado.conferido).not.toBeNull();
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);

    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
    estado.revisaoFonte += 1;
    estado.falhaPreviaConferida = true;
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByRole('alert').getByText('Falha sintética de prévia.').waitFor();
    estado.falhaPreviaConferida = false;
    estado.revisaoPreviaInvalida = true;
    await pagina.getByRole('alert').getByText('Não foi possível carregar a prévia.').waitFor();
    await pagina.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
    // Revisão da prévia diferente da do item: um 409 local; a revisão relê o documento uma vez e mostra o erro.
    await pagina
      .locator('.estado-conteudo.erro')
      .getByText('O documento mudou desde que a lista foi carregada.', { exact: false })
      .waitFor();
    estado.revisaoPreviaInvalida = false;
    await pagina.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
    const quadroConferido = pagina.frameLocator('iframe[title="Prévia da DOF"]');
    await quadroConferido.getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    await pagina.getByText('A pessoa ou o vínculo mudou depois da conferência', { exact: false }).waitFor();
    await quadroConferido.getByText(/Mãe fictícia <img src=x>/).waitFor();
    expect(await quadroConferido.locator('img[src="x"]').count()).toBe(0);
    expect(await pagina.locator('iframe[title="Prévia da DOF"]').getAttribute('sandbox')).toBe('');
    expect(
      await quadroConferido.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'),
    ).toContain("default-src 'none'");
    await pagina.reload();
    await quadroConferido.getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    const trilha = pagina.getByRole('navigation', { name: 'Trilha', exact: true });
    // Fatia 11: depois do F5, a trilha não inventa a aba de origem (a revisão também abre rascunhos e encaminhadas).
    expect((await trilha.innerText()).replace(/\s+/g, ' ').trim()).toBe('DOFs › Revisão de DOF');
    expect(await trilha.locator('[aria-current="page"]').innerText()).toBe('Revisão de DOF');
    expect(await trilha.getByRole('button').allInnerTexts()).toEqual(['DOFs']);
    const dialogoDevolver = pagina.getByRole('dialog', { name: 'Devolver ao autor' });
    await pagina.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    await dialogoDevolver.getByLabel('Motivo da devolução').fill('Correção sintética <img src=x>');
    estado.falhaRede = true;
    await dialogoDevolver.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    await pagina.getByRole('alert').getByText('Não foi possível confirmar a devolução.', { exact: false }).waitFor();
    expect(estado.conferido).not.toBeNull();
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    await dialogoDevolver.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    await pagina.getByText('DOF devolvida ao autor como rascunho.', { exact: false }).waitFor();
    expect(estado.conferido).toBeNull();
    expect(estado.rascunho).toMatchObject({ status: 'rascunho', revisao: 5, encaminhamento: null });
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);
    estado.papel = 'analista';
    await pagina.reload();
    await abrirRascunho(pagina);
    await pagina.getByText('Correção sintética <img src=x>', { exact: true }).waitFor();
    expect(await pagina.locator('img[src="x"]').count()).toBe(0);
  });
});
