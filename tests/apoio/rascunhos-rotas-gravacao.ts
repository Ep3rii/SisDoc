// Criação, blocos, processo, gravação única, PATCH legado e cópia na API sintética de rascunhos.
// Cada tratador devolve PROXIMA quando a rota não é dele; a ordem da cadeia está em rascunhos-simulacao.ts.
import {
  pessoaId,
  vinculoId,
  documentoId,
  documentoOrigemId,
  emissaoOrigemId,
  nome,
  matricula,
  resultadoSintetico,
  responder,
  usuarioAtual,
  PROXIMA,
  anosRemovidosConfirmados,
  type ContextoRota,
} from './rascunhos-dados.js';
import {
  atualizarRascunhoDofSchema,
  atualizarBlocosDofSchema,
  atualizarProcessoDofSchema,
  processoCorrespondeMascara,
  criarRascunhoDofSchema,
  salvarRascunhoDofSchema,
  solicitarCalculoDofSchema,
  type RascunhoDof,
  type SalvarRascunhoDof,
} from '@sisdoc/contratos';

export async function criarRascunho(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === '/api/v1/documentos' && metodo === 'POST')) return PROXIMA;
  estado.ultimaCriacao = requisicao.postDataJSON() as Record<string, unknown>;
  const dados = criarRascunhoDofSchema.parse(estado.ultimaCriacao);
  if (!estado.admissao || estado.admissao !== dados.admissaoEsperada) {
    return responder(rota, 409, { detail: 'A admissão do vínculo mudou.' });
  }
  if (dados.processo && !processoCorrespondeMascara(dados.processo, '####/####')) {
    return responder(rota, 400, { detail: 'O número do processo não corresponde às máscaras configuradas.' });
  }
  const agora = new Date().toISOString();
  estado.rascunho = {
    id: documentoId,
    pessoaId,
    vinculoId,
    nome,
    matricula,
    admissao: estado.admissao,
    revisao: 1,
    criadoEm: agora,
    atualizadoEm: agora,
    status: 'rascunho',
    entrada: dados.calculo,
    resultado: resultadoSintetico(dados.calculo, estado.admissao),
    inicioAjustadoConfirmado: false,
    blocos: dados.blocos ?? [],
    processo: dados.processo ?? null,
    mascarasProcesso: ['####/####'],
    encaminhamento: null,
  };
  estado.autorId = usuarioAtual(estado);
  estado.escritas += 1;
  return responder(rota, 201, estado.rascunho);
}

export async function salvarBlocos(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/blocos` && metodo === 'PATCH' && estado.rascunho))
    return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  const dados = atualizarBlocosDofSchema.parse(requisicao.postDataJSON());
  if (estado.conflito || dados.revisao !== estado.rascunho.revisao || estado.rascunho.encaminhamento) {
    return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
  }
  estado.rascunho = {
    ...estado.rascunho,
    revisao: estado.rascunho.revisao + 1,
    atualizadoEm: new Date().toISOString(),
    blocos: dados.blocos,
  };
  estado.escritas += 1;
  return responder(rota, 200, estado.rascunho);
}

export async function salvarProcesso(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/processo` && metodo === 'PATCH' && estado.rascunho))
    return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  const dados = atualizarProcessoDofSchema.parse(requisicao.postDataJSON());
  if (estado.conflito || dados.revisao !== estado.rascunho.revisao || estado.rascunho.encaminhamento) {
    return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
  }
  const processoNovo = dados.processo;
  if (
    processoNovo !== null &&
    !estado.rascunho.mascarasProcesso.some((mascara) => processoCorrespondeMascara(processoNovo, mascara))
  ) {
    return responder(rota, 400, { detail: 'O número do processo não corresponde às máscaras configuradas.' });
  }
  estado.rascunho = {
    ...estado.rascunho,
    revisao: estado.rascunho.revisao + 1,
    atualizadoEm: new Date().toISOString(),
    processo: dados.processo,
  };
  estado.escritas += 1;
  return responder(rota, 200, estado.rascunho);
}

/** Rascunho montado aos poucos pela gravação única e as seções que mudaram, na ordem. */
type Alteracao = { novo: RascunhoDof; secoes: string[] };
type Recusa = { status: number; detail: string };

/** Seção do cálculo: admissão igual à esperada e anos removidos confirmados; só entra se o cálculo mudou. */
function alterarCalculo(
  estado: ContextoRota['estado'],
  rascunho: RascunhoDof,
  dados: SalvarRascunhoDof,
  alteracao: Alteracao,
): Recusa | null {
  if (!dados.calculo) return null;
  if (!estado.admissao || estado.admissao !== dados.admissaoEsperada) {
    return { status: 409, detail: 'A admissão do vínculo mudou.' };
  }
  const confirmados = anosRemovidosConfirmados(
    rascunho.entrada.anos,
    dados.calculo.anos,
    dados.anosRemovidosConfirmados,
  );
  if (!confirmados) {
    return { status: 400, detail: 'Confirme explicitamente todos os anos removidos do rascunho.' };
  }
  if (JSON.stringify(dados.calculo) !== JSON.stringify(rascunho.entrada)) {
    estado.anosConfirmados = confirmados;
    alteracao.novo = {
      ...alteracao.novo,
      admissao: estado.admissao,
      entrada: dados.calculo,
      resultado: resultadoSintetico(dados.calculo, estado.admissao),
      inicioAjustadoConfirmado: false,
    };
    alteracao.secoes.push('calculo');
  }
  return null;
}

