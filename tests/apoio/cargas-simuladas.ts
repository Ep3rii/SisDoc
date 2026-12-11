// API fictícia da tela de importações (interface-cargas.test.ts): o estado que os testes leem e alteram fica
// num objeto, renovado a cada teste, e as rotas respondem conforme esse estado.
import type { Page, Route } from 'playwright';

const csrf = 'a'.repeat(43);
const cargaId = '33333333-3333-4333-8333-333333333333';
const situacaoConfigurada = {
  configurada: true,
  intervaloMinutos: 60,
  horarios: null,
  emAndamento: false,
  ultimoSucessoEm: '2026-11-28T11:00:00.000Z',
  ultimaTentativaEm: '2026-11-28T11:00:00.000Z',
  proximoPrevistoEm: '2026-11-28T12:00:00.000Z',
  ultimoResultado: 'sem mudanças',
  ultimaCargaId: null,
  falhasConsecutivas: 0,
  suspensoAte: null,
  avisoAtraso: false,
};
const relatorio = {
  canal: 'arquivo',
  modo: 'incremental',
  hashPacote: 'f'.repeat(64),
  contagens: { pessoa: { linhas: 10, incluir: 3, alterar: 2, inalteradas: 3, rejeitadas: 1, divergentes: 1 } },
  ocorrencias: [
    { tabela: 'pessoa', posicao: 4, tipo: 'rejeitada', motivo: 'CPF inválido na linha fictícia.' },
    { tabela: 'pessoa', posicao: 7, tipo: 'divergente', motivo: 'Nome diferente do cadastro na linha fictícia.' },
  ],
  ocorrenciasOmitidas: 0,
  podeGravar: true,
};
const cargaGravada = {
  id: cargaId,
  canal: 'arquivo',
  modo: 'completa',
  situacao: 'gravada',
  usuario: 'Administrador fictício',
  iniciadaEm: '2026-11-28T10:00:00.000Z',
  concluidaEm: '2026-11-28T10:01:00.000Z',
  desfeitaEm: null,
  contagens: { pessoa: { linhas: 10, incluir: 3, alterar: 2, inalteradas: 5, rejeitadas: 0, divergentes: 0 } },
  podeDesfazer: true,
};

export { cargaId, cargaGravada, situacaoConfigurada };

export type SimulacaoCargas = {
  erros: string[];
  nativos: string[];
  falhar: boolean;
  consultas: number;
  cargas: unknown[];
  envios: string[];
  desfeitas: number;
  atualizacoes: unknown[];
  situacao: Record<string, unknown>;
  recusaAtualizacao: string | null;
  semConexaoEnvio: boolean;
};

export function novaSimulacaoCargas(): SimulacaoCargas {
  return {
    erros: [],
    nativos: [],
    falhar: true,
    consultas: 0,
    cargas: [],
    envios: [],
    desfeitas: 0,
    atualizacoes: [],
    situacao: situacaoConfigurada,
    recusaAtualizacao: null,
    semConexaoEnvio: false,
  };
}

/** Responde uma chamada à API fictícia conforme o estado da simulação. */
async function responderApiCargas(rota: Route, sim: SimulacaoCargas): Promise<void> {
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
  } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
    resposta = { encaminhados: 0, retornos: 0 };
  } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
    resposta = sim.situacao;
  } else if (url.pathname === '/api/v1/admin/cargas' && req.method() === 'GET') {
    sim.consultas += 1;
    if (sim.falhar)
      return rota.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ detail: 'Serviço fictício indisponível.' }),
      });
    resposta = { itens: sim.cargas, proximoCursor: null };
  } else if (url.pathname === '/api/v1/admin/cargas' && req.method() === 'POST') {
    // Rede fora: a requisição não chega ao SisDoc (faixa global de sistema fora do ar).
    if (sim.semConexaoEnvio) return rota.abort('internetdisconnected');
    sim.envios.push(url.searchParams.get('modo') ?? '');
    resposta = { ...relatorio, cargaId: url.searchParams.get('modo') === 'gravar' ? cargaId : null };
  } else if (url.pathname === `/api/v1/admin/cargas/${cargaId}/desfazer` && req.method() === 'POST') {
    sim.desfeitas += 1;
    resposta = { desfeita: true };
  } else if (url.pathname === '/api/v1/admin/sincronizacoes' && req.method() === 'POST') {
    if (sim.recusaAtualizacao)
      return rota.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ detail: sim.recusaAtualizacao }),
      });
    sim.atualizacoes.push(req.postDataJSON());
    resposta = { ...situacaoConfigurada, emAndamento: true };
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

/** Registra os ouvintes de erro e de diálogo nativo e a API fictícia na página. */
export async function simularApiCargas(pagina: Page, sim: SimulacaoCargas): Promise<void> {
  pagina.on('pageerror', (erro) => sim.erros.push(erro.message));
  pagina.on('dialog', (dialogo) => {
    sim.nativos.push(dialogo.message());
    void dialogo.dismiss();
  });
  await pagina.route('**/api/v1/**', (rota) => responderApiCargas(rota, sim));
}
