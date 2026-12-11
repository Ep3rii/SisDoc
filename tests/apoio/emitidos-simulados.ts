// API fictícia e abertura da tela "Documentos emitidos" (interface-emitidos-*.test.ts): a massa de 60 emissões,
// a busca paginada no servidor e as rotas de cancelar, excluir e copiar.
import { perfilPermiteAcao, type ItemEmissao } from '@sisdoc/contratos';
import type { Browser, Page, Route } from 'playwright';
import { expect } from 'vitest';
import { documentoId, simular, uuid } from '../visual/fixtures';
import type { PerfilVisual } from '../visual/tipos';
import { cpfSintetico } from './dados-sinteticos.js';
import { semCampos } from './objetos.js';

export const cpf = cpfSintetico(970000001);
export const cpfPontuado = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
export const NOME = 'Pessoa Emitida Fictícia com Nome Bem Comprido para Conferir a Linha de Uma Altura';

/** Emissão fictícia número n (DOF nos pares, DTC IPAM nos ímpares), com as flags pela matriz e pela regra de linha. */
export function emissao(n: number, perfil: PerfilVisual, extra: Partial<ItemEmissao> = {}): ItemEmissao {
  const dof = n % 2 === 0;
  const status = extra.status ?? 'emitido';
  const falhou = n === 3;
  const papel = perfil === 'sem-login' ? 'analista' : perfil;
  return {
    emissaoId: uuid(100 + n),
    documentoId: uuid(400 + n),
    tipo: dof ? 'DOF' : 'DTC_IPAM',
    numero: dof ? `N° ${n}P/2026` : `N° ${n}/2026`,
    emitidoEm: `2026-0${1 + (n % 9)}-1${n % 10}T15:00:00.000Z`,
    emitidoPorNome: 'Emitente fictício',
    status,
    canceladoEm: status === 'cancelado' ? '2026-11-01T12:00:00.000Z' : null,
    pdf: {
      status: falhou ? 'falhou' : 'concluido',
      tentativas: 1,
      erro: falhou ? 'Erro fictício.' : null,
      disponivel: !falhou,
    },
    autorNome: 'Autor fictício',
    conferencia: 'coordenador',
    conferidoPorNome: 'Conferente fictício',
    conferidoEm: '2026-01-02T11:00:00.000Z',
    nome: NOME,
    matricula: `M${n}`,
    revisao: 2,
    podeCopiar: perfilPermiteAcao(papel, 'criar_rascunho'),
    podeCancelar: status === 'emitido' && perfilPermiteAcao(papel, 'cancelar_emitido'),
    podeBaixar: !falhou,
    podeExcluir: perfilPermiteAcao(papel, 'administrar_documentos'),
    exclusaoEmAndamento: false,
    ...extra,
  };
}
type Pedido = Record<string, string>;
/** "Buscar" da tela (o cabeçalho tem outro "Buscar", o da busca de servidores). */
export const buscar = (pagina: Page) =>
  pagina
    .getByRole('search', { name: 'Busca de documentos emitidos', exact: true })
    .getByRole('button', { name: 'Buscar', exact: true });

type Escrita = { rota: string; corpo: unknown };

/** Busca de emissões própria: paginada de 25 em 25 pelo cursor, com os filtros de número, texto e grupo. */
async function simularBuscaEmissoes(pagina: Page, base: ItemEmissao[], pedidos: Pedido[]): Promise<void> {
  await pagina.route(
    (url) => url.pathname === '/api/v1/emissoes',
    async (rota: Route) => {
      const consulta = Object.fromEntries(new URL(rota.request().url()).searchParams);
      pedidos.push(consulta);
      let itens = base;
      if (consulta.numero)
        itens = itens.filter(
          (item) => item.numero === consulta.numero || item.numero.replace('N° ', '') === consulta.numero,
        );
      if (consulta.q)
        itens = itens.filter(
          (item) => [cpf, cpfPontuado, 'M2', 'Pessoa Emitida'].includes(consulta.q) && item.matricula === 'M2',
        );
      if (consulta.grupo === 'DOF') itens = itens.filter((item) => item.tipo === 'DOF');
      const inicio = consulta.cursor ? itens.findIndex((item) => item.emissaoId === consulta.cursor) + 1 : 0;
      const pagina25 = itens.slice(inicio, inicio + 25);
      await rota.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          itens: pagina25,
          proximoCursor: inicio + 25 < itens.length ? pagina25[pagina25.length - 1].emissaoId : null,
        }),
      });
    },
  );
}

