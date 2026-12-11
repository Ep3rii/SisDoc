import type { ReferenciaServidor } from '@sisdoc/contratos';
import { api, ErroApi } from '../infraestrutura/api';

/**
 * Uma página do histórico funcional do vínculo (50 registros; cada página é registrada na auditoria pela API). A
 * resposta de outra pessoa ou de outro vínculo vira 409 com a mensagem de quem consulta; descartar respostas atrasadas
 * fica com quem chama.
 */
export async function consultarHistoricoFuncional(
  pessoaId: string,
  vinculoId: string,
  cursor: string | undefined,
  mensagemDivergente: string,
): Promise<ReferenciaServidor> {
  const dados = await api.referenciasServidor(pessoaId, {
    vinculoId,
    tipo: 'historico_funcional',
    limite: '50',
    cursor,
  });
  if (dados.pessoaId !== pessoaId || dados.vinculoId !== vinculoId) {
    throw new ErroApi(409, mensagemDivergente);
  }
  return dados;
}
