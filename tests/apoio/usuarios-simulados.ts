// API fictícia da administração de usuários (interface-usuarios-cadastro/auditoria): o estado que os testes leem e
// alteram fica num objeto renovado a cada teste; a página já abre em Usuários, com a lista carregada.
import {
  atualizarUsuarioSchema,
  criarUsuarioSchema,
  type AtualizarUsuario,
  type CriarUsuario,
  type UsuarioAdministrativo,
} from '@sisdoc/contratos';
import type { Page, Request, Route } from 'playwright';
import { afterEach, beforeEach, expect } from 'vitest';
import { semCampos } from './objetos.js';
import type { PreviaWeb } from './previa-web.js';

export const csrf = 'a'.repeat(43);
export const usuarioInicial: UsuarioAdministrativo = {
  id: '11111111-1111-4111-8111-111111111111',
  matricula: 'FICTICIO-01',
  nome: 'Usuário fictício',
  email: null,
  papel: 'analista',
  ativo: true,
  trocaSenhaObrigatoria: true,
};

export type SimulacaoUsuarios = {
  usuarios: UsuarioAdministrativo[];
  falha: boolean;
  pedido: CriarUsuario | null;
  erros: string[];
  alteracoes: AtualizarUsuario[];
  redefinicoes: string[];
};

export type TelaUsuarios = { pagina: Page; sim: SimulacaoUsuarios };

const situacaoNaoConfigurada = {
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

/** Guarda o pedido de criação e, sem falha programada, inclui o usuário novo na lista; nulo quando recusa. */
function registrarCriacao(sim: SimulacaoUsuarios, req: Request): UsuarioAdministrativo | null {
  const pedido = criarUsuarioSchema.parse(req.postDataJSON());
  sim.pedido = pedido;
  if (sim.falha) return null;
  const dados = semCampos(pedido, ['senha']);
  const usuario: UsuarioAdministrativo = {
    ...dados,
    email: dados.email ?? null,
    id: '33333333-3333-4333-8333-333333333333',
    ativo: true,
    trocaSenhaObrigatoria: true,
  };
  sim.usuarios.push(usuario);
  return usuario;
}

/** Responde uma chamada à API fictícia conforme o estado da simulação. */
async function responderApiUsuarios(rota: Route, sim: SimulacaoUsuarios): Promise<void> {
  const req = rota.request();
  const url = new URL(req.url());
  let resposta: unknown;
  if (url.pathname === '/api/v1/auth/me') {
    resposta = {
      usuario: {
        id: '22222222-2222-4222-8222-222222222222',
        matricula: 'ADMIN-FICTICIO',
        nome: 'Administrador fictício',
        papel: 'admin',
        trocaSenhaObrigatoria: false,
      },
      csrf,
    };
  } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
    resposta = situacaoNaoConfigurada;
  } else if (url.pathname === '/api/v1/admin/usuarios' && req.method() === 'GET') {
    resposta = { itens: sim.usuarios, proximoCursor: null };
  } else if (url.pathname === '/api/v1/admin/usuarios' && req.method() === 'POST') {
    expect(req.headers()['x-csrf-token']).toBe(csrf);
    const usuario = registrarCriacao(sim, req);
    if (!usuario)
      return rota.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Já existe um usuário com essa matrícula.' }),
      });
    resposta = usuario;
  } else if (url.pathname === `/api/v1/admin/usuarios/${usuarioInicial.id}` && req.method() === 'PATCH') {
    const dados = atualizarUsuarioSchema.parse(req.postDataJSON());
    sim.alteracoes.push(dados);
    sim.usuarios = [{ ...sim.usuarios[0], ...dados }];
    resposta = sim.usuarios[0];
  } else if (
    url.pathname === `/api/v1/admin/usuarios/${usuarioInicial.id}/redefinir-senha` &&
    req.method() === 'POST'
  ) {
    sim.redefinicoes.push(String((req.postDataJSON() as { senha: string }).senha));
    resposta = { redefinida: true };
  } else {
    sim.erros.push(`${req.method()} ${url.pathname}`);
    return rota.fulfill({
      status: 404,
      contentType: 'application/json',
      body: '{"detail":"Rota fictícia ausente"}',
    });
  }
  return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
}

/** Registra o beforeEach (página nova, API fictícia, tela de Usuários aberta) e o afterEach (sem erro na página). */
export function prepararAdministracaoUsuarios(previa: PreviaWeb): TelaUsuarios {
  const tela = {} as TelaUsuarios;
  beforeEach(async () => {
    tela.pagina = await previa.navegador.newPage({ viewport: { width: 1366, height: 900 } });
    const sim: SimulacaoUsuarios = {
      usuarios: [usuarioInicial],
      falha: false,
      pedido: null,
      erros: [],
      alteracoes: [],
      redefinicoes: [],
    };
    tela.sim = sim;
    tela.pagina.on('pageerror', (erro) => sim.erros.push(erro.message));
    await tela.pagina.route('**/api/v1/**', (rota) => responderApiUsuarios(rota, sim));
    await tela.pagina.goto(`${previa.endereco}#/admin/usuarios`);
    await tela.pagina.getByRole('heading', { name: 'Usuários cadastrados', exact: true }).waitFor();
    await tela.pagina.getByRole('button', { name: 'Editar Usuário fictício' }).waitFor();
  });
  afterEach(async () => {
    await tela.pagina.close({ runBeforeUnload: false });
    expect(tela.sim.erros).toEqual([]);
  });
  return tela;
}
