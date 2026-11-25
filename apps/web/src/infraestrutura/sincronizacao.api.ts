import { situacaoSincronizacaoSchema, type IniciarSincronizacao, type SituacaoSincronizacao } from '@sisdoc/contratos';
import { requisitar, validar } from './http';

export const sincronizacaoApi = {
  /** Situação do pull da API externa (não consulta a API). */
  async situacaoSincronizacao(): Promise<SituacaoSincronizacao> {
    return validar(situacaoSincronizacaoSchema, await requisitar('sincronizacao/situacao'));
  },
  /** Pede um pull incremental ou completo imediato; roda em segundo plano. */
  async iniciarSincronizacao(csrf: string, tipo: IniciarSincronizacao['tipo']): Promise<SituacaoSincronizacao> {
    return validar(situacaoSincronizacaoSchema, await requisitar('admin/sincronizacoes', 'POST', { tipo }, csrf));
  },
};
