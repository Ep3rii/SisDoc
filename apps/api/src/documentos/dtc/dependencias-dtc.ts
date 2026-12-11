import type { PoolClient } from 'pg';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import type { ProtetorDados } from '../../seguranca/protecao-dados';
import type { EscritaDof } from '../escrita-dof';
import type { ConsultasDtc } from './consulta-dtc';

/**
 * Dependências das operações de DTC, montadas uma única vez pela fachada `DtcService` e passadas por parâmetro
 * às funções de cada operação (Q9). Só tipos: nenhuma destas classes é injetada pelo NestJS aqui.
 */
export type DependenciasDtc = {
  protetor: ProtetorDados;
  consulta: ConsultasDtc;
  escrita: EscritaDof;
  /** Relógio do processo: a data de referência do cálculo (períodos não passam de hoje) sai dele. */
  relogio: () => Date;
};

/** Cliente da transação aberta pela fachada, sessão confirmada e IP de quem pediu a operação. */
export type ContextoOperacaoDtc = {
  cliente: PoolClient;
  sessao: SessaoAutenticada;
  ip: string;
};
