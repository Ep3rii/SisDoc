import { calcular, linhasDeclaracaoDof, REGRAS_PLANILHA } from '@sisdoc/calculo';
import {
  buscarServidoresQuerySchema,
  documentoDtcSchema,
  mascararCpf,
  perfilPermiteAcao,
  resultadoCalculoDofSchema,
  type ConteudoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import { calcularDtc } from '../../apps/api/dist/calculos/calculo-dtc.js';
import { cpfSintetico } from '../apoio/dados-sinteticos';
import { consultaReferenciaValida } from '../apoio/consulta-referencia';
import type { Page } from 'playwright';
import type { ConfiguracaoVisual } from './tipos';

export const pessoaId = '11111111-1111-4111-8111-111111111111';
export const vinculoId = '22222222-2222-4222-8222-222222222222';
export const documentoId = '33333333-3333-4333-8333-333333333333';
export const usuarioId = '44444444-4444-4444-8444-444444444444';
export const agora = '2026-11-08T12:00:00.000Z';
export const csrf = 'a'.repeat(43);
export const nomes = (config: ConfiguracaoVisual) =>
  config.estado === 'texto-longo'
    ? 'Servidor inteiramente fictício para auditoria visual com nome extenso e sobrenomes de oitenta caracteres ou mais'
    : 'Servidor fictício visual';
export const quantidade = (config: ConfiguracaoVisual) =>
  config.estado === 'vazio' ? 0 : config.estado === 'lista-longa' ? 50 : 2;
export const uuid = (indice: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(indice + 1).padStart(12, '0')}`;

export function cadastro(config: ConfiguracaoVisual) {
  return {
    nome: nomes(config),
    cpf: cpfSintetico(),
    nascimento: '1960-05-04',
    nomeMae: 'Mãe fictícia',
    nomePai: null,
    pisPasep: null,
    rgNumero: null,
    rgOrgao: null,
    rgExpedicao: null,
    tituloEleitor: null,
    endereco: 'Endereço exclusivamente fictício',
    matricula: '15',
    numeroVinculo: 1,
    situacao: 'ATIVO',
    regimeJuridico: 'ESTATUTARIO',
    cargo: 'Cargo fictício',
    classe: null,
    nivel: null,
    referencia: 'UNICA',
    setor: 'Setor fictício',
    orgaoCodigo: null,
    orgao: 'Órgão fictício',
    admissao: '2020-01-01',
    desligamento: null,
  };
}

export function dof(config: ConfiguracaoVisual) {
  const entrada = {
    pessoaId,
    vinculoId,
    inicio: '2020-01-01',
    fim: '2021-12-31',
    confirmacaoDados: true,
    anos: [2020, 2021].map((ano) => ({
      ano,
      abrangencia: 'ano_civil' as const,
      faltas: 1,
      ts: 2,
      pf: 3,
      ip: 4,
      outros: 0,
      pb: 0,
      pv: 0,
      licencaPremio: 0,
    })),
  };
  const calculo = calcular({
    tipo: 'DOF',
    posse: '2020-01-01',
    dataReferencia: '2026-11-08',
    regras: REGRAS_PLANILHA,
    periodos: [{ inicio: entrada.inicio, fim: entrada.fim, anos: entrada.anos }],
  });
  if (!calculo.sucesso) throw new Error('Fixture de cálculo inválida');
  const periodo = calculo.periodos[0];
  const resultado = resultadoCalculoDofSchema.parse({
    admissaoConsiderada: '2020-01-01',
    regra: {
      codigo: calculo.regras.codigo,
      versao: calculo.regras.versao,
      classificacao: calculo.regras.classificacao,
    },
    periodo: {
      inicioInformado: periodo.inicioInformado,
      inicioEfetivo: periodo.inicioEfetivo,
      fim: periodo.fim,
      linhas: periodo.linhas,
    },
    totais: calculo.totais,
    declaracao: linhasDeclaracaoDof(calculo.totais, calculo.regras),
    avisos: calculo.avisos,
  });
  return {
    id: documentoId,
    pessoaId,
    vinculoId,
    nome: nomes(config),
    matricula: '15-1',
    admissao: '2020-01-01',
    revisao: 1,
    criadoEm: agora,
    atualizadoEm: agora,
    status: 'rascunho',
    entrada,
    resultado,
    inicioAjustadoConfirmado: false,
    blocos: [],
    processo: '1234/2026',
    mascarasProcesso: ['####/####'],
    encaminhamento: null,
  };
}

/** Encaminhamento ativo das capturas da DTC encaminhada (fatia 3), ao coordenador da lista de destinatários. */
export const encaminhamentoVisual = {
  destinatarioId: usuarioId,
  destinatarioNome: 'Coordenador fictício',
  destinatarioDisponivel: true,
  encaminhadoEm: agora,
};

export function dtc(config: ConfiguracaoVisual, tipo: TipoDtc, conferida: boolean, encaminhada = false) {
  const conteudo: ConteudoDtc = {
    periodos: [
      {
        inicio: '2020-01-01',
        fim: '2021-12-31',
        anos: [2020, 2021].map((ano) => ({
          ano,
          abrangencia: 'ano_civil',
          faltas: 1,
          ts: 2,
          pf: 3,
          ip: 4,
          outros: 0,
          pb: 0,
          pv: 0,
          licencaPremio: 0,
        })),
        cargo: tipo === 'DTC_INSS' ? 'Cargo fictício' : null,
        categoria: tipo === 'DTC_INSS' ? 'efetivo' : null,
      },
    ],
    cargos:
      tipo === 'DTC_COMISSIONADO'
        ? [
            {
              cargo: 'Cargo fictício',
              decretoNomeacao: 'Decreto fictício',
              publicacaoNomeacao: 'DOM fictício',
              dataEntradaExercicio: '2020-01-01',
              decretoExoneracao: null,
              publicacaoExoneracao: null,
              dataEncerramento: null,
            },
          ]
        : [],
    inss:
      tipo === 'DTC_INSS'
        ? {
            licencas: { possui: false, descricao: null },
            documentacao: { nomeacao: true, ctps: false, folha: true, frequencia: true, outros: null },
            observacao: 'Observação exclusivamente fictícia',
          }
        : null,
    processo: '1234/2026',
    confirmarInicioAjustado: false,
  };
  const calculo = calcularDtc(tipo, conteudo, '2020-01-01', '2026-11-08');
  if ('erro' in calculo) throw new Error(calculo.erro);
  return documentoDtcSchema.parse({
    id: documentoId,
    tipo,
    pessoaId,
    vinculoId,
    nome: nomes(config),
    matricula: '15-1',
    numeroVinculo: 1,
    admissao: '2020-01-01',
    status: conferida ? 'conferido' : 'rascunho',
    revisao: 1,
    criadoEm: agora,
    atualizadoEm: agora,
    autorNome: 'Autor fictício',
    conferidoPorNome: conferida ? 'Conferente fictício' : null,
    conferidoEm: conferida ? agora : null,
    conteudo,
    resultado: calculo.resultado,
    mascarasProcesso: ['####/####'],
    pendencias: [],
    encaminhamento: encaminhada ? encaminhamentoVisual : null,
  });
}

export function fonte(config: ConfiguracaoVisual) {
  return {
    documentoId,
    revisao: 1,
    consultadoEm: agora,
    provaFonte: 'b'.repeat(64),
    nome: nomes(config),
    matricula: '15-1',
    cpf: cpfSintetico(),
    nascimento: '1960-05-04',
    nomeMae: 'Mãe fictícia',
    regimeJuridico: 'ESTATUTARIO',
    cargo: 'Cargo fictício',
    nivel: null,
    avisoNivel: 'Referência sem hífen; confira o nível.',
    referencia: 'UNICA',
    orgao: 'Órgão fictício',
    admissao: '2020-01-01',
    numeroVinculo: 1,
    situacao: 'ATIVO',
  };
}

/** Prévia de uma DTC (documento + fonte), como `GET dtc/:id/previa`. */
export function previaDtc(config: ConfiguracaoVisual, tipo: TipoDtc, conferida: boolean, encaminhada = false) {
  const { nivel: _nivel, avisoNivel: _aviso, ...comum } = fonte(config);
  return {
    documento: dtc(config, tipo, conferida, encaminhada),
    fonte: {
      ...comum,
      nomePai: null,
      rg: null,
      rgOrgao: null,
      rgExpedicao: null,
      pisPasep: null,
      tituloEleitor: null,
      endereco: null,
      periodosIpam: [],
    },
    fonteSelecionadaAlterada: false,
  };
}

/**
 * Ações do Histórico pela matriz real de perfis (R12; mesma regra de `emissoes.ts`): a fixture não
 * inventa permissão. O escopo simulado é o próprio, então o usuário participa da emissão e a vê
 * (`podeVer`: participa e consulta emissões, ou consulta histórico de terceiros); baixar exige
 * ainda o PDF disponível.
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
function registroReferencia(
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

export type OpcoesFixture = {
  alvo?: RegExp;
  tipo?: TipoDtc;
  conferida?: boolean;
  encaminhada?: boolean;
  trocaSenha?: boolean;
  devolvida?: boolean;
  /** Fatia 9: uma emissão com exclusão pendente na lista do admin. */
  exclusaoEmAndamento?: boolean;
};

export async function simular(page: Page, config: ConfiguracaoVisual, opcoes: OpcoesFixture = {}) {
  const inesperadas: string[] = [];
  const liberar: Array<() => void> = [];
  const count = quantidade(config);
  const lista = (item: (i: number) => unknown, total = count) => Array.from({ length: total }, (_, i) => item(i));
  const quantidadeBusca = config.estado === 'vazio' && opcoes.alvo && !opcoes.alvo.test('servidores') ? 2 : count;
  const quantidadeVinculos =
    config.estado === 'vazio' && opcoes.alvo && !opcoes.alvo.test(`servidores/${pessoaId}/ficha`) ? 2 : count;
  const longo = config.estado === 'lista-longa';
  const situacao = {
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
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace('/api/v1/', '');
    if (opcoes.alvo?.test(p) && (config.estado === 'carregando' || config.estado === 'erro')) {
      if (config.estado === 'carregando') await new Promise<void>((resolve) => liberar.push(resolve));
      if (page.isClosed()) return;
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          detail: 'Falha fictícia ao carregar dados. Tente novamente ou contate o administrador.',
        }),
      });
    }
    let dados: unknown;
    if (p === 'auth/me') {
      if (config.perfil === 'sem-login')
        return route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"Sessão ausente"}' });
      dados = {
        usuario: {
          id: usuarioId,
          matricula: 'VISUAL-FICTICIO',
          nome: nomes(config),
          papel: config.perfil,
          trocaSenhaObrigatoria: opcoes.trocaSenha ?? false,
        },
        csrf,
      };
    } else if (p === 'auth/login') {
      return route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: '{"detail":"Credenciais inválidas. Confira matrícula e senha e tente novamente."}',
      });
    } else if (p === 'sincronizacao/situacao') dados = situacao;
    else if (p === 'notificacoes/declaracoes') dados = { encaminhados: 2, retornos: 1 };
    else if (p === 'pendencias') dados = pendenciasVisual(config);
    else if (p === 'recentes') dados = recentesVisual(config, url.searchParams.getAll('item'));
    else if (p === 'admin/painel') dados = painelVisual(config);
    else if (
      p === 'servidores' &&
      !buscarServidoresQuerySchema.safeParse(Object.fromEntries(url.searchParams)).success
    ) {
      // Sem termo (ou termo inválido) a API recusa com a mensagem do contrato (FR-005); a tela nunca deveria pedir.
      inesperadas.push(`${req.method()} ${p}${url.search}`);
      const erro = buscarServidoresQuerySchema.safeParse(Object.fromEntries(url.searchParams)).error;
      return route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ detail: erro?.issues[0]?.message ?? 'Consulta inválida.' }),
      });
    } else if (p === 'servidores')
      dados = {
        itens: lista(
          (i) => ({
            pessoaId,
            vinculoId: i ? uuid(i) : vinculoId,
            nome: nomes(config),
            cpfMascarado: mascararCpf(cpfSintetico()),
            matricula: '15',
            numeroVinculo: i + 1,
            situacao: 'ATIVO',
            cargo: 'Cargo fictício',
            orgao: 'Órgão fictício',
          }),
          quantidadeBusca,
        ),
        proximoCursor: null,
      };
    else if (p === `servidores/${pessoaId}/ficha`)
      dados = {
        pessoa: { id: pessoaId, nome: nomes(config), cpf: cpfSintetico() },
        matriculas: [
          {
            matricula: '15',
            matricula2: null,
            vinculos: lista(
              (i) => ({
                id: i ? uuid(i) : vinculoId,
                numeroVinculo: i + 1,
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
                jornadaSemanal: null,
                admissao: '2020-01-01',
                desligamento: null,
              }),
              quantidadeVinculos,
            ),
          },
        ],
        // Fatia 7: um dependente fictício para a aba Dependentes (CPF mascarado na tela).
        dependentes: count
          ? [
              {
                seq: 1,
                nome: 'Dependente fictício',
                cpf: cpfSintetico(920000099),
                parentesco: 'FILHO',
                dataNascimento: '2010-05-01',
              },
            ]
          : [],
        totalVinculos: quantidadeVinculos,
        totalHistoricoFuncional: count,
      };
    else if (p === `servidores/${pessoaId}/documentos`)
      dados = {
        itens: lista((i) => ({
          id: uuid(i),
          vinculoId,
          tipo: 'DOF',
          matricula: '15',
          numeroVinculo: 1,
          situacao: 'rascunho',
          numero: null,
          emissaoId: null,
          atualizadoEm: agora,
          abrivel: true,
          falhaPdf: null,
        })),
        proximoCursor: null,
      };
    else if (p.endsWith('/referencias') && !consultaReferenciaValida(url.toString())) {
      return route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: '{"detail":"Consulta de referências inválida."}',
      });
    } else if (p.endsWith('/referencias'))
      dados = {
        pessoaId,
        vinculoId,
        revisaoPessoa: '1',
        revisaoVinculo: '1',
        cadastro: cadastro(config),
        pessoa: { Nome: nomes(config), admissao: '2020-01-01' },
        registros: lista((i) => ({ id: String(i + 1), campos: registroReferencia(url.searchParams, i, config) })),
        proximoCursor: null,
      };
    else if (p === 'documentos/lista') {
      const aba = url.searchParams.get('aba') ?? 'rascunhos';
      const grupo = url.searchParams.get('grupo');
      const tipo = grupo === 'DTC' ? (opcoes.tipo ?? 'DTC_IPAM') : 'DOF';
      dados = {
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
            aba === 'conferidas'
              ? { conferidoPorNome: 'Conferente fictício', conferidoEm: agora, peloAutor: false }
              : null,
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
    } else if (p === `documentos/${documentoId}`) dados = dof(config);
    else if (p.endsWith('/dados-previa')) dados = fonte(config);
    else if (p.endsWith('/dados-previa-conferida'))
      dados = {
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
      };
    else if (p.startsWith('dtc/') && p.endsWith('/ultima-devolucao'))
      dados = {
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
      };
    else if (p.endsWith('/ultima-devolucao')) dados = { documentoId, revisao: 1, devolucao: null };
    else if (p === 'documentos/coordenadores')
      dados = {
        itens: [{ id: uuid(60), nome: 'Coordenador fictício', matricula: 'COORD-FICTICIO' }],
        proximoCursor: null,
      };
    else if (p.endsWith('/preconferencia'))
      dados = {
        documentoId,
        revisao: 1,
        verificadoEm: agora,
        status: 'nao_conferido',
        conferenciaDisponivel: true,
        fontePreviaValidada: true,
        provaRelatorio: 'c'.repeat(64),
        bloqueios: [],
        avisos: [],
      };
    else if (p.startsWith('dtc/') && p.endsWith('/previa')) {
      dados = previaDtc(config, opcoes.tipo ?? 'DTC_IPAM', opcoes.conferida ?? false, opcoes.encaminhada ?? false);
    } else if (p === 'admin/usuarios')
      dados = {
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
      };
    else if (p === 'admin/auditoria')
      dados = { itens: lista((i) => auditoriaVisual(config, i)), proximoCursor: longo ? '1' : null };
    else if (p === 'admin/cargas')
      dados = {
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
      };
    // Fatia 11: emissão pela revisão ou pela fila (POST .../emitir) e a situação do PDF acompanhada depois (GET emissoes/:id).
    else if (req.method() === 'POST' && /^(documentos|dtc)\/[0-9a-f-]{36}\/emitir$/.test(p)) {
      const documento = p.split('/')[1];
      dados = {
        ...emissaoVisual(config, 0),
        documentoId: documento,
        emissaoId: uuid(90),
        status: 'emitido',
        canceladoEm: null,
        pdf: { status: 'falhou', tentativas: 1, erro: 'Falha fictícia na geração do PDF.', disponivel: false },
      };
      for (const campo of [
        'nome',
        'matricula',
        'revisao',
        'podeCopiar',
        'podeCancelar',
        'podeBaixar',
        'podeExcluir',
        'exclusaoEmAndamento',
      ]) {
        delete (dados as Record<string, unknown>)[campo];
      }
    } else if (p === `emissoes/${uuid(90)}`) {
      const {
        nome: _n,
        matricula: _m,
        revisao: _r,
        podeCopiar: _c,
        podeCancelar: _x,
        podeBaixar: _b,
        podeExcluir: _e,
        exclusaoEmAndamento: _a,
        ...situacao
      } = emissaoVisual(config, 0);
      dados = {
        ...situacao,
        emissaoId: uuid(90),
        status: 'emitido',
        canceladoEm: null,
        pdf: { status: 'falhou', tentativas: 1, erro: 'Falha fictícia na geração do PDF.', disponivel: false },
      };
    } else if (p === 'emissoes')
      dados = {
        itens: lista((i) => emissaoVisual(config, i, opcoes.exclusaoEmAndamento ?? false), longo ? 25 : count),
        proximoCursor: longo ? uuid(24) : null,
      };
    else {
      inesperadas.push(`${req.method()} ${p}`);
      return route.fulfill({
        status: 501,
        contentType: 'application/json',
        body: JSON.stringify({ detail: `Rota não simulada: ${req.method()} ${p}` }),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(dados) });
  });
  return { inesperadas, liberar: () => liberar.forEach((fn) => fn()) };
}
