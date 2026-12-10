// Fatia 12: a edição concorrente da DTC (409 de revisão) é avisada como "alterada em outra aba", sem sobrescrever,
// e os demais 409 mostram a mensagem da API. Toda a massa é fictícia.
import { ROTULOS_DTC } from '@sisdoc/contratos';
import type { Browser, BrowserContext } from 'playwright';
import { beforeAll, describe, expect, it } from 'vitest';
import { etapa, gravacoesDe, hash, novoEstado, simularApiDtc } from './apoio/api-dtc-simulada';
import {
  conteudoSintetico,
  coordenadorId,
  documentoId,
  documentoSintetico,
  novoId,
  pessoaId,
  vinculoId,
} from './apoio/dtc-sintetica';
import { usarPreviaWeb } from './apoio/previa-web';

describe('DTC em tela única por etapas (fatia 12)', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  beforeAll(() => {
    ({ navegador, endereco } = previa);
  });

  it('DTC aberta em duas abas: a segunda gravação recebe 409, avisa e não sobrescreve a primeira', async () => {
    const contexto: BrowserContext = await navegador.newContext({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))]);
    const [aba1, aba2] = [await contexto.newPage(), await contexto.newPage()];
    try {
      for (const pagina of [aba1, aba2]) {
        await simularApiDtc(pagina, estado);
        await pagina.goto(`${endereco}#/dtcs/${documentoId}`);
        await pagina.getByLabel('Nome completo', { exact: true }).waitFor();
      }
      await aba1.getByLabel('Nome completo', { exact: true }).fill('Nome gravado na primeira aba');
      await aba1.getByLabel('Motivo da alteração').fill('Primeira aba fictícia');
      await aba1.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      await aba1.getByText('Tudo salvo', { exact: true }).waitFor();
      await aba2.getByLabel('Nome completo', { exact: true }).fill('Nome da segunda aba');
      await aba2.getByLabel('Motivo da alteração').fill('Segunda aba fictícia');
      await aba2.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      const alerta = aba2.getByRole('alert').filter({ hasText: 'alterada em outra aba' });
      await alerta.waitFor();
      // Nada sobrescrito: a gravação da primeira aba continua; a segunda tela mantém o que foi digitado, sem nova tentativa.
      expect(gravacoesDe(estado)).toEqual([`PATCH dtc/${documentoId}`, `PATCH dtc/${documentoId}`]);
      expect(estado.gravacoes.map((item) => item.corpo.revisao)).toEqual([1, 1]);
      expect(estado.documentos[0].revisao).toBe(2);
      expect(estado.documentos[0].nome).toBe('Nome gravado na primeira aba');
      expect(await aba2.getByLabel('Nome completo', { exact: true }).inputValue()).toBe('Nome da segunda aba');
      expect(await aba2.getByText('Alterações não salvas', { exact: true }).count()).toBe(1);
      // "Recarregar a DTC" descarta o que não foi salvo nesta aba e mostra a revisão atual.
      aba2.once('dialog', (dialogo) => void dialogo.accept());
      await alerta.getByRole('button', { name: 'Recarregar a DTC', exact: true }).click();
      await expect
        .poll(() => aba2.getByLabel('Nome completo', { exact: true }).inputValue())
        .toBe('Nome gravado na primeira aba');
      expect(await aba2.getByRole('alert').filter({ hasText: 'alterada em outra aba' }).count()).toBe(0);
      // O botão some com a recarga: o foco vai ao título da DTC, não ao <body>.
      await expect
        .poll(() => aba2.evaluate(() => document.activeElement?.textContent ?? ''))
        .toBe(`${ROTULOS_DTC.DTC_IPAM} — Nome gravado na primeira aba`);
      expect(estado.gravacoes).toHaveLength(2);
      expect(estado.erros).toEqual([]);
    } finally {
      await contexto.close();
    }
  });
  it('só a divergência de revisão vira "alterada em outra aba"; os demais 409 da gravação mostram a mensagem da API', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))]);
    await simularApiDtc(pagina, estado);
    const recusas: string[] = [];
    await pagina.route(/\/api\/v1\/dtc(\/[0-9a-f-]{36})?$/, async (rota) => {
      const metodo = rota.request().method();
      const recusa = recusas.shift();
      if ((metodo !== 'POST' && metodo !== 'PATCH') || !recusa) return rota.fallback();
      return rota.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: recusa }) });
    });
    const alertaConflito = pagina.getByRole('alert').filter({ hasText: 'alterada em outra aba' });
    const ocupada = 'A fonte está sendo atualizada. Aguarde e tente salvar novamente.';
    try {
      // DTC nova: o POST recusado porque a fonte está ocupada. A DTC ainda não existe; basta tentar de novo.
      await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
      await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }).click();
      await pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }).click();
      await pagina.getByLabel('Início do 1º período', { exact: true }).fill('2021-01-01');
      await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2021-12-31');
      await pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }).click();
      await pagina.locator('.painel-previa iframe').waitFor();
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      recusas.push(ocupada);
      await pagina.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
      await pagina.getByRole('alert').filter({ hasText: ocupada }).waitFor();
      expect(await alertaConflito.count()).toBe(0);
      expect(await pagina.getByRole('button', { name: 'Recarregar a DTC', exact: true }).count()).toBe(0);
      await pagina.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
      await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
      expect(gravacoesDe(estado)).toEqual(['POST dtc']);

      // DTC salva: regra antiga ("Crie uma cópia") e fonte ocupada não são edição concorrente; nada manda recarregar.
      await pagina.goto(`${endereco}#/dtcs/${documentoId}`);
      await pagina.reload();
      await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome com recusa fictícia');
      await pagina.getByLabel('Motivo da alteração').fill('Motivo fictício');
      for (const recusa of ['A versão de regra deste rascunho não é a vigente. Crie uma cópia.', ocupada]) {
        recusas.push(recusa);
        await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
        await pagina.getByRole('alert').filter({ hasText: recusa }).waitFor();
        expect(await alertaConflito.count()).toBe(0);
        expect(await pagina.getByRole('button', { name: 'Recarregar a DTC', exact: true }).count()).toBe(0);
        expect(await pagina.getByLabel('Nome completo', { exact: true }).inputValue()).toBe('Nome com recusa fictícia');
      }
      // A divergência de revisão continua avisada como edição concorrente, com "Recarregar a DTC".
      recusas.push('O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.');
      await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      await alertaConflito.waitFor();
      await alertaConflito.getByRole('button', { name: 'Recarregar a DTC', exact: true }).waitFor();
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('na DTC nova salva, a edição concorrente também oferece "Recarregar a DTC", que abre a revisão atual', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado();
    await simularApiDtc(pagina, estado);
    try {
      await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
      await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }).click();
      await pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }).click();
      await pagina.getByLabel('Início do 1º período', { exact: true }).fill('2021-01-01');
      await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2021-12-31');
      await pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }).click();
      await pagina.locator('.painel-previa iframe').waitFor();
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      await pagina.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
      await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
      expect(hash(pagina)).toBe(`#/dtcs/${novoId}?etapa=revisar`);
      // Outra aba grava antes: a revisão gravada passa a 2.
      estado.documentos = estado.documentos.map((item) =>
        documentoSintetico(
          item.tipo,
          { ...item.conteudo, ajustesCadastro: { nome: 'Nome gravado em outra aba' } },
          2,
          null,
          item.id,
        ),
      );
      await etapa(pagina, '2. Períodos').click();
      await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('4');
      await pagina.getByLabel('Motivo da alteração').fill('Motivo fictício');
      await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      const alerta = pagina.getByRole('alert').filter({ hasText: 'alterada em outra aba' });
      await alerta.waitFor();
      pagina.once('dialog', (dialogo) => void dialogo.accept());
      await alerta.getByRole('button', { name: 'Recarregar a DTC', exact: true }).click();
      const titulo = pagina.getByRole('heading', {
        name: `${ROTULOS_DTC.DTC_IPAM} — Nome gravado em outra aba`,
        exact: true,
      });
      await titulo.waitFor();
      await expect.poll(() => titulo.evaluate((elemento) => elemento === document.activeElement)).toBe(true);
      expect(await pagina.getByLabel('Faltas em 2021', { exact: true }).inputValue()).toBe('0');
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('o 409 de revisão nos gestos da etapa Revisar avisa a edição concorrente e não segue para a ação', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))]);
    await simularApiDtc(pagina, estado);
    const alerta = pagina.getByRole('alert').filter({ hasText: 'alterada em outra aba' });
    const conferi = pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true });
    /** Outra aba grava uma revisão nova, sem esta tela saber. */
    const outraAbaGrava = () => {
      estado.documentos = estado.documentos.map((item) =>
        documentoSintetico(item.tipo, item.conteudo, item.revisao + 1, null, item.id),
      );
    };
    const abrirRevisar = async () => {
      await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=revisar`);
      await pagina.reload();
      await pagina.getByRole('heading', { name: '3. Revisar', exact: true }).waitFor();
      await pagina.locator('.painel-previa iframe').waitFor();
    };
    try {
      // (1) Gesto com alteração e revisão vencida: a gravação recebe 409 e a conferência não é pedida.
      await abrirRevisar();
      outraAbaGrava();
      await etapa(pagina, '2. Períodos').click();
      await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('9');
      await pagina.getByLabel('Motivo da alteração').fill('Motivo fictício');
      await etapa(pagina, '3. Revisar').click();
      await conferi.check();
      await pagina.getByRole('button', { name: 'Salvar e conferir', exact: true }).click();
      await alerta.waitFor();
      await alerta.getByRole('button', { name: 'Recarregar a DTC', exact: true }).waitFor();
      expect(gravacoesDe(estado)).toEqual([`PATCH dtc/${documentoId}`]);

      // (2) Sem alteração nesta aba: a revisão mudou em outra aba antes de "Conferir" (verificação da prévia).
      estado.gravacoes = [];
      await abrirRevisar();
      outraAbaGrava();
      await conferi.check();
      await pagina.getByRole('button', { name: 'Conferir', exact: true }).click();
      await alerta.waitFor();
      await alerta.getByRole('button', { name: 'Recarregar a DTC', exact: true }).waitFor();
      expect(estado.gravacoes).toEqual([]);

      // (3) Sem alteração nesta aba: o encaminhamento recebe o 409 de revisão da API.
      await abrirRevisar();
      outraAbaGrava();
      await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
      await conferi.check();
      await pagina.getByRole('button', { name: 'Enviar para conferência', exact: true }).click();
      await alerta.waitFor();
      await alerta.getByRole('button', { name: 'Recarregar a DTC', exact: true }).waitFor();
      expect(gravacoesDe(estado)).toEqual([`POST dtc/${documentoId}/encaminhar`]);
      expect(estado.documentos[0].encaminhamento).toBeNull();
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
});
