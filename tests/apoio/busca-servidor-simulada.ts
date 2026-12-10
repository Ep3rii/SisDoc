// API fictícia da busca de servidor e da ficha (interface-busca-servidor-*.test.ts): duas pessoas fictícias, a
// ficha da primeira e o estado que os testes leem e alteram (buscas, leituras da ficha e sessão expirada).
import type { Page } from 'playwright';
import { afterEach, beforeEach, expect } from 'vitest';
import { cpfSintetico } from './dados-sinteticos.js';
import { respostaDoInicio, rotaDoInicio } from './inicio-simulado';
import type { PreviaWeb } from './previa-web.js';
/** Aviso neutro de documento pedido pela ficha e não achado (DOCUMENTO_NAO_ACHADO no glossário da web). */
export const DOCUMENTO_NAO_ACHADO =
  'O documento pedido não está na primeira página desta aba ou não está mais disponível para esta sessão.';

export const csrf = 'a'.repeat(43);
export const pessoas = ['11111111-1111-4111-8111-111111111111', '99999999-9999-4999-8999-999999999999'];
export const cpf = cpfSintetico(920000011);
export const cpfPontuado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
/** A API devolve só o CPF mascarado na busca (D8). */
export const mascaras = [0, 1].map((indice) => {
  const completo = cpfSintetico(920000020 + indice);
  return `***.${completo.slice(3, 6)}.${completo.slice(6, 9)}-**`;
});
export const situacaoSincronizacao = {
  configurada: false,
  intervaloMinutos: null,
  horarios: null,
  emAndamento: false,
  ultimoSucessoEm: null,
  ultimaTentativaEm: null,
  proximoPrevistoEm: null,
  ultimoResultado: null,
  ultimaCargaId: null,
  falhasConsecutivas: 0,
  suspensoAte: null,
  avisoAtraso: false,
};

export type SimulacaoBusca = {
  erros: string[];
  buscas: URLSearchParams[];
  /** Fatia 6: a próxima leitura da ficha responde 401 (sessão expirada) e o login fictício devolve a mesma sessão. */
  expirarFicha: boolean;
  fichas: number;
  /** Quem entra pelo login fictício: o mesmo analista da sessão (padrão) ou outro usuário. */
  outroUsuario: boolean;
};

export type TelaBusca = { pagina: Page; sim: SimulacaoBusca };

