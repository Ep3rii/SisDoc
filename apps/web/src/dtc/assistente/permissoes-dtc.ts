import { perfilPermiteAcao, type AcoesDocumento, type DocumentoDtc } from '@sisdoc/contratos';
import type { Papel } from '../contexto';

export type PermissoesDtc = {
  encaminhamento: DocumentoDtc['encaminhamento'] | null;
  conferida: boolean;
  /** Autor do rascunho, pelas flags do item: retira o encaminhamento ou emite o próprio sem ser o destinatário. */
  autorDoRascunho: boolean;
  podeEditar: boolean;
  podeConferir: boolean;
  podeEmitir: boolean;
  podeEncaminhar: boolean;
  podeRetirar: boolean;
  bloqueado: boolean;
};

type AcaoDoPerfil = Parameters<typeof perfilPermiteAcao>[1];

/** Pela flag do item da lista, quando ela veio; senão, pela matriz do perfil. */
function permitido(
  papel: Papel,
  acoes: AcoesDocumento | undefined,
  flag: boolean | undefined,
  acao: AcaoDoPerfil,
): boolean {
  if (acoes) return Boolean(flag);
  return perfilPermiteAcao(papel, acao);
}

function podeEditarConteudo(papel: Papel, documento: DocumentoDtc | null, acoes: AcoesDocumento | undefined): boolean {
  if (!documento) return perfilPermiteAcao(papel, 'criar_rascunho');
  return permitido(papel, acoes, acoes?.editar, 'editar_rascunho');
}

/**
 * O que a sessão pode fazer nesta DTC. As flags da lista (matriz + regra de linha da API) valem enquanto vieram; depois
 * de encaminhar ou retirar (ações só do autor), valem a matriz e a autoria.
 */
export function permissoesDaDtc(
  papel: Papel,
  documento: DocumentoDtc | null,
  acoes: AcoesDocumento | undefined,
  ocupado: boolean,
): PermissoesDtc {
  const editaRascunho = perfilPermiteAcao(papel, 'editar_rascunho');
  const encaminhamento = documento?.encaminhamento ?? null;
  const conferida = documento?.status === 'conferido';
  const autorDoRascunho = !acoes || acoes.retirarEncaminhamento || (acoes.emitir && !acoes.devolver);
  const podeEditar = !conferida && !encaminhamento && podeEditarConteudo(papel, documento, acoes);
  return {
    encaminhamento,
    conferida,
    autorDoRascunho,
    podeEditar,
    podeConferir: podeEditar && permitido(papel, acoes, acoes?.conferir, 'conferir'),
    podeEmitir: podeEditar && permitido(papel, acoes, acoes?.emitir, 'emitir'),
    podeEncaminhar: podeEditar && autorDoRascunho && editaRascunho,
    podeRetirar: Boolean(encaminhamento) && !conferida && autorDoRascunho && editaRascunho,
    bloqueado: !podeEditar || ocupado,
  };
}
