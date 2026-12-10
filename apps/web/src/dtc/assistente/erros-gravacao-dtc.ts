import { ErroApi } from '../../infraestrutura/api';

/**
 * Recusa por divergência de revisão (outra aba ou outra pessoa gravou antes), a única que vira o aviso de edição
 * concorrente com "Recarregar a DTC". Os demais 409 (fonte ocupada, regra antiga, encaminhada, pendências) seguem com a
 * mensagem da API: tentar de novo ou criar uma cópia, sem descartar o que está na tela.
 */
const REVISAO_DIVERGENTE =
  /^(O rascunho foi alterado ou atingiu o limite de revisões|A revisão d[oa] (rascunho|DTC) mudou|A DTC mudou durante a verificação)/;

export function conflitoDeRevisao(erro: unknown): erro is ErroApi {
  return erro instanceof ErroApi && erro.status === 409 && REVISAO_DIVERGENTE.test(erro.message);
}

export const GRAVACAO_NAO_CONFIRMADA =
  'Não foi possível confirmar a gravação. Reabra a DTC e confira antes de tentar novamente.';
export const OPERACAO_NAO_CONFIRMADA =
  'Não foi possível confirmar a operação. Reabra a DTC e confira antes de tentar novamente.';
export const ENCAMINHAMENTO_NAO_CONFIRMADO =
  'Não foi possível confirmar o encaminhamento. Reabra a DTC e confira antes de tentar novamente.';
export const CONFERENCIA_NAO_CONFIRMADA =
  'Não foi possível confirmar a conferência. Consulte as listas antes de tentar novamente.';

/** Sem resposta da API (status 0), a mensagem diz o que conferir antes de repetir; os demais erros seguem como vieram. */
export function erroSemResposta(erro: unknown, mensagem: string): unknown {
  return erro instanceof ErroApi && erro.status === 0 ? new ErroApi(0, mensagem) : erro;
}
