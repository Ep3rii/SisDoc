// Chaves da base de 18 tabelas fictícia (spec 003, T030): para cada servidor, as linhas de cada planilha
// com os campos que ligam as planilhas (cod_pessoa, cpf, matricula, id_funcionario, cod_evento,
// id_avaliacao, id_documento etc.). Os demais campos são sorteados pelo tipo em base18-sintetica.ts.
import { DOMINIOS_FECHADOS, type NomePlanilha } from '@sisdoc/contratos';
import {
  codigoEvento,
  codigoFator,
  servidorSintetico,
  TOTAL_EVENTOS,
  TOTAL_FATORES,
  type ServidorSintetico,
} from './base18-valores';

type Chaves = Record<string, string>;

/** Folhas do domínio fechado (N33); com 40 eventos, cabem 5 x 12 x 40 lançamentos por servidor e ano. */
const TIPOS_FOLHA = DOMINIOS_FECHADOS.lancamento_financeiro?.tipo_folha ?? [];
type GeradorChaves = (servidor: ServidorSintetico, total: number) => Chaves[];

const idDocumento = (servidor: ServidorSintetico): string => String(700000 + servidor.indice);
const idAvaliacao = (servidor: ServidorSintetico, ordem: number): string => String(servidor.indice * 10 + ordem);
const repetir = (vezes: number, chaves: (ordem: number) => Chaves): Chaves[] =>
  Array.from({ length: vezes }, (_, posicao) => chaves(posicao + 1));
const porMatricula = (vezes: number) => (servidor: ServidorSintetico) =>
  repetir(vezes, () => ({ matricula: servidor.matricula }));

/** Catálogos (evento e fator_avaliacao) saem uma vez só, na vez do primeiro servidor. */
const catalogo = (tamanho: number, chaves: (posicao: number) => Chaves) => (servidor: ServidorSintetico) =>
  servidor.indice === 1 ? Array.from({ length: tamanho }, (_, posicao) => chaves(posicao)) : [];

function avaliador(servidor: ServidorSintetico, total: number): string {
  return servidorSintetico((servidor.indice % total) + 1).matricula;
}

const GERADORES: Readonly<Record<Exclude<NomePlanilha, 'lancamento_financeiro'>, GeradorChaves>> = {
  pessoa: (servidor) => [{ cod_pessoa: servidor.codPessoa, cpf: servidor.cpf }],
  vinculo: (servidor) => [
    {
      matricula: servidor.matricula,
      id_funcionario: servidor.idFuncionario,
      numfunc: servidor.numfunc,
      numvinc: servidor.numvinc,
      cod_pessoa: servidor.codPessoa,
      cpf: servidor.cpf,
      demitido: 'NÃO',
      comissionado: 'NÃO',
    },
  ],
  historico_vinculo: porMatricula(2),
  historico_cargo: porMatricula(2),
  ferias: (servidor) =>
    repetir(2, (ordem) => ({ movi_id: String(servidor.indice * 10 + ordem), matricula: servidor.matricula })),
  afastamento_licenca: porMatricula(1),
  ato_funcional: (servidor) =>
    repetir(2, (ordem) => ({
      id_ato: String(servidor.indice * 10 + ordem),
      matricula: servidor.matricula,
      id_documento: idDocumento(servidor),
    })),
  documento_digitalizado: (servidor) => [{ id_documento: idDocumento(servidor), matricula: servidor.matricula }],
  evento: catalogo(TOTAL_EVENTOS, (posicao) => ({ cod_evento: codigoEvento(posicao) })),
  estagio_probatorio: porMatricula(1),
  avaliacao: (servidor, total) =>
    repetir(2, (ordem) => ({
      id_avaliacao: idAvaliacao(servidor, ordem),
      matricula: servidor.matricula,
      avaliador_matricula: avaliador(servidor, total),
    })),
  avaliacao_fator: (servidor) =>
    repetir(2 * TOTAL_FATORES, (ordem) => ({
      id_avaliacao: idAvaliacao(servidor, Math.ceil(ordem / TOTAL_FATORES)),
      fator: codigoFator(ordem - 1),
    })),
  fator_avaliacao: catalogo(TOTAL_FATORES, (posicao) => ({ cod_fator: codigoFator(posicao) })),
  progressao: porMatricula(1),
  promocao: porMatricula(1),
  capacitacao_titulacao: (servidor) => [{ matricula: servidor.matricula, id_documento: idDocumento(servidor) }],
  comissao_desenvolvimento: (servidor) =>
    servidor.indice % 20 === 1 ? [{ matricula_membro: servidor.matricula }] : [],
};

export function chavesDaPlanilha(nome: NomePlanilha, servidor: ServidorSintetico, total: number): Chaves[] {
  if (nome === 'lancamento_financeiro') throw new Error('O financeiro é gerado por índice, um arquivo por ano.');
  return GERADORES[nome](servidor, total);
}

/**
 * Chaves do lançamento de número `indice` no ano: percorre servidores, depois meses, depois eventos, depois
 * folhas, para que volumes grandes (1 milhão de linhas) continuem sem chave repetida.
 */
export function lancamentoDoIndice(indice: number, ano: number, servidores: number): Chaves {
  const servidor = servidorSintetico((indice % servidores) + 1);
  const mes = (Math.floor(indice / servidores) % 12) + 1;
  const evento = Math.floor(indice / (servidores * 12));
  const folha = Math.floor(evento / TOTAL_EVENTOS);
  return {
    matricula: servidor.matricula,
    ano: String(ano),
    mes: String(mes),
    tipo_folha: TIPOS_FOLHA[folha],
    cod_evento: codigoEvento(evento),
  };
}
