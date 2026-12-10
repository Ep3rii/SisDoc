// Campos de senha do login e da troca obrigatória: colar e soltar livres, copiar e recortar bloqueados, autocompletar
// correto. API fictícia.
import type { Browser, Page } from 'playwright';
import { beforeAll, describe, expect, it } from 'vitest';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { csrf } from './apoio/usuarios-simulados.js';

describe('campos de senha do acesso aceitam colar e informam o autocompletar correto', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  beforeAll(() => ({ navegador, endereco } = previa));

  /** Dispara colar, soltar, copiar e recortar no campo e devolve quais eventos a tela bloqueou. */
  async function bloqueios(pagina: Page, rotulo: string) {
    return pagina.getByLabel(rotulo, { exact: true }).evaluate((campo) =>
      Object.fromEntries(
        ['paste', 'drop', 'copy', 'cut'].map((tipo) => {
          const evento = new Event(tipo, { bubbles: true, cancelable: true });
          campo.dispatchEvent(evento);
          return [tipo, evento.defaultPrevented];
        }),
      ),
    );
  }

  for (const troca of [false, true]) {
    it(troca ? 'na troca obrigatória de senha' : 'no login', async () => {
      const pagina = await navegador.newPage({ viewport: { width: 1366, height: 900 } });
      const erros: string[] = [];
      pagina.on('pageerror', (erro) => erros.push(erro.message));
      await pagina.route('**/api/v1/**', async (rota) => {
        const url = new URL(rota.request().url());
        if (url.pathname === '/api/v1/auth/me' && !troca) {
          return rota.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"Sessão ausente"}' });
        }
        if (url.pathname === '/api/v1/auth/me') {
          return rota.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              usuario: {
                id: '22222222-2222-4222-8222-222222222222',
                matricula: 'FICTICIO-02',
                nome: 'Usuário fictício',
                papel: 'analista',
                trocaSenhaObrigatoria: true,
              },
              csrf,
            }),
          });
        }
        erros.push(`${rota.request().method()} ${url.pathname}`);
        return rota.fulfill({
          status: 404,
          contentType: 'application/json',
          body: '{"detail":"Rota fictícia ausente"}',
        });
      });
      try {
        await pagina.goto(endereco);
        const campos = troca
          ? ([
              ['Senha atual', 'current-password'],
              ['Nova senha', 'new-password'],
              ['Confirme a nova senha', 'new-password'],
            ] as const)
          : ([['Senha', 'current-password']] as const);
        await pagina.getByLabel(campos[0][0], { exact: true }).waitFor();
        for (const [rotulo, autocompletar] of campos) {
          expect(await pagina.getByLabel(rotulo, { exact: true }).getAttribute('autocomplete')).toBe(autocompletar);
          expect(await bloqueios(pagina, rotulo)).toEqual({ paste: false, drop: false, copy: true, cut: true });
        }
        expect(erros).toEqual([]);
      } finally {
        await pagina.close({ runBeforeUnload: false });
      }
    });
  }
});
