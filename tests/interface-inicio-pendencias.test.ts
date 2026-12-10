// Fatia 8 (T131; US5 cenas 1 a 4; FR-003, FR-018, FR-023, FR-024; contracts/pendencias.md): Início com os cartões de
// pendências por perfil, contadores no menu, painel do admin e "Continuar de onde parei", com API inteiramente fictícia.
import { documentoId, pendenciasVisual } from './visual/fixtures';
import { beforeAll, describe, expect, it } from 'vitest';
import { menu, pendencias, prepararInicio, viewport } from './apoio/inicio-navegador.js';
import { usarPreviaWeb } from './apoio/previa-web.js';

const previa = usarPreviaWeb();
const { abrir } = prepararInicio(previa);
let endereco: string;
beforeAll(() => ({ endereco } = previa));

describe('Início por perfil', () => {
  it('atualiza as pendências ao entrar, ao focar a janela e no evento sisdoc:alteracao, sem polling', async () => {
    const { pagina, mock, contar } = await abrir('coordenador');
    try {
      await pagina.clock.install();
      await pagina.goto(`${endereco}#/inicio`);
      await pendencias(pagina).waitFor();
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(1);
      await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(2);
      await pagina.evaluate(() => window.dispatchEvent(new Event('sisdoc:alteracao')));
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(3);
      // Uma hora sem foco nem alteração: nenhuma consulta nova.
      await pagina.clock.fastForward(60 * 60 * 1000);
      await pagina.getByRole('heading', { name: 'Início', exact: true }).waitFor();
      expect(contar('pendencias')).toBe(3);
      // Voltar ao Início (entrar de novo) relê.
      await menu(pagina).getByRole('button', { name: 'DOFs', exact: true }).click();
      await pagina.waitForURL(/#\/dofs\/rascunhos$/);
      const antes = contar('pendencias');
      await menu(pagina).getByRole('button', { name: 'Início', exact: true }).click();
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(antes + 1);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('dá retorno ao "Tentar de novo" das pendências e avisa quando a releitura falha com números na tela (revisão, achado 2)', async () => {
    const { pagina, mock, contar } = await abrir('analista');
    let falhar = true;
    let portao: Promise<void> | null = null;
    let soltar = () => {};
    const segurar = () => {
      portao = new Promise<void>((resolve) => {
        soltar = () => {
          portao = null;
          resolve();
        };
      });
    };
    try {
      await pagina.route('**/api/v1/pendencias', async (rota) => {
        if (portao) await portao;
        if (pagina.isClosed()) return;
        if (falhar)
          return rota.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ detail: 'Falha fictícia das pendências.' }),
          });
        return rota.fallback();
      });
      await pagina.goto(`${endereco}#/inicio`);
      const regiao = pendencias(pagina);
      const erro = regiao.getByText('Não foi possível carregar as pendências.', { exact: false });
      const carregando = regiao.getByRole('status').filter({ hasText: 'Carregando as pendências...' });
      await erro.waitFor();
      // Com a API ainda em falha: o clique passa por "Carregando" e o erro volta depois da resposta.
      segurar();
      await regiao.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
      await carregando.waitFor();
      expect(await erro.count()).toBe(0);
      soltar();
      await erro.waitFor();
      expect(await carregando.count()).toBe(0);
      // Com a API de volta: "Carregando" e depois os cartões.
      falhar = false;
      segurar();
      await regiao.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
      await carregando.waitFor();
      soltar();
      await regiao.getByRole('heading', { name: 'Devolvidas a mim', exact: true }).waitFor();
      await menu(pagina).getByRole('button', { name: 'Devolvidas a mim: 2', exact: true }).waitFor();

      // Releitura (foco) que falha com números na tela: os cartões ficam, com o aviso de que podem estar desatualizados.
      falhar = true;
      const antes = contar('pendencias');
      await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
      const aviso = regiao.getByRole('status').filter({ hasText: 'Não foi possível atualizar as pendências' });
      await aviso.waitFor();
      expect(contar('pendencias')).toBe(antes + 1);
      expect(await aviso.innerText()).toContain('podem estar desatualizados');
      await regiao.getByRole('heading', { name: 'Devolvidas a mim', exact: true }).waitFor();
      falhar = false;
      await aviso.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
      await aviso.waitFor({ state: 'detached' });
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(antes + 2);
      await regiao.getByRole('heading', { name: 'Devolvidas a mim', exact: true }).waitFor();
      expect(await aviso.count()).toBe(0);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      soltar();
      await pagina.close();
      mock.liberar();
    }
  });

  it('não relê as pendências quando o foco só vai a um quadro da página (a prévia) e volta (revisão, achado 4)', async () => {
    const { pagina, mock, contar } = await abrir('analista');
    try {
      await pagina.goto(`${endereco}#/inicio`);
      await pendencias(pagina).getByRole('heading', { name: 'Devolvidas a mim', exact: true }).waitFor();
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(1);
      // Um quadro como o da prévia do documento (iframe sandbox com srcdoc).
      await pagina.evaluate(() => {
        const quadro = document.createElement('iframe');
        quadro.setAttribute('sandbox', '');
        quadro.title = 'Quadro fictício';
        quadro.srcdoc = '<p>Prévia fictícia para receber o foco.</p>';
        document.querySelector('.conteudo')?.prepend(quadro);
        const janela = window as unknown as { focosJanela: number };
        janela.focosJanela = 0;
        window.addEventListener('focus', () => {
          janela.focosJanela += 1;
        });
      });
      const quadro = pagina.locator('iframe[title="Quadro fictício"]').contentFrame();
      await quadro.getByText('Prévia fictícia', { exact: false }).waitFor();
      const campo = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      for (let vez = 0; vez < 3; vez += 1) {
        await quadro.getByText('Prévia fictícia', { exact: false }).click();
        await expect
          .poll(() => pagina.evaluate(() => document.activeElement instanceof HTMLIFrameElement), { timeout: 10000 })
          .toBe(true);
        await campo.click();
        await expect
          .poll(() => pagina.evaluate(() => (window as unknown as { focosJanela: number }).focosJanela), {
            timeout: 10000,
          })
          .toBe(vez + 1);
      }
      // A janela recebeu "focus" a cada volta do quadro, e nenhuma delas pediu as pendências de novo.
      expect(contar('pendencias')).toBe(1);
      // Voltar de fato à janela (blur fora de um quadro e depois focus) continua relendo.
      await pagina.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('focus'));
      });
      await expect.poll(() => contar('pendencias'), { timeout: 10000 }).toBe(2);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });

  it('cita no aviso do modelo só os tipos de DTC que o cartão conta (FR-018; revisão, achado 3)', async () => {
    const { pagina, mock } = await abrir('coordenador');
    try {
      const base = pendenciasVisual({ perfil: 'coordenador', estado: 'dados', viewport, zoom: 100 });
      await pagina.route('**/api/v1/pendencias', (rota) =>
        rota.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ...base,
            aguardandoMinhaConferencia: { DOF: 0, DTC: 2, unicoDocumentoId: null, tiposDtc: ['DTC_INSS', 'DTC_IPAM'] },
            prontasParaEmitir: { DOF: 0, DTC: 1, unicoDocumentoId: documentoId, tiposDtc: ['DTC_IPAM'] },
            modeloAprovado: { DOF: true, DTC_IPAM: true, DTC_COMISSIONADO: true, DTC_INSS: false },
          }),
        }),
      );
      await pagina.goto(`${endereco}#/inicio`);
      const regiao = pendencias(pagina);
      const cartao = (titulo: string) =>
        regiao.getByRole('listitem').filter({ has: pagina.getByRole('heading', { name: titulo, exact: true }) });
      await cartao('Prontas para emitir')
        .getByRole('button', { name: 'Prontas para emitir (1): abrir a DTC', exact: true })
        .waitFor();
      // Uma DTC IPAM pronta, com o modelo da DTC IPAM aprovado: sem aviso, mesmo com a DTC INSS sem aprovação.
      expect(await cartao('Prontas para emitir').innerText()).not.toContain('Emissão indisponível');
      // O cartão que tem DTC INSS cita só ela.
      const aguardando = await cartao('Aguardando minha conferência').innerText();
      expect(aguardando).toContain('Emissão indisponível: modelo aguardando aprovação (DTC INSS)');
      expect(aguardando).not.toContain('DTC IPAM');
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  });
});
