import type { Pool, PoolClient } from 'pg';
import type { SessaoAutenticada } from '../../seguranca/autenticacao';
import type { ProtetorDados } from '../../seguranca/protecao-dados';
import type { ConsultasDof } from '../consulta-dof';
import type { EscritaDof } from '../escrita-dof';

/**
 * Dependências das operações de rascunho, montadas uma única vez pela fachada `RascunhosService` e passadas
 * por parâmetro às funções de cada operação (Q9). Só tipos: nenhuma destas classes é injetada pelo NestJS aqui.
 */
export type DependenciasRascunho = {
  banco: Pool;
  protetor: ProtetorDados;
  consulta: ConsultasDof;
  escrita: EscritaDof;
  mascarasProcesso: string[];
};

/** Cliente da transação, sessão, IP e documento de uma operação; é o alvo padrão da auditoria. */
export type OperacaoRascunho = {
  cliente: PoolClient;
  sessao: SessaoAutenticada;
  ip: string;
  id: string;
};
