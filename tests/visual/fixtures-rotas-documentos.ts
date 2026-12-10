// Respondedores de documentos, administração e emissões da API fictícia de simular(), na ordem da cadeia
// original: '/dados-previa' antes de '/dados-previa-conferida' e a última devolução da DTC antes da geral.
import { semCampos } from '../apoio/objetos';
import { agora, documentoId, dof, fonte, nomes, pessoaId, previaDtc, uuid, vinculoId } from './fixtures-documentos';
import { acoesLista, auditoriaVisual, emissaoVisual } from './fixtures-paineis';
import { ok, type ContextoRota, type RespostaSimulada } from './fixtures-rotas';

/** Campos da linha de "Documentos emitidos" que a situação de uma emissão recém-feita não traz. */
const CAMPOS_SO_DA_LISTA = [
  'nome',
  'matricula',
  'revisao',
  'podeCopiar',
  'podeCancelar',
  'podeBaixar',
  'podeExcluir',
  'exclusaoEmAndamento',
] as const;
const PDF_QUE_FALHOU = {
  status: 'falhou',
  tentativas: 1,
  erro: 'Falha fictícia na geração do PDF.',
  disponivel: false,
};

function listaDeDocumentos({ url, config, opcoes, lista, count, longo }: ContextoRota) {
  const aba = url.searchParams.get('aba') ?? 'rascunhos';
  const grupo = url.searchParams.get('grupo');
  const tipo = grupo === 'DTC' ? (opcoes.tipo ?? 'DTC_IPAM') : 'DOF';
  return {
    itens: lista((i) => ({
      id: i ? uuid(i) : documentoId,
      pessoaId,
      vinculoId,
      tipo,
      nome: nomes(config),
      matricula: `15-${i + 1}`,
      numeroVinculo: 1,
      autorNome: 'Autor fictício',
      situacao: aba,
      revisao: 1,
      atualizadoEm: agora,
      somenteLeitura: config.perfil === 'admin' || (aba === 'encaminhadas' && config.perfil === 'coordenador'),
      acoes: acoesLista(config, grupo === 'DTC' ? 'DTC' : 'DOF', aba),
      // Campos da fatia 5 (contracts/listas-documentos.md §1): quem devolveu e quando (sem o motivo), destinatário,
      // conferência literal e elegibilidade da emissão; o segundo item conferido mostra o selo "Dados mudaram: devolver".
      encaminhamento:
        aba === 'encaminhadas' ? { destinatarioNome: 'Coordenador fictício', encaminhadoEm: agora } : null,
      devolucao: aba === 'devolvidas' ? { devolvidoPorNome: 'Coordenador fictício', devolvidoEm: agora } : null,
      conferencia:
        aba === 'conferidas' ? { conferidoPorNome: 'Conferente fictício', conferidoEm: agora, peloAutor: false } : null,
      emissao:
        aba === 'conferidas'
          ? i === 1
            ? { elegivel: false, motivo: 'dados_mudaram' }
            : { elegivel: true, motivo: null }
          : null,
    })),
    contagens: { rascunhos: count, encaminhadas: count, devolvidas: count, conferidas: count },
    total: count + (longo ? 1 : 0),
    totalPaginas: longo ? 2 : count ? 1 : 0,
    pagina: 1,
  };
}

