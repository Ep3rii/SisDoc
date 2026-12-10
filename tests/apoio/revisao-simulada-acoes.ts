// Ações da revisão simulada (POST de documento) e a situação da emissão (GET emissoes/:id). O admin recebe 403 antes
// de qualquer ação; as recusas e as quedas de conexão programadas pelo teste valem uma vez cada.
import { documentoDaRota, type ContextoRevisao, type Tratado } from './revisao-simulada-rotas';
import {
  agora,
  emissaoId,
  NOMES_USUARIO,
  previaDtc,
  prova,
  provaRelatorio,
  responder,
  situacaoEmissao,
  type DocSimulado,
} from './revisao-simulada-respostas';

type Corpo = Record<string, unknown>;

function emitir({ estado, rota, requisicao }: ContextoRevisao, doc: DocSimulado, corpo: Corpo): Tratado {
  if (estado.falharRede.has(doc.id)) {
    estado.falharRede.delete(doc.id);
    estado.emissoes.push({ id: doc.id, chave: requisicao.headers()['idempotency-key'] ?? '', corpo });
    return { resposta: rota.abort('failed') };
  }
  estado.emissoes.push({ id: doc.id, chave: requisicao.headers()['idempotency-key'] ?? '', corpo });
  if (estado.fonteOcupada.has(doc.id)) {
    estado.fonteOcupada.delete(doc.id);
    return {
      resposta: responder(rota, 409, { detail: 'A fonte está sendo atualizada. Aguarde e tente emitir novamente.' }),
    };
  }
  if (estado.emitidoPorOutro.has(doc.id)) {
    doc.situacao = 'emitida';
    return { resposta: responder(rota, 409, { detail: 'O documento já foi emitido ou mudou de situação.' }) };
  }
  if (doc.modeloSemAprovacao) {
    return {
      resposta: responder(rota, 409, {
        detail: 'Emissão operacional bloqueada: regra/template provisórios ainda não aprovados.',
      }),
    };
  }
  if (corpo.revisao !== doc.revisao || corpo.provaFonte !== prova(doc))
    return { resposta: responder(rota, 409, { detail: 'A revisão mudou.' }) };
  if (
    doc.situacao !== 'conferidas' &&
    (corpo.revisaoConfirmada !== true || (doc.tipo === 'DOF' && corpo.provaRelatorio !== provaRelatorio(doc)))
  ) {
    return { resposta: responder(rota, 400, { detail: 'Revise a prévia e confirme antes de emitir.' }) };
  }
  const direta = doc.situacao !== 'conferidas';
  doc.situacao = 'emitida';
  return { resposta: responder(rota, 200, situacaoEmissao(estado, doc, direta ? 'sem_conferencia' : 'coordenador')) };
}

function conferir({ estado, rota }: ContextoRevisao, doc: DocSimulado, corpo: Corpo, base: string): Tratado {
  estado.conferencias.push({ id: doc.id, corpo });
  if (
    corpo.revisao !== doc.revisao ||
    corpo.provaFonte !== prova(doc) ||
    (doc.tipo === 'DOF' && corpo.provaRelatorio !== provaRelatorio(doc))
  )
    return { resposta: responder(rota, 409, { detail: 'A fonte mudou.' }) };
  doc.revisao += 1;
  doc.situacao = 'conferidas';
  doc.conferidoPorNome = NOMES_USUARIO[estado.papel];
  return {
    resposta: responder(
      rota,
      base === 'dtc' ? 200 : 201,
      base === 'dtc'
        ? { documentoId: doc.id, revisao: doc.revisao, status: 'conferido' }
        : { documentoId: doc.id, revisao: doc.revisao, status: 'conferido', conferidoEm: agora },
    ),
  };
}

function devolver(contexto: ContextoRevisao, doc: DocSimulado, corpo: Corpo, base: string, acao: string): Tratado {
  const { estado, rota } = contexto;
  if (corpo.revisao !== doc.revisao) return { resposta: responder(rota, 409, { detail: 'A revisão mudou.' }) };
  if (estado.falharRedeDevolucao.has(doc.id)) {
    estado.falharRedeDevolucao.delete(doc.id);
    return { resposta: rota.abort('failed') };
  }
  estado.devolucoes.push({ id: doc.id, rota: acao, motivo: String(corpo.motivo) });
  doc.revisao += 1;
  doc.situacao = 'devolvidas';
  doc.destinatarioId = null;
  doc.conferidoPorNome = null;
  if (base === 'dtc' && acao === 'devolver-encaminhamento')
    return { resposta: responder(rota, 200, { ...previaDtc(doc).documento, status: 'rascunho' }) };
  if (base === 'dtc')
    return { resposta: responder(rota, 200, { documentoId: doc.id, revisao: doc.revisao, status: 'rascunho' }) };
  return {
    resposta: responder(
      rota,
      201,
      acao === 'devolver'
        ? { documentoId: doc.id, revisao: doc.revisao, devolvidoEm: agora }
        : { documentoId: doc.id, revisao: doc.revisao, status: 'rascunho', devolvidoEm: agora },
    ),
  };
}

/** POST de documento: emitir, conferir e as três formas de devolver. */
export function responderAcaoDeDocumento(contexto: ContextoRevisao): Tratado {
  const { estado, rota, requisicao, metodo, caminho } = contexto;
  const { base, doc, acao } = documentoDaRota(estado, caminho);
  if (!base || !doc || metodo !== 'POST') return undefined;
  const corpo = (requisicao.postDataJSON() ?? {}) as Corpo;
  if (estado.papel === 'admin')
    return { resposta: responder(rota, 403, { detail: 'Seu perfil não permite esta ação.' }) };
  if (acao === 'emitir') return emitir(contexto, doc, corpo);
  if (acao === 'conferir') return conferir(contexto, doc, corpo, base);
  if (acao === 'devolver' || acao === 'devolver-conferido' || acao === 'devolver-encaminhamento')
    return devolver(contexto, doc, corpo, base, acao);
  return undefined;
}

export function responderSituacaoDaEmissao({ estado, rota, metodo, caminho }: ContextoRevisao): Tratado {
  const emissao = /^emissoes\/(eeeeeeee-[0-9a-f-]+)$/.exec(caminho);
  if (!emissao || metodo !== 'GET') return undefined;
  const emitido = estado.docs.find((doc) => emissaoId(doc.n) === emissao[1]);
  if (!emitido) return undefined;
  return { resposta: responder(rota, 200, situacaoEmissao(estado, emitido)) };
}