/** Registra o beforeEach (página nova, API fictícia, Início aberto) e o afterEach (sem erro na página). */
export function prepararBuscaServidor(previa: PreviaWeb): TelaBusca {
  const tela = {} as TelaBusca;
  beforeEach(async () => {
    tela.pagina = await previa.navegador.newPage({ viewport: { width: 1366, height: 900 } });
    const sim: SimulacaoBusca = { erros: [], buscas: [], expirarFicha: false, fichas: 0, outroUsuario: false };
    tela.sim = sim;
    tela.pagina.on('pageerror', (erro) => sim.erros.push(erro.message));
    await tela.pagina.route('**/api/v1/**', async (rota) => {
      const req = rota.request();
      const url = new URL(req.url());
      let resposta: unknown;
      if (url.pathname === `/api/v1/servidores/${pessoas[0]}/ficha`) sim.fichas += 1;
      if (url.pathname === `/api/v1/servidores/${pessoas[0]}/ficha` && sim.expirarFicha) {
        sim.expirarFicha = false;
        return rota.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"Sessão expirada."}' });
      }
      if (url.pathname === '/api/v1/auth/login' && req.method() === 'POST' && sim.outroUsuario) {
        resposta = {
          usuario: {
            id: '55555555-5555-4555-8555-555555555555',
            matricula: 'OUTRO-FICTICIO',
            nome: 'Outro analista fictício',
            papel: 'analista',
            trocaSenhaObrigatoria: false,
          },
          csrf,
        };
      } else if (
        url.pathname === '/api/v1/auth/me' ||
        (url.pathname === '/api/v1/auth/login' && req.method() === 'POST')
      ) {
        resposta = {
          usuario: {
            id: '44444444-4444-4444-8444-444444444444',
            matricula: 'ANALISTA-FICTICIO',
            nome: 'Analista fictício',
            papel: 'analista',
            trocaSenhaObrigatoria: false,
          },
          csrf,
        };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = situacaoSincronizacao;
      } else if (url.pathname === '/api/v1/servidores') {
        sim.buscas.push(url.searchParams);
        // Duas pessoas: a tela fica na lista em vez de abrir a ficha direto.
        resposta = {
          itens: pessoas.map((id, indice) => ({
            pessoaId: id,
            vinculoId: id,
            nome: `Pessoa fictícia ${indice + 1}`,
            matricula: `15-${indice + 1}`,
            cpfMascarado: mascaras[indice],
            orgao: 'Órgão fictício',
            numeroVinculo: 1,
            situacao: 'ATIVO',
            cargo: 'Cargo fictício',
          })),
          proximoCursor: null,
        };
      } else if (url.pathname === `/api/v1/servidores/${pessoas[0]}/ficha`) {
        resposta = {
          pessoa: { id: pessoas[0], nome: 'Pessoa fictícia 1', cpf: cpfSintetico(920000020) },
          matriculas: [
            {
              matricula: '15-1',
              matricula2: null,
              vinculos: [
                {
                  id: pessoas[0],
                  numeroVinculo: 1,
                  situacao: 'ATIVO',
                  categoria: null,
                  regimeJuridico: 'ESTATUTARIO',
                  tipoVinculo: null,
                  cargo: 'Cargo fictício',
                  classe: null,
                  nivel: null,
                  referencia: 'UNICA',
                  setor: null,
                  orgao: 'Órgão fictício',
                  unidadeExercicio: null,
                  turno: null,
                  jornadaSemanal: null,
                  admissao: '2020-01-01',
                  desligamento: null,
                },
              ],
            },
          ],
          dependentes: [],
          totalVinculos: 1,
          totalHistoricoFuncional: 0,
        };
      } else if (url.pathname === `/api/v1/servidores/${pessoas[0]}/documentos`) {
        resposta = { itens: [], proximoCursor: null };
      } else if (url.pathname === `/api/v1/servidores/${pessoas[0]}/referencias`) {
        resposta = {
          pessoaId: pessoas[0],
          vinculoId: pessoas[0],
          revisaoPessoa: '1',
          revisaoVinculo: '1',
          cadastro: {
            nome: 'Pessoa fictícia 1',
            cpf: cpfSintetico(920000020),
            nascimento: null,
            nomeMae: null,
            nomePai: null,
            pisPasep: null,
            rgNumero: null,
            rgOrgao: null,
            rgExpedicao: null,
            tituloEleitor: null,
            endereco: null,
            matricula: '15-1',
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
            admissao: '2020-01-01',
            desligamento: null,
          },
          pessoa: { Nome: 'Pessoa fictícia 1' },
          registros: [],
          proximoCursor: null,
        };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = {
          itens: [],
          total: 0,
          totalPaginas: 0,
          pagina: 1,
          contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 0 },
        };
      } else {
        sim.erros.push(`${req.method()} ${url.pathname}`);
        return rota.fulfill({
          status: 404,
          contentType: 'application/json',
          body: '{"detail":"Rota fictícia ausente"}',
        });
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });
    await tela.pagina.goto(previa.endereco);
    await tela.pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).waitFor();
  });
  afterEach(async () => {
    await tela.pagina.close({ runBeforeUnload: false });
    expect(tela.sim.erros).toEqual([]);
  });
  return tela;
}

/** Digita o termo, pressiona Enter e devolve os parâmetros da próxima busca enviada à API. */
export async function buscarServidor(pagina: Page, campo: ReturnType<Page['getByRole']>, termo: string) {
  const resposta = pagina.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === '/api/v1/servidores' &&
      r.request().method() === 'GET' &&
      new URL(r.url()).searchParams.has('q'),
  );
  await campo.fill(termo);
  await campo.press('Enter');
  return new URL((await resposta).url()).searchParams;
}
