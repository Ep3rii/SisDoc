// Leitura do documento, da última devolução, dos dados da prévia e da preconferência na API sintética.
// Cada tratador devolve PROXIMA quando a rota não é dele; a ordem da cadeia está em rascunhos-simulacao.ts.
import {
  documentoId,
  nome,
  matricula,
  fonteSintetica,
  responder,
  usuarioAtual,
  provaRelatorio,
  PROXIMA,
  type ContextoRota,
} from './rascunhos-dados.js';
import { verificarVariaveisDof } from '@sisdoc/templates';

export async function responderDocumento(contexto: ContextoRota) {
  const { rota, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}` && metodo === 'GET' && estado.rascunho && !estado.conferido))
    return PROXIMA;
  // Como a API: o admin lê tudo; o rascunho não encaminhado é compartilhado entre os perfis de edição.
  if (
    estado.papel !== 'admin' &&
    estado.autorId !== usuarioAtual(estado) &&
    estado.rascunho.encaminhamento &&
    estado.rascunho.encaminhamento.destinatarioId !== usuarioAtual(estado)
  ) {
    return responder(rota, 404, { detail: 'Rascunho não encontrado.' });
  }
  return responder(rota, 200, { ...estado.rascunho, admissao: estado.admissao });
}

export async function responderUltimaDevolucao(contexto: ContextoRota) {
  const { rota, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/ultima-devolucao` && metodo === 'GET' && estado.rascunho))
    return PROXIMA;
  if (estado.autorId !== usuarioAtual(estado) && (estado.papel === 'admin' || estado.rascunho.encaminhamento)) {
    return responder(rota, 404, { detail: 'Rascunho não encontrado.' });
  }
  if (estado.falhaConsultaDevolucao) return responder(rota, 503, { detail: 'Falha sintética de devolução.' });
  const resposta = { documentoId, revisao: estado.rascunho.revisao, devolucao: estado.devolucao };
  if (estado.adiarConsultaDevolucao) {
    await new Promise<void>((resolve) => {
      estado.liberarConsultaDevolucao = resolve;
    });
  }
  return responder(rota, 200, resposta);
}

export async function responderDadosPrevia(contexto: ContextoRota) {
  const { rota, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/dados-previa` && metodo === 'GET' && estado.rascunho))
    return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  estado.previas += 1;
  const fonte = fonteSintetica(estado.rascunho, estado.admissao, estado.revisaoFonte);
  if (estado.adiarPrevia) {
    await new Promise<void>((resolve) => {
      estado.liberarPrevia = resolve;
    });
  }
  return responder(rota, 200, fonte);
}

export async function responderDadosPreviaConferida(contexto: ContextoRota) {
  const { rota, metodo, caminho, estado } = contexto;
  if (!(
    caminho === `/api/v1/documentos/${documentoId}/dados-previa-conferida` &&
    metodo === 'GET' &&
    estado.conferido &&
    estado.rascunho
  ))
    return PROXIMA;
  if (estado.falhaPreviaConferida) return responder(rota, 503, { detail: 'Falha sintética de prévia.' });
  const revisao = estado.rascunho.revisao + (estado.revisaoPreviaInvalida ? 1 : 0);
  const fonte = fonteSintetica({ ...estado.rascunho, revisao }, estado.admissao, estado.revisaoFonte);
  return responder(rota, 200, {
    documentoId,
    revisao,
    status: 'conferido',
    nome,
    matricula,
    resultado: estado.rascunho.resultado,
    blocos: estado.rascunho.blocos,
    processo: estado.rascunho.processo,
    fonte,
    fonteSelecionadaAlterada: estado.conferido.revisaoFonte !== estado.revisaoFonte,
  });
}

export async function responderPreconferencia(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/preconferencia` && metodo === 'GET' && estado.rascunho))
    return PROXIMA;
  const provaFonte = requisicao.headers()['x-sisdoc-fonte-dof'];
  const fonte = fonteSintetica(estado.rascunho, estado.admissao, estado.revisaoFonte);
  if (provaFonte !== undefined && provaFonte !== fonte.provaFonte) {
    return responder(rota, 409, {
      detail: 'A fonte ou a revisão do rascunho mudou desde a prévia. Feche e reabra a prévia antes de verificar.',
    });
  }
  const variaveis = verificarVariaveisDof({
    ...estado.rascunho,
    fonte,
  });
  const resposta = {
    documentoId,
    revisao: estado.rascunho.revisao,
    verificadoEm: new Date().toISOString(),
    status: 'nao_conferido',
    conferenciaDisponivel: true,
    fontePreviaValidada: provaFonte !== undefined,
    provaRelatorio: provaFonte === undefined ? null : provaRelatorio(estado),
    bloqueios: [
      ...(!estado.rascunho.processo ? [{ codigo: 'processo_ausente', mensagem: 'Informe o número do processo.' }] : []),
      ...(variaveis.indisponiveis.length
        ? [{ codigo: 'variaveis_ausentes', mensagem: 'Há variáveis indisponíveis.' }]
        : []),
      ...(variaveis.malformadas ? [{ codigo: 'variaveis_malformadas', mensagem: 'Há expressões malformadas.' }] : []),
      ...(estado.rascunho.entrada.inicio < estado.rascunho.resultado.admissaoConsiderada &&
      !estado.rascunho.inicioAjustadoConfirmado
        ? [{ codigo: 'inicio_ajustado_sem_confirmacao', mensagem: 'Confirme o ajuste do início.' }]
        : []),
    ],
    avisos: [
      { codigo: 'aprovacao_modelo_nao_verificada', mensagem: 'A aprovação do modelo ainda não foi verificada.' },
      { codigo: 'regra_provisoria', mensagem: 'A regra é provisória.' },
    ],
  };
  if (estado.adiarPreconferencia) {
    await new Promise<void>((resolve) => {
      estado.liberarPreconferencia = resolve;
    });
  }
  return responder(rota, 200, resposta);
}
