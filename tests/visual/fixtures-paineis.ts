import { perfilPermiteAcao } from '@sisdoc/contratos';
import { agora, documentoId, nomes, quantidade, usuarioId, uuid } from './fixtures-documentos';
import type { ConfiguracaoVisual } from './tipos';

/**
 * Ações do Histórico pela matriz real de perfis (R12; mesma regra de `acoesDaEmissao` em
 * apps/api/src/documentos/situacao-emissao.ts): a fixture não inventa permissão. O escopo simulado é
 * o próprio, então o usuário participa da emissão e a vê (`podeVerEmissao`: participa e consulta
 * emissões, ou consulta histórico de terceiros); baixar exige ainda o PDF disponível.
 */
export function acoesHistorico(config: ConfiguracaoVisual, status: 'emitido' | 'cancelado', pdfDisponivel: boolean) {
  if (config.perfil === 'sem-login')
    return { podeCopiar: false, podeCancelar: false, podeBaixar: false, podeExcluir: false };
  const ve =
    perfilPermiteAcao(config.perfil, 'consultar_emissoes') || perfilPermiteAcao(config.perfil, 'historico_terceiros');
  return {
    podeCopiar: perfilPermiteAcao(config.perfil, 'criar_rascunho'),
    podeCancelar: status === 'emitido' && perfilPermiteAcao(config.perfil, 'cancelar_emitido'),
    podeBaixar: ve && pdfDisponivel,
    podeExcluir: perfilPermiteAcao(config.perfil, 'administrar_documentos'),
  };
}

/**
 * Ações por item da lista com a matriz única de @sisdoc/contratos e a mesma regra de linha da API
 * (contracts/listas-documentos.md §1-§2). Nas capturas, o usuário é o autor dos documentos, exceto o
 * coordenador na aba Encaminhadas, que os recebe como destinatário (DOF e, desde a fatia 3, DTC).
 * O admin só consulta (todas falsas).
 */
export function acoesLista(config: ConfiguracaoVisual, grupo: 'DOF' | 'DTC', aba: string) {
  const perfil = config.perfil;
  if (perfil === 'sem-login')
    return { editar: false, conferir: false, devolver: false, emitir: false, retirarEncaminhamento: false };
  const pode = (acao: Parameters<typeof perfilPermiteAcao>[1]) => perfilPermiteAcao(perfil, acao);
  const destinatario = aba === 'encaminhadas' && perfil === 'coordenador';
  const autor = !destinatario;
  if (aba === 'conferidas') {
    return {
      editar: false,
      conferir: false,
      devolver: pode('receber_encaminhamento') && (grupo === 'DTC' || autor),
      emitir: pode('emitir'),
      retirarEncaminhamento: false,
    };
  }
  if (aba === 'encaminhadas') {
    // Na DTC encaminhada, o autor só retira o encaminhamento; na DOF, o autor ainda pode conferir.
    return {
      editar: false,
      conferir: pode('conferir') && (destinatario || (grupo === 'DOF' && autor)),
      devolver: pode('receber_encaminhamento') && destinatario,
      emitir: pode('emitir') && destinatario,
      retirarEncaminhamento: pode('editar_rascunho') && autor,
    };
  }
  return {
    editar: pode('editar_rascunho'),
    conferir: pode('conferir') && autor,
    devolver: false,
    emitir: pode('emitir') && autor,
    retirarEncaminhamento: false,
  };
}

/**
 * Registro fictício de histórico conforme a consulta (fatia 7): funcional com férias e faltas (campos próprios de cada
 * tipo) ou financeiro do grupo pedido (`tipoRegistro`), com valor em texto como a API devolve.
 */
