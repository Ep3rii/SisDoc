// Fatias 11 e 12 (T165, T169): a fila de emissão das DTCs conferidas, uma autorização por documento, e os gestos da
// etapa Revisar só ao autor, com o diálogo único. Toda a massa é fictícia.
import { ROTULOS_DTC } from '@sisdoc/contratos';
import type { Browser } from 'playwright';
import { beforeAll, describe, expect, it } from 'vitest';
import { simularApiFilaEmissao } from './apoio/api-dtc-ficha-fila';
import { etapa, gravacoesDe, novoEstado, simularApiDtc } from './apoio/api-dtc-simulada';
import { conteudoSintetico, documentoId, documentoSintetico, matricula, nome } from './apoio/dtc-sintetica';
import { usarPreviaWeb } from './apoio/previa-web';

describe('DTC em tela única por etapas (fatia 12)', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  beforeAll(() => {
    ({ navegador, endereco } = previa);
  });

  // Fatia 11 (T165, T169): o bloco "Emitir em lote" virou a fila de emissão (#/dtcs/lote), uma autorização por documento.
  it('emite DTCs na fila somente com fonte validada e autorização individual, preservando a chave no retry', async () => {
    const pagina = await navegador.newPage();
    const erros: string[] = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    const chamadas = await simularApiFilaEmissao(pagina, erros);

    try {
      await pagina.goto(endereco);
      await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
      await pagina.getByRole('button', { name: /^Conferidas/ }).click();
      await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (3)', exact: true }).check();
      await pagina.getByRole('button', { name: 'Revisar e emitir selecionadas (3)', exact: true }).click();
      await pagina.getByRole('heading', { name: 'Emissão em fila', exact: true }).waitFor();
      const autorizar = pagina.getByRole('button', { name: 'Revisei e autorizo: emitir', exact: true });
      await pagina.getByRole('heading', { name: 'DTC IPAM — Pessoa DTC fictícia 1', exact: true }).waitFor();
      await pagina.locator('.fila-emissao iframe').waitFor();
      await autorizar.click();
      await pagina.getByRole('heading', { name: 'DTC IPAM — Pessoa DTC fictícia 2', exact: true }).waitFor();
      await pagina.locator('.fila-emissao iframe').waitFor();
      await autorizar.click();
      await pagina.getByRole('alert').getByText('Não foi possível confirmar a emissão.', { exact: false }).waitFor();
      await autorizar.click();
      await pagina.getByRole('heading', { name: 'DTC IPAM — Pessoa DTC fictícia 3', exact: true }).waitFor();
      await expect
        .poll(
          async () => {
            const descricao = await autorizar.getAttribute('aria-describedby');
            return descricao ? pagina.locator(`[id="${descricao}"]`).innerText() : null;
          },
          { timeout: 10000 },
        )
        .toBe('Dados mudaram: devolver.');
      expect(await autorizar.isDisabled()).toBe(true);
      await pagina.getByRole('button', { name: 'Pular', exact: true }).click();
      const resumo = pagina.getByRole('region', { name: 'Resumo da fila', exact: true });
      await resumo.getByText('Emitidas: 1 · Puladas: 1 · Devolvidas: 0 · Não emitidas: 1', { exact: true }).waitFor();
      expect(await resumo.innerText()).toContain('Emissão indisponível: modelo aguardando aprovação');
      expect(await pagina.locator('main').innerText()).not.toMatch(/npm run|template/);
      expect(nativos).toEqual([]);
      expect(chamadas).toHaveLength(3);
      expect(chamadas.map((chamada) => chamada.corpo)).toEqual(
        Array.from({ length: 3 }, () => ({ revisao: 1, provaFonte: 'b'.repeat(64) })),
      );
      expect(chamadas.every((chamada) => /^[A-Za-z0-9._:-]{16,200}$/.test(chamada.chave))).toBe(true);
      expect(chamadas[1].id).toBe(chamadas[2].id);
      expect(chamadas[1].chave).toBe(chamadas[2].chave);
      expect(chamadas[0].chave).not.toBe(chamadas[1].chave);
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
  it('na etapa Revisar, Conferir e "Emitir agora" só ao autor, pela matriz e pelas flags, com o diálogo único', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))]);
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    await simularApiDtc(pagina, estado);
    const abrir = async () => {
      await pagina.goto(`${endereco}#/dtcs/rascunhos`);
      await pagina.reload();
      await pagina.getByRole('button', { name: `Abrir DTC_IPAM de ${nome}` }).click();
      await pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} — ${nome}`, exact: true }).waitFor();
      await etapa(pagina, '3. Revisar').click();
      await pagina.getByRole('heading', { name: '3. Revisar', exact: true }).waitFor();
    };
    try {
      // Analista autor: confere, emite (matriz da fatia 3) e envia para conferência.
      await abrir();
      // "Enviar para conferência" depende da leitura assíncrona dos coordenadores: espera cada botão antes de contar.
      for (const rotulo of ['Conferir', 'Emitir agora', 'Enviar para conferência']) {
        const botao = pagina.getByRole('button', { name: rotulo, exact: true });
        await botao.first().waitFor();
        expect(await botao.count(), rotulo).toBe(1);
      }
      // Analista que não é o autor: edita o rascunho compartilhado, mas não confere, não emite nem encaminha.
      estado.autor = false;
      await abrir();
      expect(await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).count()).toBe(1);
      const gestos = async () =>
        Object.fromEntries(
          await Promise.all(
            ['Conferir', 'Emitir agora', 'Enviar para conferência', 'Salvar e conferir', 'Salvar e encaminhar'].map(
              async (rotulo) => [rotulo, await pagina.getByRole('button', { name: rotulo, exact: true }).count()],
            ),
          ),
        );
      const nenhum = {
        Conferir: 0,
        'Emitir agora': 0,
        'Enviar para conferência': 0,
        'Salvar e conferir': 0,
        'Salvar e encaminhar': 0,
      };
      expect(await gestos()).toEqual(nenhum);
      // Depois de salvar uma alteração no rascunho compartilhado, a autoria continua a da lista: os gestos não aparecem.
      const salvarAlteracao = async (motivo: string) => {
        await etapa(pagina, '1. Dados').click();
        await pagina
          .getByLabel('Nome completo', { exact: true })
          .fill(`Nome ajustado por quem não é o autor ${motivo}`);
        await pagina.getByLabel('Motivo da alteração').fill(motivo);
        await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
        await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
        await etapa(pagina, '3. Revisar').click();
        await pagina.getByRole('heading', { name: '3. Revisar', exact: true }).waitFor();
      };
      await salvarAlteracao('Ajuste fictício 1');
      expect(await gestos()).toEqual(nenhum);
      // Endereço direto (F5 ou link colado): as flags vêm da lista consultada; sem gestos para quem não é o autor.
      await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=revisar`);
      await pagina.reload();
      await pagina.getByRole('heading', { name: '3. Revisar', exact: true }).waitFor();
      await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).waitFor();
      expect(await gestos()).toEqual(nenhum);
      await salvarAlteracao('Ajuste fictício 2');
      expect(await gestos()).toEqual(nenhum);
      // Coordenador que não é o autor: confere (regra de linha), mas não emite nem encaminha, nem depois de salvar.
      estado.documentos = [documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'), estado.documentos[0].revisao)];
      estado.papel = 'coordenador';
      await abrir();
      expect(await gestos()).toEqual({ ...nenhum, Conferir: 1 });
      await salvarAlteracao('Ajuste fictício 3');
      expect(await gestos()).toEqual({ ...nenhum, Conferir: 1 });
      expect(gravacoesDe(estado)).toEqual([
        `PATCH dtc/${documentoId}`,
        `PATCH dtc/${documentoId}`,
        `PATCH dtc/${documentoId}`,
      ]);
      estado.gravacoes = [];
      estado.documentos = [documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))];
      // Coordenador no próprio rascunho: "Emitir agora" pede a marcação e confirma no diálogo único, com o resumo.
      estado.papel = 'coordenador';
      estado.autor = true;
      await abrir();
      const emitirAgora = pagina.getByRole('button', { name: 'Emitir agora', exact: true });
      expect(await emitirAgora.isDisabled()).toBe(true);
      const descricao = await emitirAgora.getAttribute('aria-describedby');
      expect(await pagina.locator(`[id="${descricao}"]`).innerText()).toContain('Conferi a prévia com os documentos');
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      await emitirAgora.click();
      const dialogo = pagina.getByRole('dialog', { name: 'Emitir agora' });
      await dialogo.waitFor();
      const resumo = await dialogo.innerText();
      for (const trecho of [ROTULOS_DTC.DTC_IPAM, nome, matricula, 'vínculo 1', 'Rascunho'])
        expect(resumo).toContain(trecho);
      // O foco inicial nunca fica na ação irreversível (FR-031/FR-034).
      expect(
        await dialogo
          .getByRole('button', { name: 'Cancelar', exact: true })
          .evaluate((botao) => botao === document.activeElement),
      ).toBe(true);
      await pagina.keyboard.press('Escape');
      await expect.poll(() => dialogo.count()).toBe(0);
      expect(estado.gravacoes).toEqual([]);
      expect(await emitirAgora.evaluate((botao) => botao === document.activeElement)).toBe(true);
      await emitirAgora.click();
      await dialogo.getByRole('button', { name: 'Emitir agora', exact: true }).click();
      await pagina.getByText('Emitida sem conferência', { exact: true }).waitFor();
      const tituloEmitida = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} emitida`, exact: true });
      await expect.poll(() => tituloEmitida.evaluate((titulo) => titulo === document.activeElement)).toBe(true);
      // Sem alteração local: nenhuma gravação antes da emissão; uma só confirmação.
      expect(gravacoesDe(estado)).toEqual([`POST dtc/${documentoId}/emitir`]);
      expect(estado.gravacoes[0].corpo).toEqual({ revisao: 1, provaFonte: 'b'.repeat(64), revisaoConfirmada: true });
      expect(nativos).toEqual([]);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
});
