// Massa fictícia da DTC simulada nas telas: identificadores, tipos e etapas, o documento calculado pela regra real,
// a fonte da prévia e os dados de referência e da ficha do vínculo.
import {
  documentoDtcSchema,
  OBSERVACAO_PADRAO_INSS,
  type ConteudoDtc,
  type DocumentoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import { calcularDtc } from '../../apps/api/dist/calculos/calculo-dtc.js';
import { cpfSintetico } from './dados-sinteticos.js';

export const pessoaId = '11111111-1111-4111-8111-111111111111';
export const vinculoId = '22222222-2222-4222-8222-222222222222';
export const documentoId = '33333333-3333-4333-8333-333333333333';
export const usuarioId = '44444444-4444-4444-8444-444444444444';
export const coordenadorId = '55555555-5555-4555-8555-555555555555';
export const novoId = '66666666-6666-4666-8666-666666666666';
export const nome = 'Pessoa DTC fictícia';
export const matricula = 'DTC-FICTICIA';
export const csrf = 'a'.repeat(43);
/** A busca devolve só o CPF mascarado (D8). */
export const cpfMascarado = `***.${cpfSintetico(920000011).slice(3, 6)}.${cpfSintetico(920000011).slice(6, 9)}-**`;
export const TIPOS = ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const;
/** Aviso de limite de cada tipo (FR-022), uma vez por tela. */
export const AVISO_TIPO: Record<TipoDtc, string | null> = {
  DTC_IPAM: null,
  DTC_COMISSIONADO: 'Totais inferidos',
  DTC_INSS: 'Modelo INSS provisório',
};
/** Etapa própria do tipo (FR-020): Cargos no Comissionado, Documentação no INSS; o IPAM não tem. */
export const ETAPA_TIPO: Record<TipoDtc, { codigo: 'cargos' | 'documentacao'; rotulo: string } | null> = {
  DTC_IPAM: null,
  DTC_COMISSIONADO: { codigo: 'cargos', rotulo: 'Cargos' },
  DTC_INSS: { codigo: 'documentacao', rotulo: 'Documentação' },
};
export const situacaoSincronizacao = {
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

export function conteudoSintetico(tipo: TipoDtc): ConteudoDtc {
  return {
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
          outros: 5,
          pb: 10,
          pv: 20,
          licencaPremio: 30,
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
            observacao: OBSERVACAO_PADRAO_INSS,
          }
        : null,
    processo: '1234/2026',
    confirmarInicioAjustado: false,
  };
}

export type EncaminhamentoSintetico = {
  destinatarioId: string;
  destinatarioNome: string;
  destinatarioDisponivel: boolean;
  encaminhadoEm: string;
} | null;

export function documentoSintetico(
  tipo: TipoDtc,
  conteudo: ConteudoDtc,
  revisao = 1,
  encaminhamento: EncaminhamentoSintetico = null,
  id = documentoId,
) {
  const calculo = calcularDtc(tipo, conteudo, '2020-01-01', '2026-10-31');
  if ('erro' in calculo) throw new Error(calculo.erro);
  return documentoDtcSchema.parse({
    id,
    tipo,
    pessoaId,
    vinculoId,
    nome: conteudo.ajustesCadastro?.nome ?? nome,
    matricula,
    numeroVinculo: 1,
    admissao: '2020-01-01',
    status: 'rascunho',
    revisao,
    criadoEm: '2026-10-31T12:00:00.000Z',
    atualizadoEm: '2026-10-31T12:00:00.000Z',
    autorNome: 'Autor fictício',
    conferidoPorNome: null,
    conferidoEm: null,
    conteudo,
    resultado: calculo.resultado,
    mascarasProcesso: ['####/####'],
    pendencias: [],
    encaminhamento,
  });
}

/** Fonte da prévia da DTC (prova da fonte fictícia), como `GET /dtc/:id/previa`. */
export function fontePrevia(documento: DocumentoDtc) {
  return {
    documentoId: documento.id,
    revisao: documento.revisao,
    provaFonte: 'b'.repeat(64),
    consultadoEm: '2026-10-31T12:00:00.000Z',
    nome: documento.nome,
    matricula,
    cpf: cpfSintetico(920000011),
    nascimento: null,
    nomeMae: null,
    nomePai: null,
    rg: null,
    rgOrgao: null,
    rgExpedicao: null,
    pisPasep: null,
    tituloEleitor: null,
    endereco: null,
    regimeJuridico: null,
    cargo: null,
    referencia: null,
    orgao: null,
    admissao: '2020-01-01',
    periodosIpam: [],
    numeroVinculo: 1,
    situacao: 'ATIVO',
  };
}

/** Dados de referência do vínculo (a etapa Dados e a prévia local leem o cadastro original, sem os ajustes). */
export const referencias = {
  pessoaId,
  vinculoId,
  revisaoPessoa: '1',
  revisaoVinculo: '1',
  cadastro: {
    nome,
    cpf: cpfSintetico(920000011),
    nascimento: null,
    nomeMae: null,
    nomePai: null,
    pisPasep: null,
    rgNumero: null,
    rgOrgao: null,
    rgExpedicao: null,
    tituloEleitor: null,
    endereco: null,
    matricula: '15-1',
    numeroVinculo: 1,
    situacao: 'ATIVO',
    regimeJuridico: null,
    cargo: null,
    classe: null,
    nivel: null,
    referencia: null,
    setor: null,
    orgaoCodigo: null,
    orgao: null,
    admissao: '2020-01-01',
    desligamento: null,
  },
  pessoa: { Nome: nome },
  registros: [],
  proximoCursor: null,
};

export const vinculoFicha = {
  id: vinculoId,
  numeroVinculo: 1,
  situacao: 'ATIVO',
  categoria: null,
  regimeJuridico: 'Estatutário',
  tipoVinculo: null,
  cargo: 'Cargo fictício',
  classe: 'A',
  nivel: '1',
  referencia: 'PNS-A',
  setor: 'Setor fictício',
  orgao: 'Órgão fictício',
  unidadeExercicio: null,
  turno: null,
  jornadaSemanal: null,
  admissao: '2020-01-01',
  desligamento: null,
};