export function registroReferencia(
  consulta: URLSearchParams,
  i: number,
  config: ConfiguracaoVisual,
): Record<string, string | null> {
  const descricao =
    config.estado === 'texto-longo'
      ? 'Registro fictício com descrição extensa para conferir a quebra de linha dentro da célula da tabela do histórico'
      : 'Registro fictício';
  const ano = 2020 + i;
  if (consulta.get('tipo') === 'historico_financeiro') {
    return {
      tipo: consulta.get('tipoRegistro') ?? 'SALARIO',
      data_inicio: `${ano}-01-01`,
      data_fim: `${ano}-12-31`,
      referencia: 'R1',
      vigencia_tabela: null,
      codigo: `00${i + 1}`,
      simbolo: null,
      descricao,
      valor: `${1234 + i}.56`,
      observacao: null,
    };
  }
  const ferias = (consulta.get('tipoRegistro') ?? (i % 2 ? 'FALTA' : 'FERIAS')) === 'FERIAS';
  return {
    tipo: ferias ? 'FERIAS' : 'FALTA',
    data_inicio: `${ano}-01-10`,
    data_fim: `${ano}-02-08`,
    dias: ferias ? '30' : '1',
    codigo_ocorrencia: ferias ? null : 'F01',
    portaria: `${i + 1}/${ano}`,
    aquisitivo_inicio: ferias ? `${ano - 2}-03-01` : null,
    aquisitivo_fim: ferias ? `${ano - 1}-02-28` : null,
    situacao: ferias ? 'GOZADAS' : null,
    terco_constitucional: ferias ? 'S' : null,
    evento_setor: null,
    evento_cargo: null,
    evento_referencia: null,
    evento_jornada_semanal: null,
    descricao,
    observacao: null,
  };
}

/**
 * Pendências do Início (fatia 8; contracts/pendencias.md §1), só números e identificadores: o admin recebe as filas
 * nulas; o coordenador também tem "Aguardando minha conferência"; o modelo da DOF e o da DTC INSS sem aprovação (FR-018).
 */
export function pendenciasVisual(config: ConfiguracaoVisual) {
  const n = quantidade(config);
  const contagem = (DOF: number, DTC: number, unico: string | null = null) => ({
    DOF,
    DTC,
    unicoDocumentoId: DOF + DTC === 1 ? (unico ?? documentoId) : null,
    tiposDtc: DTC > 0 ? ['DTC_IPAM'] : [],
  });
  const modeloAprovado = { DOF: false, DTC_IPAM: true, DTC_COMISSIONADO: true, DTC_INSS: false };
  if (config.perfil === 'admin')
    return {
      meusRascunhos: null,
      devolvidasAMim: null,
      encaminhadasPorMim: null,
      aguardandoMinhaConferencia: null,
      prontasParaEmitir: null,
      prontasComDadosAlterados: null,
      modeloAprovado,
    };
  const vazio = n === 0;
  return {
    meusRascunhos: contagem(n, vazio ? 0 : 1),
    devolvidasAMim: contagem(0, vazio ? 0 : n),
    encaminhadasPorMim: contagem(vazio ? 0 : 1, 0),
    prontasParaEmitir: contagem(vazio ? 0 : 1, 0),
    aguardandoMinhaConferencia: config.perfil === 'coordenador' ? contagem(vazio ? 0 : n + 1, 0) : null,
    prontasComDadosAlterados: contagem(0, 0),
    modeloAprovado,
  };
}

/** Rótulos dos recentes (fatia 8; §2): vêm só da resposta, a partir dos identificadores pedidos. */
export function recentesVisual(config: ConfiguracaoVisual, itens: string[]) {
  return {
    itens: itens
      .slice(0, 5)
      .map((item) =>
        item.startsWith('s:')
          ? { item, rotulo: `${nomes(config)} · matrícula 15 · vínculo 1`, situacao: null }
          : item.startsWith('d:')
            ? { item, rotulo: `DOF · ${nomes(config)} · matrícula 15 · vínculo 1`, situacao: 'rascunhos' }
            : { item, rotulo: `DTC IPAM · ${nomes(config)} · matrícula 15 · vínculo 1`, situacao: 'devolvidas' },
      ),
    descartados: [],
  };
}

