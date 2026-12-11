// Cenário das pendências do Início (fatia 8): serviço descartável com o ciclo de exclusões parado e os documentos
// fictícios que o beforeAll cria para o analista, o outro analista e o coordenador.
import {
  documentoDtcSchema,
  OBSERVACAO_PADRAO_INSS,
  listaDocumentosSchema,
  pendenciasSchema,
  rascunhoDofSchema,
  type TipoDtc,
} from '@sisdoc/contratos';
import { afterAll, beforeAll, expect } from 'vitest';
import {
  conferirPeloAutor,
  criarContextoDescartavel,
  fabricaRascunhosDof,
  USUARIOS_COMPLETOS,
  type ContextoDescartavel,
} from './rascunho-dof-descartavel';

export type ChavePendencias = 'analista' | 'analista2' | 'coordenador' | 'coordenador2' | 'admin';
type Chave = ChavePendencias;
type DocumentoCenario = { id: string; revisao: number; pessoaId: string; vinculoId: string };

type Contexto = ContextoDescartavel<Chave>;
type Rascunhos = ReturnType<typeof fabricaRascunhosDof<Chave>>;

/** Corpo do rascunho de DTC com um período de 5 anos sem ocorrências (e os blocos da DTC INSS quando for o caso). */
function corpoDtc(tipo: TipoDtc, pessoaId: string, vinculoId: string) {
  return {
    tipo,
    pessoaId,
    vinculoId,
    confirmacaoDados: true,
    periodos: [
      {
        inicio: '1980-01-01',
        fim: '1984-12-31',
        categoria: tipo === 'DTC_INSS' ? 'efetivo' : null,
        cargo: tipo === 'DTC_INSS' ? 'Cargo fictício das pendências' : null,
        anos: Array.from({ length: 5 }, (_, posicao) => ({
          ano: 1980 + posicao,
          abrangencia: 'intervalo_declarado',
          faltas: 0,
          ts: 0,
          pf: 0,
          ip: 0,
          outros: 0,
          pb: 0,
          pv: 0,
          licencaPremio: 0,
        })),
      },
    ],
    cargos: [],
    processo: '1234/5678',
    confirmarInicioAjustado: false,
    inss:
      tipo === 'DTC_INSS'
        ? {
            licencas: { possui: false, descricao: null },
            documentacao: { nomeacao: true, ctps: false, folha: false, frequencia: false, outros: null },
            observacao: OBSERVACAO_PADRAO_INSS,
          }
        : null,
  };
}

/** Rascunho de DTC (IPAM por padrão) com um período, como o corpoDtc de tests/apoio/corpo-dtc.ts. */
async function criarDtc(
  contexto: Contexto,
  fonte: Rascunhos['fonte'],
  nome: string,
  autor: Chave,
  tipo: TipoDtc = 'DTC_IPAM',
) {
  const { pessoaId, vinculoId } = await fonte(nome);
  const resposta = await contexto.api().requisitar({
    metodo: 'POST',
    rota: 'dtc',
    sessao: contexto.sessao(autor),
    corpo: corpoDtc(tipo, pessoaId, vinculoId),
  });
  expect(resposta.status, resposta.corpo).toBe(201);
  return documentoDtcSchema.parse(JSON.parse(resposta.corpo));
}

async function encaminharDof(
  contexto: Contexto,
  documento: { id: string; revisao: number },
  autor: Chave,
  destinatario: Chave,
) {
  const resposta = await contexto.api().requisitar({
    metodo: 'POST',
    rota: `documentos/${documento.id}/encaminhar`,
    sessao: contexto.sessao(autor),
    corpo: { revisao: documento.revisao, destinatarioId: contexto.idUsuario(destinatario) },
  });
  expect(resposta.status, resposta.corpo).toBe(201);
  return rascunhoDofSchema.parse(JSON.parse(resposta.corpo));
}

/** DTC encaminhada ao coordenador e devolvida por ele: cai em Devolvidas do autor. */
async function dtcDevolvida(
  contexto: Contexto,
  fonte: Rascunhos['fonte'],
  nome: string,
  autor: Chave,
  coordenador: Chave,
) {
  const criada = await criarDtc(contexto, fonte, nome, autor);
  const enviada = await contexto.api().requisitar({
    metodo: 'POST',
    rota: `dtc/${criada.id}/encaminhar`,
    sessao: contexto.sessao(autor),
    corpo: { revisao: criada.revisao, destinatarioId: contexto.idUsuario(coordenador) },
  });
  expect(enviada.status, enviada.corpo).toBe(200);
  const devolvida = await contexto.api().requisitar({
    metodo: 'POST',
    rota: `dtc/${criada.id}/devolver-encaminhamento`,
    sessao: contexto.sessao(coordenador),
    corpo: {
      revisao: documentoDtcSchema.parse(JSON.parse(enviada.corpo)).revisao,
      motivo: 'Devolução sintética do encaminhamento',
    },
  });
  expect(devolvida.status, devolvida.corpo).toBe(200);
  return criada;
}

async function pendencias(contexto: Contexto, quem: Chave) {
  const resposta = await contexto
    .api()
    .requisitar({ metodo: 'GET', rota: 'pendencias', sessao: contexto.sessao(quem) });
  expect(resposta.status, resposta.corpo).toBe(200);
  return pendenciasSchema.parse(JSON.parse(resposta.corpo));
}

