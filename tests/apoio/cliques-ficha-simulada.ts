// API fictícia do describe "cliques por objetivo" (fluxos-cliques-ficha.test.ts): busca de servidores, ficha com os
// históricos, busca de emissões e criação e encaminhamento da DOF nova. Toda requisição que não é GET é contada.
import type { Page, Request, Route } from 'playwright';
import { calcularPreviaDof } from '@sisdoc/calculo';
import { criarRascunhoDofSchema, mascararCpf } from '@sisdoc/contratos';
import {
  coordenador,
  cpf,
  csrf,
  documentoNovo,
  emissoesFicticias,
  financeiro,
  funcional,
  pessoas,
  situacao,
  vinculos,
} from './cliques-massa.js';
import { consultaReferenciaValida } from './consulta-referencia';
import { cpfSintetico } from './dados-sinteticos.js';
import { respostaDoInicio, rotaDoInicio } from './inicio-simulado';

export type SimulacaoFicha = {
  erros: string[];
  gravacoes: string[];
  motivos: number;
  criado: Record<string, unknown> | null;
};

export function novaSimulacaoFicha(): SimulacaoFicha {
  return { erros: [], gravacoes: [], motivos: 0, criado: null };
}

/** Resposta pronta para o page.route: o mesmo objeto que vai ao `rota.fulfill`. */
type Resposta = {
  status: number;
  contentType: string;
  body: string | Buffer;
  headers?: Record<string, string>;
};

const json = (corpo: unknown, status = 200): Resposta => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(corpo),
});

/** Sessão do analista fictício, notificações, Início e situação da sincronização. */
function respostaDaSessao(caminho: string): Resposta | undefined {
  if (caminho === 'auth/me')
    return json({
      usuario: {
        id: '44444444-4444-4444-8444-444444444444',
        matricula: 'ANALISTA-FICTICIO',
        nome: 'Analista fictício',
        papel: 'analista',
        trocaSenhaObrigatoria: false,
      },
      csrf,
    });
  if (caminho === 'notificacoes/declaracoes') return json({ encaminhados: 0, retornos: 0 });
  if (rotaDoInicio(`/api/v1/${caminho}`)) return json(respostaDoInicio(`/api/v1/${caminho}`));
  if (caminho === 'sincronizacao/situacao') return json(situacao);
  return undefined;
}

/** Por CPF, uma só pessoa (a ficha abre direto); por nome, duas pessoas (homônimos). */
function buscaDeServidores(url: URL): unknown {
  const porCpf = url.searchParams.get('tipo') === 'cpf';
  const quem = porCpf ? [0] : [0, 1];
  return {
    itens: quem.map((i) => ({
      pessoaId: pessoas[i],
      vinculoId: vinculos[i],
      nome: `Servidora fictícia ${i + 1}`,
      cpfMascarado: mascararCpf(i ? cpfSintetico(930000029) : cpf),
      matricula: `15-${i + 1}`,
      numeroVinculo: 1,
      situacao: 'ATIVO',
      cargo: 'Cargo fictício',
      orgao: 'Órgão fictício',
    })),
    proximoCursor: null,
  };
}

function fichaDaServidora(): unknown {
  return {
    pessoa: { id: pessoas[0], nome: 'Servidora fictícia 1', cpf },
    matriculas: [
      {
        matricula: '15-1',
        matricula2: null,
        vinculos: [
          {
            id: vinculos[0],
            numeroVinculo: 1,
            situacao: 'ATIVO',
            categoria: null,
            regimeJuridico: 'ESTATUTARIO',
            tipoVinculo: null,
            cargo: 'Cargo fictício',
            classe: null,
            nivel: null,
            referencia: 'UNICA',
            setor: 'Setor fictício',
            orgao: 'Órgão fictício',
            unidadeExercicio: null,
            turno: null,
            jornadaSemanal: 40,
            admissao: '2005-03-01',
            desligamento: null,
          },
        ],
      },
    ],
    dependentes: [],
    totalVinculos: 1,
    totalHistoricoFuncional: 20,
  };
}

/** Históricos da servidora; a consulta fora do contrato é recusada e conta como erro. */
function referenciasDaServidora(sim: SimulacaoFicha, url: URL): Resposta {
  if (!consultaReferenciaValida(url.toString())) {
    sim.erros.push(`consulta inválida: ${url.search}`);
    return {
      status: 400,
      contentType: 'application/json',
      body: '{"detail":"Consulta inválida."}',
    };
  }
  const filtro = url.searchParams.get('tipoRegistro');
  const fonte = url.searchParams.get('tipo') === 'historico_financeiro' ? financeiro : funcional;
  return json({
    pessoaId: pessoas[0],
    vinculoId: vinculos[0],
    revisaoPessoa: '1',
    revisaoVinculo: '1',
    cadastro: {
      nome: 'Servidora fictícia 1',
      cpf,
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
      admissao: '2005-03-01',
      desligamento: null,
    },
    pessoa: { Nome: 'Servidora fictícia 1' },
    registros: fonte.filter((r) => !filtro || r.campos.tipo === filtro),
    proximoCursor: null,
  });
}