/** Painel do admin (fatia 8; §3): só contagens, datas e situações, sem dado pessoal. */
export function painelVisual(config: ConfiguracaoVisual) {
  const vazio = quantidade(config) === 0;
  return {
    ultimaCarga: vazio ? null : { id: uuid(70), canal: 'arquivo', em: agora, situacao: 'gravada', ocorrencias: 3 },
    atualizacaoAutomatica: { configurada: false, proximaEm: null, situacao: 'nao_configurada' },
    usuariosBloqueados: vazio ? 0 : 1,
    exclusoes: { pendentes: vazio ? 0 : 2, comFalha: vazio ? 0 : 1 },
  };
}

/**
 * Emissão fictícia de "Documentos emitidos" (fatia 9; contracts/emitidos-busca.md): número no formato real "N° nP/aaaa";
 * as pares emitidas com PDF, as ímpares canceladas com o PDF que falhou. Com `exclusao`, a segunda linha mostra
 * "Exclusão em andamento" (só o admin a vê).
 */
export function emissaoVisual(config: ConfiguracaoVisual, i: number, exclusao = false) {
  const status = i % 2 ? ('cancelado' as const) : ('emitido' as const);
  const emExclusao = exclusao && i === 1 && config.perfil === 'admin';
  const acoes = acoesHistorico(config, status, i % 2 === 0);
  return {
    emissaoId: uuid(i),
    documentoId: i ? uuid(200 + i) : documentoId,
    tipo: i % 3 === 1 ? 'DTC_IPAM' : 'DOF',
    numero: i % 3 === 1 ? `N° ${i + 1}/2026` : `N° ${i + 1}P/2026`,
    emitidoEm: agora,
    emitidoPorNome: 'Emitente fictício',
    autorNome: 'Autor fictício',
    conferencia: 'coordenador',
    conferidoPorNome: 'Conferente fictício',
    conferidoEm: '2026-01-02T11:00:00.000Z',
    status,
    canceladoEm: i % 2 ? agora : null,
    pdf: {
      status: i % 2 ? 'falhou' : 'concluido',
      tentativas: 1,
      erro: i % 2 ? 'Erro fictício. Tente novamente.' : null,
      disponivel: i % 2 === 0,
    },
    // Texto longo: nome extenso e matrícula de 7 dígitos; a matrícula não pode sumir sob as reticências do nome.
    nome: nomes(config),
    matricula: config.estado === 'texto-longo' ? '1234567' : '15',
    revisao: 1,
    ...(emExclusao ? { podeCopiar: false, podeCancelar: false, podeBaixar: false, podeExcluir: false } : acoes),
    exclusaoEmAndamento: emExclusao,
  };
}

/** Evento fictício da auditoria (fatia 9; contracts/auditoria.md §1): frase, nome, matrícula e alvo; nunca detalhes nem ip. */
export function auditoriaVisual(config: ConfiguracaoVisual, i: number) {
  const eventos = [
    ['dof_conferida', 'Conferiu a DOF N° 12P/2026', { tipo: 'documento', rotulo: 'DOF N° 12P/2026' }],
    [
      'ficha_servidor_consultada',
      'Abriu a ficha do servidor (matrícula 15-1)',
      { tipo: 'pessoa', rotulo: 'matrícula 15-1' },
    ],
    ['login', 'Entrou no sistema', null],
    ['usuario_atualizado', 'Alterou o usuário VISUAL-1', { tipo: 'usuario', rotulo: 'usuário VISUAL-1' }],
  ] as const;
  const [acao, frase, alvo] = eventos[i % eventos.length];
  return {
    id: String(1000 - i),
    em: agora,
    acao,
    frase,
    entidade: alvo?.tipo === 'pessoa' ? 'pessoa' : (alvo?.tipo ?? 'autenticacao'),
    entidadeId: alvo?.tipo === 'usuario' ? uuid(1) : null,
    usuarioId,
    usuarioNome: nomes(config),
    usuarioMatricula: 'VISUAL-FICTICIO',
    alvo,
  };
}