async function lista(contexto: Contexto, quem: Chave, grupo: 'DOF' | 'DTC', aba = 'rascunhos') {
  const resposta = await contexto.api().requisitar({
    metodo: 'GET',
    rota: `documentos/lista?grupo=${grupo}&aba=${aba}`,
    sessao: contexto.sessao(quem),
  });
  expect(resposta.status, resposta.corpo).toBe(200);
  return listaDocumentosSchema.parse(JSON.parse(resposta.corpo));
}

async function totalAuditoria(contexto: Contexto, acao?: string): Promise<number> {
  const linhas = await contexto
    .api()
    .banco.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM seguranca.auditoria${acao ? ' WHERE acao = $1' : ''}`,
      acao ? [acao] : [],
    );
  return linhas.rows[0].total;
}

/** Rascunho de DOF com o processo fictício do cenário. */
function criarDofDoCenario(rascunhos: Rascunhos, nome: string, autor: Chave) {
  return rascunhos.criar(nome, autor, { processo: '1234/5678' });
}

/**
 * Analista: 2 DOFs em rascunho, 2 DTCs devolvidas (US5 cena 1), 1 DOF encaminhada ao coordenador e 1 DOF conferida
 * por ele. Terceiros: rascunho do outro analista e do coordenador (que nunca contam como "meus" para o analista).
 */
async function criarDocumentosDoCenario(
  contexto: Contexto,
  rascunhos: Rascunhos,
  documentos: Record<string, DocumentoCenario>,
): Promise<void> {
  const criarDof = (nome: string, autor: Chave) => criarDofDoCenario(rascunhos, nome, autor);
  const devolvida = (nome: string) => dtcDevolvida(contexto, rascunhos.fonte, nome, 'analista', 'coordenador');
  documentos.rascunho1 = await criarDof('Pessoa Rascunho Um Fictícia', 'analista');
  documentos.rascunho2 = await criarDof('Pessoa Rascunho Dois Fictícia', 'analista');
  documentos.dtcDevolvida1 = await devolvida('Pessoa DTC Devolvida Um Fictícia');
  documentos.dtcDevolvida2 = await devolvida('Pessoa DTC Devolvida Dois Fictícia');
  const paraEncaminhar = await criarDof('Pessoa DOF Encaminhada Fictícia', 'analista');
  documentos.encaminhada = {
    ...paraEncaminhar,
    revisao: (await encaminharDof(contexto, paraEncaminhar, 'analista', 'coordenador')).revisao,
  };
  documentos.conferida = await criarDof('Pessoa DOF Conferida Fictícia', 'analista');
  await conferirPeloAutor(contexto, documentos.conferida, 'analista');
  documentos.alheio = await criarDof('Pessoa Rascunho Alheio Fictícia', 'analista2');
  documentos.doCoordenador = await criarDof('Pessoa Rascunho Coordenador Fictícia', 'coordenador');
}

/** Registra o beforeAll que sobe o serviço e cria os documentos e o afterAll que encerra e restaura o ambiente. */
function registrarCicloDoCenario(contexto: Contexto, rascunhos: Rascunhos): Record<string, DocumentoCenario> {
  const exclusaoAnterior = process.env.SISDOC_WORKER_EXCLUSAO;
  const documentos: Record<string, DocumentoCenario> = {};

  beforeAll(async () => {
    // O ciclo de exclusões fica parado: o painel conta as solicitações pendentes, sem o worker concluí-las.
    process.env.SISDOC_WORKER_EXCLUSAO = 'desligado';
    await contexto.iniciar('pendencias', USUARIOS_COMPLETOS);
    await criarDocumentosDoCenario(contexto, rascunhos, documentos);
  }, 600000);

  afterAll(async () => {
    await contexto.encerrar();
    if (exclusaoAnterior === undefined) delete process.env.SISDOC_WORKER_EXCLUSAO;
    else process.env.SISDOC_WORKER_EXCLUSAO = exclusaoAnterior;
  });
  return documentos;
}

/** Registra o beforeAll e o afterAll do cenário; os documentos ficam disponíveis depois do beforeAll. */
export function montarCenarioPendencias() {
  const contexto = criarContextoDescartavel<Chave>();
  const { api, sessao, idUsuario } = contexto;
  const rascunhos = fabricaRascunhosDof(contexto, { baseCpf: 940000000, prefixoMatricula: 'PEN' });

  return {
    api,
    sessao,
    idUsuario,
    documentos: registrarCicloDoCenario(contexto, rascunhos),
    /** Rascunho de DOF pelo autor (45 anos sem ocorrências), como em tests/encaminhamento-dof.test.ts. */
    criarDof: (nome: string, autor: Chave) => criarDofDoCenario(rascunhos, nome, autor),
    criarDtc: (nome: string, autor: Chave, tipo?: TipoDtc) => criarDtc(contexto, rascunhos.fonte, nome, autor, tipo),
    pendencias: (quem: Chave) => pendencias(contexto, quem),
    lista: (quem: Chave, grupo: 'DOF' | 'DTC', aba?: string) => lista(contexto, quem, grupo, aba),
    totalAuditoria: (acao?: string) => totalAuditoria(contexto, acao),
  };
}