/** Rotas de cancelar, excluir e copiar: guardam o pedido em `escritas` e respondem com sucesso. */
async function simularEscritasEmitidos(pagina: Page, base: ItemEmissao[], escritas: Escrita[]): Promise<void> {
  await pagina.route(
    (url) => /^\/api\/v1\/documentos\/[^/]+\/cancelar$/.test(url.pathname),
    async (rota) => {
      const corpo = rota.request().postDataJSON() as unknown;
      escritas.push({ rota: new URL(rota.request().url()).pathname, corpo });
      const alvo = base.find((item) => rota.request().url().includes(item.documentoId))!;
      const situacao = semCampos(alvo, [
        'nome',
        'matricula',
        'revisao',
        'podeCopiar',
        'podeCancelar',
        'podeBaixar',
        'podeExcluir',
        'exclusaoEmAndamento',
      ]);
      await rota.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...situacao, status: 'cancelado', canceladoEm: '2026-12-01T12:00:00.000Z' }),
      });
    },
  );
  await pagina.route(
    (url) => /^\/api\/v1\/admin\/documentos\/[^/]+\/excluir$/.test(url.pathname),
    async (rota) => {
      escritas.push({
        rota: new URL(rota.request().url()).pathname,
        corpo: rota.request().postDataJSON() as unknown,
      });
      await rota.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ solicitacaoId: uuid(900), estado: 'pendente', numero: 'N° 2P/2026' }),
      });
    },
  );
  await pagina.route(
    (url) => /^\/api\/v1\/documentos\/[^/]+\/copia$/.test(url.pathname),
    async (rota) => {
      escritas.push({
        rota: new URL(rota.request().url()).pathname,
        corpo: rota.request().postDataJSON() as unknown,
      });
      await rota.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ documentoId, revisao: 1, origemEmissaoId: uuid(102) }),
      });
    },
  );
}

/**
 * Abre a tela com a API fictícia da auditoria visual e uma busca de emissões própria: 60 emissões, paginadas de 25
 * em 25 pelo cursor; `numero` acha a emissão daquele número; `q` (nome, CPF ou matrícula) acha a emissão 2.
 */
export async function abrirEmitidos(navegador: Browser, endereco: string, perfil: PerfilVisual, hash = '#/emitidos') {
  const pagina: Page = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
  const erros: string[] = [];
  const nativos: string[] = [];
  const pedidos: Pedido[] = [];
  const escritas: Escrita[] = [];
  pagina.on('pageerror', (erro) => erros.push(erro.message));
  pagina.on('dialog', (dialogo) => {
    nativos.push(dialogo.message());
    void dialogo.dismiss();
  });
  const mock = await simular(pagina, { perfil, estado: 'dados', viewport: { width: 1366, height: 768 }, zoom: 100 });
  const base = Array.from({ length: 60 }, (_, i) => emissao(i + 1, perfil));
  await simularBuscaEmissoes(pagina, base, pedidos);
  await simularEscritasEmitidos(pagina, base, escritas);
  await pagina.goto(`${endereco}${hash}`);
  await pagina.getByRole('heading', { name: 'Documentos emitidos', exact: true }).waitFor();
  return { pagina, erros, nativos, pedidos, escritas, mock };
}
export const linhas = (pagina: Page) =>
  pagina.getByRole('region', { name: 'Documentos emitidos encontrados', exact: true }).locator('tbody tr');
export const fechar = async (aberta: Awaited<ReturnType<typeof abrirEmitidos>>) => {
  expect(aberta.erros).toEqual([]);
  expect(aberta.mock.inesperadas).toEqual([]);
  await aberta.pagina.close({ runBeforeUnload: false });
  aberta.mock.liberar();
};