/** Listas, documento, prévias, devoluções, coordenadores e pré-conferência. */
export function responderDocumentos(contexto: ContextoRota): RespostaSimulada | undefined {
  const { p, config, opcoes } = contexto;
  if (p === 'documentos/lista') return ok(listaDeDocumentos(contexto));
  if (p === `documentos/${documentoId}`) return ok(dof(config));
  if (p.endsWith('/dados-previa')) return ok(fonte(config));
  if (p.endsWith('/dados-previa-conferida')) {
    return ok({
      documentoId,
      revisao: 1,
      status: 'conferido',
      nome: nomes(config),
      matricula: '15-1',
      resultado: dof(config).resultado,
      blocos: [],
      processo: '1234/2026',
      fonte: fonte(config),
      fonteSelecionadaAlterada: false,
    });
  }
  if (p.startsWith('dtc/') && p.endsWith('/ultima-devolucao')) {
    return ok({
      documentoId,
      revisao: 1,
      devolucao: opcoes.devolvida
        ? {
            devolvidoPorNome: 'Coordenador fictício',
            devolvidoEm: agora,
            origem: 'conferida',
            motivo: 'Corrigir o período de 2021: faltam as licenças registradas na ficha funcional.',
          }
        : null,
    });
  }
  if (p.endsWith('/ultima-devolucao')) return ok({ documentoId, revisao: 1, devolucao: null });
  if (p === 'documentos/coordenadores') {
    return ok({
      itens: [{ id: uuid(60), nome: 'Coordenador fictício', matricula: 'COORD-FICTICIO' }],
      proximoCursor: null,
    });
  }
  if (p.endsWith('/preconferencia')) {
    return ok({
      documentoId,
      revisao: 1,
      verificadoEm: agora,
      status: 'nao_conferido',
      conferenciaDisponivel: true,
      fontePreviaValidada: true,
      provaRelatorio: 'c'.repeat(64),
      bloqueios: [],
      avisos: [],
    });
  }
  if (p.startsWith('dtc/') && p.endsWith('/previa')) {
    return ok(previaDtc(config, opcoes.tipo ?? 'DTC_IPAM', opcoes.conferida ?? false, opcoes.encaminhada ?? false));
  }
  return undefined;
}

/** Usuários, auditoria e cargas da administração. */
export function responderAdministracao({ p, config, lista, longo }: ContextoRota): RespostaSimulada | undefined {
  if (p === 'admin/usuarios') {
    return ok({
      itens: lista((i) => ({
        id: uuid(i),
        matricula: `VISUAL-${i}`,
        nome: nomes(config),
        email: null,
        papel: i ? 'analista' : 'admin',
        ativo: i % 2 === 0,
        trocaSenhaObrigatoria: true,
      })),
      proximoCursor: longo ? uuid(51) : null,
    });
  }
  if (p === 'admin/auditoria') {
    return ok({ itens: lista((i) => auditoriaVisual(config, i)), proximoCursor: longo ? '1' : null });
  }
  if (p === 'admin/cargas') {
    return ok({
      itens: lista((i) => ({
        id: uuid(i),
        canal: i % 2 ? 'api' : 'arquivo',
        modo: i % 2 ? 'incremental' : 'completa',
        situacao: i % 2 ? 'falhou' : 'gravada',
        usuario: nomes(config),
        iniciadaEm: agora,
        concluidaEm: agora,
        desfeitaEm: null,
        contagens: { pessoa: { linhas: 51, incluir: 2, alterar: 1, inalteradas: 48, rejeitadas: 0, divergentes: 0 } },
        podeDesfazer: i % 2 === 0,
      })),
      proximoCursor: longo ? uuid(51) : null,
    });
  }
  return undefined;
}

/** Fatia 11: emissão pela revisão ou pela fila (POST .../emitir) e a situação do PDF acompanhada depois (GET emissoes/:id). */
export function responderEmissoes(contexto: ContextoRota): RespostaSimulada | undefined {
  const { p, metodo, config, opcoes, lista, count, longo } = contexto;
  if (metodo === 'POST' && /^(documentos|dtc)\/[0-9a-f-]{36}\/emitir$/.test(p)) {
    const documento = p.split('/')[1];
    const emitida = {
      ...emissaoVisual(config, 0),
      documentoId: documento,
      emissaoId: uuid(90),
      status: 'emitido',
      canceladoEm: null,
      pdf: PDF_QUE_FALHOU,
    };
    return ok(semCampos(emitida, CAMPOS_SO_DA_LISTA));
  }
  if (p === `emissoes/${uuid(90)}`) {
    return ok({
      ...semCampos(emissaoVisual(config, 0), CAMPOS_SO_DA_LISTA),
      emissaoId: uuid(90),
      status: 'emitido',
      canceladoEm: null,
      pdf: PDF_QUE_FALHOU,
    });
  }
  if (p === 'emissoes') {
    return ok({
      itens: lista((i) => emissaoVisual(config, i, opcoes.exclusaoEmAndamento ?? false), longo ? 25 : count),
      proximoCursor: longo ? uuid(24) : null,
    });
  }
  return undefined;
}
