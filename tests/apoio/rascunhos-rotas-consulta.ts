// Rotas de leitura da API sintética de rascunhos: sessão, notificações, Início, servidores, emissões e ficha.
// Cada tratador devolve PROXIMA quando a rota não é dele; a ordem da cadeia está em rascunhos-simulacao.ts.
import {
  pessoaId,
  vinculoId,
  documentoOrigemId,
  emissaoOrigemId,
  csrf,
  nome,
  matricula,
  responder,
  usuarioAtual,
  PROXIMA,
  type ContextoRota,
} from './rascunhos-dados.js';
import { cpfSintetico } from './dados-sinteticos.js';
import { consultaReferenciaValida } from './consulta-referencia.js';
import { respostaDoInicio, rotaDoInicio } from './inicio-simulado';

export async function responderSessao(contexto: ContextoRota) {
  const { rota, caminho, estado } = contexto;
  if (!(caminho === '/api/v1/auth/me')) return PROXIMA;
  return responder(rota, 200, {
    usuario: {
      id: usuarioAtual(estado),
      matricula: 'OPERADOR-FICTICIO',
      nome: 'Operador Ficticio',
      papel: estado.papel,
      trocaSenhaObrigatoria: false,
    },
    csrf,
  });
}

export async function responderUsuariosAdmin(contexto: ContextoRota) {
  const { rota, caminho } = contexto;
  if (!(caminho === '/api/v1/admin/usuarios')) return PROXIMA;
  return responder(rota, 200, { itens: [], proximoCursor: null });
}

export async function responderNotificacoes(contexto: ContextoRota) {
  const { rota, caminho, estado } = contexto;
  if (!(caminho === '/api/v1/notificacoes/declaracoes')) return PROXIMA;
  return responder(rota, 200, {
    encaminhados: estado.rascunho?.encaminhamento && !estado.conferido ? 1 : 0,
    retornos: estado.devolucao ? 1 : 0,
  });
}

export async function responderHistorico(contexto: ContextoRota) {
  const { rota, caminho } = contexto;
  if (!(caminho === `/api/v1/servidores/${pessoaId}/historico`)) return PROXIMA;
  return responder(rota, 200, {
    itens: [],
    proximoCursor: null,
    totais: {
      registros: 0,
      proventosPagos: '0.00',
      descontosPagos: '0.00',
      proventosEstornados: '0.00',
      descontosEstornados: '0.00',
    },
  });
}

export async function responderInicio(contexto: ContextoRota) {
  const { rota, caminho } = contexto;
  if (!rotaDoInicio(caminho)) return PROXIMA;
  return responder(rota, 200, respostaDoInicio(caminho));
}

export async function responderSincronizacao(contexto: ContextoRota) {
  const { rota, caminho } = contexto;
  if (!(caminho === '/api/v1/sincronizacao/situacao')) return PROXIMA;
  return responder(rota, 200, {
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
  });
}

export async function responderBuscaServidores(contexto: ContextoRota) {
  const { rota, caminho } = contexto;
  if (!(caminho === '/api/v1/servidores')) return PROXIMA;
  return responder(rota, 200, {
    itens: [
      {
        pessoaId,
        vinculoId,
        nome,
        cpfMascarado: '***.000.001-**',
        matricula,
        numeroVinculo: 1,
        situacao: 'ATIVO',
        cargo: 'Cargo fictício',
        orgao: 'Órgão fictício',
      },
    ],
    proximoCursor: null,
  });
}

export async function responderEmissoes(contexto: ContextoRota) {
  const { rota, metodo, caminho } = contexto;
  if (!(caminho === '/api/v1/emissoes' && metodo === 'GET')) return PROXIMA;
  return responder(rota, 200, {
    proximoCursor: null,
    itens: [
      {
        exclusaoEmAndamento: false,
        emissaoId: emissaoOrigemId,
        documentoId: documentoOrigemId,
        tipo: 'DOF',
        numero: 'DOF/2026/7',
        emitidoEm: '2026-01-02T12:00:00.000Z',
        emitidoPorNome: 'Coordenador Ficticio',
        autorNome: 'Autor fictício',
        conferencia: 'coordenador',
        conferidoPorNome: 'Conferente fictício',
        conferidoEm: '2026-01-02T11:00:00.000Z',
        status: 'emitido',
        canceladoEm: null,
        pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
        nome,
        matricula,
        revisao: 3,
        podeCopiar: true,
        podeCancelar: false,
        podeBaixar: true,
        podeExcluir: false,
      },
    ],
  });
}

export async function responderDocumentosServidor(contexto: ContextoRota) {
  const { rota, caminho } = contexto;
  if (!(caminho === `/api/v1/servidores/${pessoaId}/documentos`)) return PROXIMA;
  return responder(rota, 200, { itens: [], proximoCursor: null });
}

export async function responderFicha(contexto: ContextoRota) {
  const { rota, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/servidores/${pessoaId}` || caminho === `/api/v1/servidores/${pessoaId}/ficha`))
    return PROXIMA;
  return responder(rota, 200, {
    pessoa: { id: pessoaId, nome, cpf: cpfSintetico() },
    matriculas: [
      {
        matricula,
        matricula2: null,
        vinculos: [
          {
            id: vinculoId,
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
            admissao: estado.admissao ?? '1980-01-01',
            desligamento: null,
          },
        ],
      },
    ],
    ...(caminho.endsWith('/ficha') ? { dependentes: [], totalVinculos: 1, totalHistoricoFuncional: 2 } : {}),
  });
}

export async function responderReferencias(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/servidores/${pessoaId}/referencias` && metodo === 'GET')) return PROXIMA;
  if (!consultaReferenciaValida(requisicao.url()))
    return responder(rota, 400, { detail: 'Consulta de referências inválida.' });
  return responder(rota, 200, {
    pessoaId,
    vinculoId,
    revisaoPessoa: '1',
    revisaoVinculo: '1',
    cadastro: {
      nome,
      cpf: cpfSintetico(),
      nascimento: '1960-05-04',
      nomeMae: 'Mãe fictícia <img src=x>',
      nomePai: null,
      pisPasep: null,
      rgNumero: null,
      rgOrgao: null,
      rgExpedicao: null,
      tituloEleitor: null,
      endereco: null,
      matricula,
      numeroVinculo: 1,
      situacao: 'ATIVO',
      regimeJuridico: 'ESTATUTARIO',
      cargo: 'Cargo fictício',
      classe: null,
      nivel: null,
      referencia: 'UNICA',
      setor: null,
      orgaoCodigo: null,
      orgao: 'Órgão fictício',
      admissao: estado.admissao,
      desligamento: null,
    },
    pessoa: { Nome: nome },
    registros: [],
    proximoCursor: null,
  });
}