/** Seções de blocos e de processo; o processo novo precisa corresponder a uma das máscaras do rascunho. */
function alterarBlocosEProcesso(rascunho: RascunhoDof, dados: SalvarRascunhoDof, alteracao: Alteracao): Recusa | null {
  if (dados.blocos && JSON.stringify(dados.blocos) !== JSON.stringify(rascunho.blocos)) {
    alteracao.novo = { ...alteracao.novo, blocos: dados.blocos };
    alteracao.secoes.push('blocos');
  }
  if (dados.processo !== undefined && dados.processo !== rascunho.processo) {
    const processoNovo = dados.processo;
    if (
      processoNovo !== null &&
      !rascunho.mascarasProcesso.some((mascara) => processoCorrespondeMascara(processoNovo, mascara))
    ) {
      return { status: 400, detail: 'O número do processo não corresponde às máscaras configuradas.' };
    }
    alteracao.novo = { ...alteracao.novo, processo: processoNovo };
    alteracao.secoes.push('processo');
  }
  return null;
}

/** Gravação única da fatia 10 (PATCH /completo): só as seções que mudaram. */
export async function salvarCompleto(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}/completo` && metodo === 'PATCH' && estado.rascunho))
    return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  const corpo = requisicao.postDataJSON() as Record<string, unknown>;
  const dados = salvarRascunhoDofSchema.safeParse(corpo);
  if (!dados.success) return responder(rota, 400, { detail: dados.error.issues[0]?.message ?? 'Inválido.' });
  if (estado.conflito || dados.data.revisao !== estado.rascunho.revisao) {
    return responder(rota, 409, {
      detail: 'O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.',
    });
  }
  if (estado.rascunho.encaminhamento)
    return responder(rota, 409, { detail: 'Recolha o encaminhamento antes de editar o rascunho.' });
  const alteracao: Alteracao = { novo: { ...estado.rascunho }, secoes: [] };
  const recusa =
    alterarCalculo(estado, estado.rascunho, dados.data, alteracao) ??
    alterarBlocosEProcesso(estado.rascunho, dados.data, alteracao);
  if (recusa) return responder(rota, recusa.status, { detail: recusa.detail });
  const { novo, secoes } = alteracao;
  if (!secoes.length) return responder(rota, 409, { detail: 'Nenhuma alteração foi identificada no rascunho.' });
  const salvoEm = new Date().toISOString();
  estado.rascunho = { ...novo, revisao: estado.rascunho.revisao + 1, atualizadoEm: salvoEm };
  estado.gravacoes.push(corpo);
  estado.escritas += 1;
  return responder(rota, 200, {
    documentoId,
    revisao: estado.rascunho.revisao,
    salvoEm,
    secoesAlteradas: secoes,
  });
}

/** PATCH legado do cálculo, anterior à gravação única. */
export async function salvarCalculoLegado(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoId}` && metodo === 'PATCH' && estado.rascunho)) return PROXIMA;
  if (estado.falhaRede) return rota.abort('failed');
  const dados = atualizarRascunhoDofSchema.parse(requisicao.postDataJSON());
  if (estado.conflito || dados.revisao !== estado.rascunho.revisao || estado.rascunho.encaminhamento) {
    return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
  }
  if (!estado.admissao || estado.admissao !== dados.admissaoEsperada) {
    return responder(rota, 409, { detail: 'A admissão do vínculo mudou.' });
  }
  const confirmados = anosRemovidosConfirmados(
    estado.rascunho.entrada.anos,
    dados.calculo.anos,
    dados.anosRemovidosConfirmados,
  );
  if (!confirmados) {
    return responder(rota, 400, { detail: 'Confirme explicitamente todos os anos removidos do rascunho.' });
  }
  estado.anosConfirmados = confirmados;
  estado.rascunho = {
    ...estado.rascunho,
    admissao: estado.admissao,
    revisao: estado.rascunho.revisao + 1,
    atualizadoEm: new Date().toISOString(),
    entrada: dados.calculo,
    resultado: resultadoSintetico(dados.calculo, estado.admissao),
    inicioAjustadoConfirmado: false,
  };
  estado.escritas += 1;
  return responder(rota, 200, estado.rascunho);
}

/** Cópia da emissão de origem como rascunho novo. */
export async function copiarEmissao(contexto: ContextoRota) {
  const { rota, metodo, caminho, estado } = contexto;
  if (!(caminho === `/api/v1/documentos/${documentoOrigemId}/copia` && metodo === 'POST')) return PROXIMA;
  if (!estado.admissao) return responder(rota, 400, { detail: 'Admissão ausente na fixture.' });
  const calculo = solicitarCalculoDofSchema.parse({
    pessoaId,
    vinculoId,
    inicio: estado.admissao,
    fim: `${estado.admissao.slice(0, 4)}-12-31`,
    confirmacaoDados: true,
    anos: [
      {
        ano: Number(estado.admissao.slice(0, 4)),
        abrangencia: estado.admissao.endsWith('-01-01') ? 'ano_civil' : 'intervalo_declarado',
        faltas: 0,
        ts: 0,
        pf: 0,
        ip: 0,
        outros: 0,
        pb: 0,
        pv: 0,
        licencaPremio: 0,
      },
    ],
  });
  const agora = new Date().toISOString();
  estado.rascunho = {
    id: documentoId,
    pessoaId,
    vinculoId,
    nome,
    matricula,
    admissao: estado.admissao,
    revisao: 1,
    criadoEm: agora,
    atualizadoEm: agora,
    status: 'rascunho',
    entrada: calculo,
    resultado: resultadoSintetico(calculo, estado.admissao),
    inicioAjustadoConfirmado: false,
    blocos: [],
    processo: null,
    mascarasProcesso: ['####/####'],
    encaminhamento: null,
  };
  estado.autorId = usuarioAtual(estado);
  estado.escritas += 1;
  return responder(rota, 201, { documentoId, revisao: 1, origemEmissaoId: emissaoOrigemId });
}
