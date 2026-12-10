// Fatia 12 (T172; US4 cena 3): a DTC criada pela ficha e concluída na etapa Revisar com uma gravação e uma
// confirmação; o envio para conferência e a etapa Dados durante a gravação. Toda a massa é fictícia.
import { ROTULOS_DTC } from '@sisdoc/contratos';
import type { Browser } from 'playwright';
import { beforeAll, describe, expect, it } from 'vitest';
import { etapa, gravacoesDe, hash, novoEstado, simularApiDtc } from './apoio/api-dtc-simulada';
import {
  AVISO_TIPO,
  conteudoSintetico,
  coordenadorId,
  documentoId,
  documentoSintetico,
  nome,
  novoId,
  pessoaId,
  TIPOS,
  vinculoId,
} from './apoio/dtc-sintetica';
import { concluirNaRevisao, conferirAvisoNaTela, preencherEtapaPropria } from './apoio/etapas-dtc-tela';
import { usarPreviaWeb } from './apoio/previa-web';

describe('DTC em tela única por etapas (fatia 12)', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  beforeAll(() => {
    ({ navegador, endereco } = previa);
  });

  it.each(TIPOS)(
    'cria a %s pela ficha e conclui na etapa Revisar com uma gravação, sem motivo, e uma confirmação (US4 cena 3)',
    async (tipo) => {
      const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
      const estado = novoEstado();
      const nativos: string[] = [];
      pagina.on('dialog', (dialogo) => {
        nativos.push(dialogo.message());
        void dialogo.dismiss();
      });
      await simularApiDtc(pagina, estado);
      try {
        await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
        await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
        await pagina.getByRole('button', { name: `Nova ${ROTULOS_DTC[tipo]}`, exact: true }).click();
        await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} — ${nome}`, exact: true }).waitFor();
        // Aviso do tipo uma vez na tela (FR-022), em qualquer etapa.
        const aviso = AVISO_TIPO[tipo];
        const contar = async (texto: string) => (await pagina.locator('main').innerText()).split(texto).length - 1;
        await conferirAvisoNaTela(contar, aviso);
        await pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }).click();
        await pagina.getByLabel('Início do 1º período', { exact: true }).fill('2021-01-01');
        await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2021-12-31');
        await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('3');
        if (tipo === 'DTC_INSS')
          await pagina.getByLabel('Cargo/função do 1º período', { exact: true }).fill('Cargo fictício');
        if (aviso) expect(await contar(aviso)).toBe(1);
        await preencherEtapaPropria(pagina, tipo);
        await pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }).click();
        if (aviso) expect(await contar(aviso)).toBe(1);
        // Primeiro salvamento: sem motivo (D4). A gravação de uma DTC nova exige a conferência da prévia.
        expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
        const conferi = pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true });
        await conferi.waitFor();
        await pagina.locator('.painel-previa iframe').waitFor();
        const resposta = await concluirNaRevisao(pagina, tipo, estado, conferi);
        // Uma gravação (POST /dtc, sem motivo) e o gesto final.
        expect(gravacoesDe(estado)).toEqual(['POST dtc', resposta]);
        const criacao = estado.gravacoes[0].corpo;
        expect(criacao).toMatchObject({ tipo, pessoaId, vinculoId, confirmacaoDados: true });
        expect(criacao).not.toHaveProperty('motivo');
        expect((criacao.periodos as Array<{ inicio: string; anos: Array<{ faltas: number }> }>)[0]).toMatchObject({
          inicio: '2021-01-01',
          anos: [{ faltas: 3 }],
        });
        if (tipo === 'DTC_COMISSIONADO') {
          // Depois do primeiro salvamento, o endereço é o do documento, na etapa aberta.
          expect(hash(pagina)).toBe(`#/dtcs/${novoId}?etapa=revisar`);
        }
        expect(nativos).toEqual([]);
        expect(estado.erros).toEqual([]);
      } finally {
        await pagina.close({ runBeforeUnload: false });
      }
    },
  );
  it('o autor envia a DTC salva para conferência e retira o encaminhamento, com o motivo no diálogo (fatia 3)', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_COMISSIONADO', conteudoSintetico('DTC_COMISSIONADO'))]);
    await simularApiDtc(pagina, estado);
    const titulo = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_COMISSIONADO} — ${nome}`, exact: true });
    try {
      await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=revisar`);
      await titulo.waitFor();
      await expect.poll(() => etapa(pagina, '4. Revisar').getAttribute('aria-selected')).toBe('true');
      const enviar = pagina.getByRole('button', { name: 'Enviar para conferência', exact: true });
      await pagina.getByLabel('Coordenador destinatário').waitFor();
      await pagina.locator('.painel-previa iframe').waitFor();
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      expect(await enviar.isDisabled()).toBe(true);
      await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
      await enviar.click();
      await pagina.getByText('DTC encaminhada a Coordenadora Fictícia para conferência.', { exact: false }).waitFor();
      // O botão some com o encaminhamento: o foco vai ao título da seção que o substitui, não ao <body>.
      const focado = () => pagina.evaluate(() => document.activeElement?.textContent ?? '');
      await expect.poll(focado).toBe('Encaminhada para conferência');
      expect(gravacoesDe(estado)).toEqual([`POST dtc/${documentoId}/encaminhar`]);
      expect(estado.gravacoes[0].corpo).toEqual({ revisao: 1, destinatarioId: coordenadorId });
      // Encaminhada: o autor não edita, não confere nem emite; só retira o encaminhamento, com o motivo no diálogo.
      for (const rotulo of ['Salvar alterações', 'Conferir', 'Emitir agora', 'Enviar para conferência']) {
        expect(await pagina.getByRole('button', { name: rotulo, exact: true }).count(), rotulo).toBe(0);
      }
      await pagina.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).click();
      const dialogo = pagina.getByRole('dialog', { name: 'Retirar encaminhamento' });
      await dialogo.getByLabel('Motivo da retirada').fill('Ajuste fictício no cargo');
      await dialogo.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).click();
      await pagina.getByRole('button', { name: 'Enviar para conferência', exact: true }).waitFor();
      await expect.poll(focado).toBe('4. Revisar');
      expect(estado.gravacoes.at(-1)).toMatchObject({
        caminho: `dtc/${documentoId}/recolher`,
        corpo: { revisao: 2, motivo: 'Ajuste fictício no cargo' },
      });
      // Na aba Encaminhadas, a DTC encaminhada abre ao autor no assistente, com a retirada.
      estado.documentos = [
        documentoSintetico('DTC_COMISSIONADO', conteudoSintetico('DTC_COMISSIONADO'), 4, {
          destinatarioId: coordenadorId,
          destinatarioNome: 'Coordenadora Fictícia',
          destinatarioDisponivel: true,
          encaminhadoEm: '2026-10-31T13:00:00.000Z',
        }),
      ];
      await pagina.goto(`${endereco}#/dtcs/encaminhadas`);
      await pagina.reload();
      await pagina.getByRole('button', { name: `Abrir DTC_COMISSIONADO de ${nome}` }).click();
      await titulo.waitFor();
      await etapa(pagina, '4. Revisar').click();
      await pagina.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).waitFor();
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
  it('"Enviar para conferência" exige o coordenador mesmo com a prévia conferida', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))]);
    await simularApiDtc(pagina, estado);
    try {
      await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=revisar`);
      await pagina.getByLabel('Coordenador destinatário').waitFor();
      await pagina.locator('.painel-previa iframe').waitFor();
      const enviar = pagina.getByRole('button', { name: 'Enviar para conferência', exact: true });
      // Marcada a prévia e sem coordenador: o botão continua bloqueado, com o motivo ao lado.
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      expect(await enviar.isDisabled()).toBe(true);
      const descricao = await enviar.getAttribute('aria-describedby');
      expect(await pagina.locator(`[id="${descricao}"]`).innerText()).toBe('Escolha o coordenador que vai conferir.');
      await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
      await expect.poll(() => enviar.isDisabled()).toBe(false);
      expect(estado.gravacoes).toEqual([]);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('a etapa Dados mantém os campos durante a gravação e, depois de encaminhar, mostra os ajustes gravados', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_COMISSIONADO', conteudoSintetico('DTC_COMISSIONADO'))]);
    await simularApiDtc(pagina, estado);
    let liberar: () => void = () => {};
    let segurar = false;
    await pagina.route(/\/api\/v1\/dtc\/[0-9a-f-]{36}$/, async (rota) => {
      if (rota.request().method() === 'PATCH' && segurar)
        await new Promise<void>((resolve) => {
          liberar = resolve;
        });
      return rota.fallback();
    });
    try {
      await pagina.goto(`${endereco}#/dtcs/${documentoId}`);
      const campo = pagina.getByLabel('Nome completo', { exact: true });
      await campo.fill('Nome ajustado antes do encaminhamento');
      await pagina.getByLabel('Motivo da alteração').fill('Motivo fictício');
      segurar = true;
      await campo.focus();
      await pagina.keyboard.press('Control+s');
      await pagina.getByRole('button', { name: 'Salvando...', exact: true }).waitFor();
      // Durante a gravação, o formulário fica (bloqueado), sem trocar pela lista somente leitura.
      expect(await campo.count()).toBe(1);
      expect(await pagina.locator('[role="tabpanel"]:not([hidden]) dl.dados-servidor').count()).toBe(0);
      segurar = false;
      liberar();
      await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
      expect(await campo.count()).toBe(1);
      // Encaminhar com um novo ajuste: a etapa Dados, agora só leitura, mostra o nome gravado, como a prévia.
      await campo.fill('Nome ajustado e encaminhado');
      await pagina.getByLabel('Motivo da alteração').fill('Outro motivo fictício');
      await etapa(pagina, '4. Revisar').click();
      await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      await pagina.getByRole('button', { name: 'Salvar e encaminhar', exact: true }).click();
      await pagina.getByText('DTC encaminhada a Coordenadora Fictícia para conferência.', { exact: false }).waitFor();
      await etapa(pagina, '1. Dados').click();
      const dados = pagina.locator('[role="tabpanel"]:not([hidden]) dl.dados-servidor');
      await dados.waitFor();
      expect(await dados.innerText()).toContain('Nome ajustado e encaminhado');
      expect(await pagina.getByText('Carregando dados do servidor', { exact: false }).count()).toBe(0);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
});
