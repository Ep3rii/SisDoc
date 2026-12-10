// Conferir, devolver, emitir, confirmar o início, encaminhar e recolher na API sintética de rascunhos.
// Cada tratador devolve PROXIMA quando a rota não é dele; a ordem da cadeia está em rascunhos-simulacao.ts.
import {
  documentoId,
  coordenadoresAtivos,
  emissaoOrigemId,
  fonteSintetica,
  responder,
  usuarioAtual,
  provaRelatorio,
  PROXIMA,
  type ContextoRota,
  type Simulacao,
} from './rascunhos-dados.js';
import {
  conferirDofSchema,
  confirmarInicioDofSchema,
  devolverConferidoDofSchema,
  devolverRascunhoDofSchema,
  emitirDofSchema,
  encaminharRascunhoDofSchema,
  recolherRascunhoDofSchema,
} from '@sisdoc/contratos';
export function situacaoEmissao(estado: Simulacao) {
  const conferencia = estado.conferenciaEmissao ?? 'sem_conferencia';
  return {
    emissaoId: emissaoOrigemId,
    documentoId,
    tipo: 'DOF',
    numero: 'N° 9P/2026',
    emitidoEm: '2026-01-03T12:00:00.000Z',
    emitidoPorNome: 'Operador Ficticio',
    status: 'emitido',
    canceladoEm: null,
    pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
    autorNome: conferencia === 'coordenador' ? 'Analista Ficticio' : 'Operador Ficticio',
    conferencia,
    conferidoPorNome:
      conferencia === 'sem_conferencia'
        ? null
        : conferencia === 'autor'
          ? 'Operador Ficticio'
          : 'Coordenador Revisor Ficticio',
    conferidoEm: conferencia === 'sem_conferencia' ? null : '2026-01-02T15:00:00.000Z',
  };
}
export async function conferirRascunho(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(
    caminho === `/api/v1/documentos/${documentoId}/conferir` &&
    metodo === 'POST' &&
    estado.rascunho &&
    !estado.conferido
  ))
    return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  // Regra de linha da API (R14): confere o autor ou o coordenador destinatário; outro analista recebe 404.
  if (
    estado.autorId !== usuarioAtual(estado) &&
    !(estado.papel === 'coordenador' && estado.rascunho.encaminhamento?.destinatarioId === usuarioAtual(estado))
  ) {
    return responder(rota, 404, { detail: 'Rascunho não encontrado para conferência.' });
  }
  const dados = conferirDofSchema.parse(requisicao.postDataJSON());
  const fonte = fonteSintetica(estado.rascunho, estado.admissao, estado.revisaoFonte);
  if (
    dados.revisao !== estado.rascunho.revisao ||
    dados.provaFonte !== fonte.provaFonte ||
    dados.provaRelatorio !== provaRelatorio(estado) ||
    !estado.rascunho.processo
  ) {
    return responder(rota, 409, { detail: 'A fonte ou as pendências mudaram. Reabra e verifique novamente.' });
  }
  const conferidoEm = new Date().toISOString();
  estado.rascunho = { ...estado.rascunho, revisao: estado.rascunho.revisao + 1, atualizadoEm: conferidoEm };
  estado.conferido = { conferidoEm, conferidoPorNome: 'Operador Ficticio', revisaoFonte: estado.revisaoFonte };
  estado.escritas += 1;
  return responder(rota, 201, {
    documentoId,
    revisao: estado.rascunho.revisao,
    status: 'conferido',
    conferidoEm,
  });
}

export async function devolverConferido(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(
    caminho === `/api/v1/documentos/${documentoId}/devolver-conferido` &&
    metodo === 'POST' &&
    estado.rascunho &&
    estado.conferido
  ))
    return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  if (estado.papel !== 'coordenador') return responder(rota, 403, { detail: 'Perfil sem permissão.' });
  const dados = devolverConferidoDofSchema.parse(requisicao.postDataJSON());
  if (dados.revisao !== estado.rascunho.revisao) return responder(rota, 409, { detail: 'A revisão mudou.' });
  const devolvidoEm = new Date().toISOString();
  estado.devolucao = { coordenadorNome: 'Operador Ficticio', devolvidoEm, motivo: dados.motivo };
  estado.rascunho = {
    ...estado.rascunho,
    revisao: estado.rascunho.revisao + 1,
    atualizadoEm: devolvidoEm,
    encaminhamento: null,
  };
  estado.conferido = null;
  estado.escritas += 1;
  return responder(rota, 201, { documentoId, revisao: estado.rascunho.revisao, status: 'rascunho', devolvidoEm });
}