function respostaDeServidores(sim: SimulacaoFicha, url: URL, caminho: string): Resposta | undefined {
  if (caminho === 'servidores') return json(buscaDeServidores(url));
  if (caminho === `servidores/${pessoas[0]}/ficha`) return json(fichaDaServidora());
  if (caminho === `servidores/${pessoas[0]}/documentos`) return json({ itens: [], proximoCursor: null });
  if (caminho === `servidores/${pessoas[0]}/referencias`) return referenciasDaServidora(sim, url);
  return undefined;
}

function respostaDeEmissoes(url: URL, caminho: string): Resposta | undefined {
  if (caminho === 'emissoes') {
    // Busca no servidor (fatia 9): número ou matrícula; sem filtro, as 25 mais recentes (a antiga não aparece).
    const numero = url.searchParams.get('numero');
    const termo = url.searchParams.get('q');
    const achadas = emissoesFicticias.filter(
      (item) => (!numero || item.numero === numero) && (!termo || item.matricula === termo),
    );
    return json({ itens: achadas.slice(0, 25), proximoCursor: achadas.length > 25 ? achadas[24].emissaoId : null });
  }
  if (/^emissoes\/[^/]+\/pdf$/.test(caminho))
    return {
      status: 200,
      contentType: 'application/pdf',
      body: Buffer.from('%PDF-1.4 ficticio'),
      headers: { 'Content-Disposition': 'attachment; filename="DOF_Servidora_emitida_1.pdf"' },
    };
  return undefined;
}

/** Cria a DOF nova a partir do pedido, com a prévia calculada, e a guarda em `sim.criado`. */
function criarDofNova(sim: SimulacaoFicha, req: Request): Resposta {
  const dados = criarRascunhoDofSchema.parse(req.postDataJSON());
  if ('motivo' in dados) sim.motivos += 1;
  const calculado = calcularPreviaDof(dados.calculo, '2005-03-01', '2026-01-01');
  if (!calculado.resultado) throw new Error('Cálculo fictício inválido.');
  const agora = new Date().toISOString();
  sim.criado = {
    id: documentoNovo,
    pessoaId: pessoas[0],
    vinculoId: vinculos[0],
    nome: 'Servidora fictícia 1',
    matricula: '15-1',
    revisao: 1,
    atualizadoEm: agora,
    criadoEm: agora,
    status: 'rascunho',
    admissao: '2005-03-01',
    entrada: dados.calculo,
    resultado: calculado.resultado,
    inicioAjustadoConfirmado: false,
    blocos: dados.blocos ?? [],
    processo: dados.processo ?? null,
    mascarasProcesso: ['####/####'],
    encaminhamento: null,
  };
  return json(sim.criado, 201);
}

function encaminharDofNova(sim: SimulacaoFicha, criado: Record<string, unknown>): Resposta {
  sim.criado = {
    ...criado,
    revisao: 2,
    encaminhamento: {
      destinatarioId: coordenador,
      destinatarioNome: 'Coordenadora fictícia',
      destinatarioDisponivel: true,
      encaminhadoEm: new Date().toISOString(),
    },
  };
  return json(sim.criado, 201);
}

function respostaDeDocumentos(sim: SimulacaoFicha, req: Request, caminho: string): Resposta | undefined {
  if (caminho === 'documentos' && req.method() === 'POST') return criarDofNova(sim, req);
  if (caminho === 'documentos/coordenadores')
    return json({
      itens: [{ id: coordenador, nome: 'Coordenadora fictícia', matricula: 'COORD-1' }],
      proximoCursor: null,
    });
  if (caminho === `documentos/${documentoNovo}/ultima-devolucao`)
    return json({ documentoId: documentoNovo, revisao: 1, devolucao: null });
  if (caminho === `documentos/${documentoNovo}/encaminhar` && sim.criado) return encaminharDofNova(sim, sim.criado);
  if (caminho === 'documentos/lista')
    return json({
      itens: [],
      total: 0,
      totalPaginas: 0,
      pagina: 1,
      contagens: { rascunhos: 0, encaminhadas: 0, devolvidas: 0, conferidas: 0 },
    });
  return undefined;
}

async function responderApiFicha(rota: Route, sim: SimulacaoFicha): Promise<void> {
  const req = rota.request();
  const url = new URL(req.url());
  const caminho = url.pathname.replace('/api/v1/', '');
  if (req.method() !== 'GET') sim.gravacoes.push(`${req.method()} ${caminho}`);
  const resposta =
    respostaDaSessao(caminho) ??
    respostaDeServidores(sim, url, caminho) ??
    respostaDeEmissoes(url, caminho) ??
    respostaDeDocumentos(sim, req, caminho);
  if (resposta) return rota.fulfill(resposta);
  sim.erros.push(`${req.method()} ${caminho}`);
  return rota.fulfill({
    status: 404,
    contentType: 'application/json',
    body: '{"detail":"Rota fictícia ausente"}',
  });
}

/** Registra o ouvinte de erro da página e a API fictícia. */
export async function simularApiFicha(pagina: Page, sim: SimulacaoFicha): Promise<void> {
  pagina.on('pageerror', (erro) => sim.erros.push(erro.message));
  await pagina.route('**/api/v1/**', (rota) => responderApiFicha(rota, sim));
}
