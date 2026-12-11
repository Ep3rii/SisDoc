import { calcular, linhasDeclaracaoDof, REGRAS_PLANILHA } from '@sisdoc/calculo';
import { documentoDtcSchema, resultadoCalculoDofSchema, type ConteudoDtc, type TipoDtc } from '@sisdoc/contratos';
import { calcularDtc } from '../../apps/api/dist/calculos/calculo-dtc.js';
import { cpfSintetico } from '../apoio/dados-sinteticos';
import { semCampos } from '../apoio/objetos';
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

/** Entrada da DOF fictícia: dois anos civis com os mesmos lançamentos. */
function entradaDof() {
  return {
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
}

/** Resultado da DOF calculado pela regra da planilha, no formato do contrato. */
function resultadoDof(entrada: ReturnType<typeof entradaDof>) {
  const calculo = calcular({
    tipo: 'DOF',
    posse: '2020-01-01',
    dataReferencia: '2026-11-08',
    regras: REGRAS_PLANILHA,
    periodos: [{ inicio: entrada.inicio, fim: entrada.fim, anos: entrada.anos }],
  });
  if (!calculo.sucesso) throw new Error('Fixture de cálculo inválida');
  const periodo = calculo.periodos[0];
  return resultadoCalculoDofSchema.parse({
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
}

export function dof(config: ConfiguracaoVisual) {
  const entrada = entradaDof();
  const resultado = resultadoDof(entrada);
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

/** Conteúdo da DTC fictícia: um período de dois anos e as partes próprias do tipo (cargos, INSS). */
function conteudoDtc(tipo: TipoDtc): ConteudoDtc {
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
}

export function dtc(config: ConfiguracaoVisual, tipo: TipoDtc, conferida: boolean, encaminhada = false) {
  const conteudo = conteudoDtc(tipo);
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
  const comum = semCampos(fonte(config), ['nivel', 'avisoNivel']);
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