export async function emitirDocumento(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/emitir` && metodo === 'POST' && estado.rascunho)) return PROXIMA;
  if (estado.papel !== 'coordenador') return responder(rota, 403, { detail: 'Seu perfil não permite esta ação.' });
  const corpo = emitirDofSchema.parse(requisicao.postDataJSON());
  estado.emissoes.push({ corpo, chave: requisicao.headers()['idempotency-key'] ?? '' });
  if (corpo.revisao !== estado.rascunho.revisao) return responder(rota, 409, { detail: 'A revisão da DOF mudou.' });
  if (!estado.conferido && (!corpo.provaRelatorio || corpo.revisaoConfirmada !== true)) {
    return responder(rota, 400, { detail: 'Revise a prévia e confirme antes de emitir.' });
  }
  if (estado.adiarEmissao) {
    await new Promise<void>((resolve) => {
      estado.liberarEmissao = resolve;
    });
  }
  estado.escritas += 1;
  return responder(rota, 200, situacaoEmissao(estado));
}

export async function responderEmissao(contexto: ContextoRota) {
  const { rota, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/emissoes/${emissaoOrigemId}` && metodo === 'GET')) return PROXIMA;
  return responder(rota, 200, situacaoEmissao(estado));
}

export async function confirmarInicio(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/confirmar-inicio` && metodo === 'POST' && estado.rascunho))
    return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  const dados = confirmarInicioDofSchema.parse(requisicao.postDataJSON());
  if (
    estado.conflito ||
    dados.revisao !== estado.rascunho.revisao ||
    estado.rascunho.encaminhamento ||
    estado.admissao !== estado.rascunho.resultado.admissaoConsiderada
  ) {
    return responder(rota, 409, { detail: 'O rascunho ou a admissão mudou; reabra antes de confirmar.' });
  }
  if (estado.rascunho.entrada.inicio >= estado.rascunho.resultado.admissaoConsiderada) {
    return responder(rota, 400, { detail: 'Este rascunho não possui início ajustado.' });
  }
  estado.rascunho = {
    ...estado.rascunho,
    revisao: estado.rascunho.revisao + 1,
    atualizadoEm: new Date().toISOString(),
    inicioAjustadoConfirmado: true,
  };
  estado.escritas += 1;
  return responder(rota, 201, estado.rascunho);
}

export async function encaminharRascunho(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/encaminhar` && metodo === 'POST' && estado.rascunho))
    return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  const dados = encaminharRascunhoDofSchema.parse(requisicao.postDataJSON());
  if (estado.conflito || dados.revisao !== estado.rascunho.revisao || estado.rascunho.encaminhamento) {
    return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
  }
  const destinatarioNome = coordenadoresAtivos[dados.destinatarioId];
  if (!destinatarioNome) {
    return responder(rota, 400, { detail: 'Selecione um coordenador ativo.' });
  }
  estado.rascunho = {
    ...estado.rascunho,
    revisao: estado.rascunho.revisao + 1,
    atualizadoEm: new Date().toISOString(),
    encaminhamento: {
      destinatarioId: dados.destinatarioId,
      destinatarioNome,
      destinatarioDisponivel: true,
      encaminhadoEm: new Date().toISOString(),
    },
  };
  estado.escritas += 1;
  return responder(rota, 201, estado.rascunho);
}

export async function recolherRascunho(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/recolher` && metodo === 'POST' && estado.rascunho))
    return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  const dados = recolherRascunhoDofSchema.parse(requisicao.postDataJSON());
  if (estado.conflito || dados.revisao !== estado.rascunho.revisao || !estado.rascunho.encaminhamento) {
    return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
  }
  estado.rascunho = {
    ...estado.rascunho,
    revisao: estado.rascunho.revisao + 1,
    atualizadoEm: new Date().toISOString(),
    encaminhamento: null,
  };
  estado.escritas += 1;
  return responder(rota, 201, estado.rascunho);
}

export async function devolverRascunho(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/devolver` && metodo === 'POST' && estado.rascunho))
    return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  const dados = devolverRascunhoDofSchema.parse(requisicao.postDataJSON());
  if (
    estado.papel !== 'coordenador' ||
    estado.autorId === usuarioAtual(estado) ||
    estado.rascunho.encaminhamento?.destinatarioId !== usuarioAtual(estado)
  ) {
    return responder(rota, 404, { detail: 'Rascunho não encontrado.' });
  }
  if (estado.conflito || dados.revisao !== estado.rascunho.revisao) {
    return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
  }
  const devolvidoEm = new Date().toISOString();
  estado.devolucao = { coordenadorNome: 'Coordenador Ficticio', devolvidoEm, motivo: dados.motivo };
  estado.rascunho = {
    ...estado.rascunho,
    revisao: estado.rascunho.revisao + 1,
    atualizadoEm: devolvidoEm,
    encaminhamento: null,
  };
  estado.escritas += 1;
  return responder(rota, 201, { documentoId, revisao: estado.rascunho.revisao, devolvidoEm });
}
