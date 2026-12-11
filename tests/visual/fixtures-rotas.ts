// Respondedores da API fictícia de simular(): cada um cuida de um assunto e devolve a resposta ou undefined
// (rota de outro assunto). A ordem das verificações repete a cadeia de if/else-if original, porque define qual
// rota vence quando mais de uma casa com o caminho.
import { buscarServidoresQuerySchema, mascararCpf } from '@sisdoc/contratos';
import { cpfSintetico } from '../apoio/dados-sinteticos';
import { consultaReferenciaValida } from '../apoio/consulta-referencia';
import { agora, cadastro, csrf, nomes, pessoaId, usuarioId, uuid, vinculoId } from './fixtures-documentos';
import { painelVisual, pendenciasVisual, recentesVisual, registroReferencia } from './fixtures-paineis';
import type { OpcoesFixture } from './fixtures';
import type { ConfiguracaoVisual } from './tipos';

export type RespostaSimulada = { status: number; corpo: string };

/** O que cada respondedor precisa saber da requisição e da captura em curso. */
export type ContextoRota = {
  p: string;
  url: URL;
  metodo: string;
  config: ConfiguracaoVisual;
  opcoes: OpcoesFixture;
  count: number;
  quantidadeBusca: number;
  quantidadeVinculos: number;
  longo: boolean;
  lista: (item: (i: number) => unknown, total?: number) => unknown[];
  inesperadas: string[];
};

export const ok = (dados: unknown): RespostaSimulada => ({ status: 200, corpo: JSON.stringify(dados) });

const situacaoSincronizacao = {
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

/** Sessão (auth/me, auth/login), sincronização, notificações e os blocos do Início. */
export function responderSessaoEInicio({ p, url, config, opcoes }: ContextoRota): RespostaSimulada | undefined {
  if (p === 'auth/me') {
    if (config.perfil === 'sem-login') return { status: 401, corpo: '{"detail":"Sessão ausente"}' };
    return ok({
      usuario: {
        id: usuarioId,
        matricula: 'VISUAL-FICTICIO',
        nome: nomes(config),
        papel: config.perfil,
        trocaSenhaObrigatoria: opcoes.trocaSenha ?? false,
      },
      csrf,
    });
  }
  if (p === 'auth/login') {
    return {
      status: 401,
      corpo: '{"detail":"Credenciais inválidas. Confira matrícula e senha e tente novamente."}',
    };
  }
  if (p === 'sincronizacao/situacao') return ok(situacaoSincronizacao);
  if (p === 'notificacoes/declaracoes') return ok({ encaminhados: 2, retornos: 1 });
  if (p === 'pendencias') return ok(pendenciasVisual(config));
  if (p === 'recentes') return ok(recentesVisual(config, url.searchParams.getAll('item')));
  if (p === 'admin/painel') return ok(painelVisual(config));
  return undefined;
}

/** Busca de servidores: sem termo (ou com termo inválido) a API recusa com a mensagem do contrato (FR-005). */
function responderBuscaServidores(contexto: ContextoRota): RespostaSimulada {
  const { p, url, metodo, config, lista, quantidadeBusca, inesperadas } = contexto;
  if (!buscarServidoresQuerySchema.safeParse(Object.fromEntries(url.searchParams)).success) {
    // A tela nunca deveria pedir a busca sem termo.
    inesperadas.push(`${metodo} ${p}${url.search}`);
    const erro = buscarServidoresQuerySchema.safeParse(Object.fromEntries(url.searchParams)).error;
    return { status: 400, corpo: JSON.stringify({ detail: erro?.issues[0]?.message ?? 'Consulta inválida.' }) };
  }
  return ok({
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
  });
}

/** Vínculo fictício da ficha; o primeiro usa o vinculoId das capturas. */
function vinculoDaFicha(i: number) {
  return {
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
  };
}

/** Ficha do servidor: pessoa, matrícula com os vínculos e os dependentes. */
function fichaDoServidor({ config, count, lista, quantidadeVinculos }: ContextoRota) {
  return {
    pessoa: { id: pessoaId, nome: nomes(config), cpf: cpfSintetico() },
    matriculas: [{ matricula: '15', matricula2: null, vinculos: lista(vinculoDaFicha, quantidadeVinculos) }],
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
}

/** Documentos do servidor: rascunhos de DOF abríveis. */
function documentosDoServidor({ lista }: ContextoRota) {
  return {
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
}

/** Consulta de referências do vínculo; a consulta fora do contrato é recusada. */
function responderReferencias({ url, config, lista }: ContextoRota): RespostaSimulada {
  if (!consultaReferenciaValida(url.toString())) {
    return { status: 400, corpo: '{"detail":"Consulta de referências inválida."}' };
  }
  return ok({
    pessoaId,
    vinculoId,
    revisaoPessoa: '1',
    revisaoVinculo: '1',
    cadastro: cadastro(config),
    pessoa: { Nome: nomes(config), admissao: '2020-01-01' },
    registros: lista((i) => ({ id: String(i + 1), campos: registroReferencia(url.searchParams, i, config) })),
    proximoCursor: null,
  });
}

/** Busca, ficha, documentos do servidor e consulta de referências. */
export function responderServidores(contexto: ContextoRota): RespostaSimulada | undefined {
  const { p } = contexto;
  if (p === 'servidores') return responderBuscaServidores(contexto);
  if (p === `servidores/${pessoaId}/ficha`) return ok(fichaDoServidor(contexto));
  if (p === `servidores/${pessoaId}/documentos`) return ok(documentosDoServidor(contexto));
  if (p.endsWith('/referencias')) return responderReferencias(contexto);
  return undefined;
}
