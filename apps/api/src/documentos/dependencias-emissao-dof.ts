import type { PoolClient } from 'pg';
import type { SessaoAutenticada } from '../seguranca/autenticacao';
import type { ProtetorDados } from '../seguranca/protecao-dados';
import type { ConsultasDof } from './consulta-dof';
import type { EscritaDof } from './escrita-dof';

/**
 * Dependências da emissão e da cópia da DOF, montadas uma vez por `EmissaoDofService` e passadas por parâmetro às
 * funções de cada etapa (Q9). Só tipos: nenhuma destas classes é injetada pelo NestJS aqui.
 */
export type DependenciasEmissaoDof = {
  consulta: ConsultasDof;
  protetor: ProtetorDados;
  escrita: EscritaDof;
};

/** Cliente da transação aberta pelo serviço, sessão e IP da operação. */
export type ContextoEmissaoDof = {
  cliente: PoolClient;
  sessao: SessaoAutenticada;
  ip: string;
};
